<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\Concerns\Tabular;
use App\Exceptions\DomainException;
use App\Http\Controllers\Api\Controller;
use App\Models\City;
use App\Models\WalletTransaction;
use App\Support\Audit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Super admin and LazeePH staff: e-wallet cash-ins and other wallet movements, with totals; confirm or reject a top-up. */
class WalletAdminController extends Controller
{
    use Tabular;

    public function index(Request $request)
    {
        $d = $request->validate(['status' => 'nullable|in:pending,completed,failed,cancelled', 'type' => 'nullable|in:cash_in,job_fee,refund,adjustment',
            'owner_type' => 'nullable|in:rider,passenger', 'q' => 'nullable|string|max:60', 'city_id' => 'nullable|integer']);
        $u = $request->user();
        $cityId = $u->isSuperAdmin() ? ((int) ($d['city_id'] ?? 0) ?: null) : $u->city_id;
        $base = WalletTransaction::query()->when($cityId, fn ($q) => $q->where('city_id', $cityId));
        $today = now()->startOfDay();
        $w = config('trike.wallet');
        return [
            'settings' => ['enabled' => (bool) $w['enabled'], 'riders_visible' => (bool) $w['riders_visible'], 'passengers_visible' => (bool) $w['passengers_visible'],
                'min_cash_in' => $w['min_cash_in'], 'max_cash_in' => $w['max_cash_in'],
                'methods' => collect($w['methods'])->map(fn ($m) => WalletTransaction::METHODS[$m] ?? $m)->values()],
            'cities' => $u->isSuperAdmin() ? City::orderBy('name')->get(['id', 'name']) : [],
            'totals' => [
                'held' => round((float) (clone $base)->where('status', 'completed')->sum('amount'), 2),
                'cash_in_today' => round((float) (clone $base)->where('type', 'cash_in')->where('status', 'completed')->where('created_at', '>=', $today)->sum('amount'), 2),
                'cash_in_month' => round((float) (clone $base)->where('type', 'cash_in')->where('status', 'completed')->where('created_at', '>=', now()->startOfMonth())->sum('amount'), 2),
                'pending' => (clone $base)->where('status', 'pending')->count(),
                'wallets' => (clone $base)->where('status', 'completed')->distinct('user_id')->count('user_id'),
            ],
            'transactions' => $this->tablePage($request, (clone $base)->with('user:id,name')
                ->when($d['status'] ?? null, fn ($q, $v) => $q->where('status', $v))
                ->when($d['type'] ?? null, fn ($q, $v) => $q->where('type', $v))
                ->when($d['owner_type'] ?? null, fn ($q, $v) => $q->where('owner_type', $v))
                ->when($d['q'] ?? null, fn ($q, $v) => $q->where(fn ($w) => $w->where('reference', $v)->orWhere('provider_ref', $v)
                    ->orWhereHas('user', fn ($x) => $x->where('name', 'like', '%'.addcslashes($v, '%_\\').'%'))))
                ->latest('id'), ['date' => 'created_at', 'amount' => 'amount', 'type' => 'type', 'status' => 'status', 'method' => 'method'])->through(fn (WalletTransaction $t) => $t->view(true)),
        ];
    }

    /**
     * Confirm a waiting top-up once the money is seen in LazeePH's GCash/Maya/counter records (the payment reference is
     * required, and one reference can confirm only one top-up), or reject it. Only a pending cash-in can be decided,
     * and only once: the row is locked so two staff clicking at the same time cannot both confirm it.
     */
    public function decide(Request $request, WalletTransaction $transaction)
    {
        $d = $request->validate(['decision' => 'required|in:confirm,reject',
            'provider_ref' => 'required_if:decision,confirm|nullable|string|max:80', 'note' => 'required_if:decision,reject|nullable|string|max:200']);
        abort_unless($request->user()->canAccessCity($transaction->city_id), 404);
        $t = DB::transaction(function () use ($transaction, $d) {
            $t = WalletTransaction::whereKey($transaction->id)->lockForUpdate()->firstOrFail();
            if ($t->type !== 'cash_in' || $t->status !== 'pending') throw new DomainException('This top-up was already decided.', 'wallet_already_decided', 409);
            if ($d['decision'] === 'reject') {
                $t->update(['status' => 'failed', 'note' => $d['note']]);
                return $t;
            }
            $ref = trim($d['provider_ref']);
            if (WalletTransaction::where('provider_ref', $ref)->where('status', 'completed')->exists()) {
                throw new DomainException('That payment reference already confirmed another top-up.', 'wallet_ref_used', 422);
            }
            if (WalletTransaction::balanceOf($t->user_id) + $t->amount > config('trike.wallet.max_balance')) {
                throw new DomainException('This top-up would pass the wallet limit. Reject it and refund the payment.', 'wallet_over_limit', 422);
            }
            $t->update(['status' => 'completed', 'provider_ref' => $ref, 'note' => $d['note'] ?? $t->note]);
            return $t;
        });
        Audit::log('wallet.cash_in_'.($d['decision'] === 'confirm' ? 'confirmed' : 'rejected'), $t, ['amount' => $t->amount, 'ref' => $t->provider_ref, 'note' => $d['note'] ?? null]);
        return ['transaction' => $t->load('user:id,name')->view(true)];
    }
}
