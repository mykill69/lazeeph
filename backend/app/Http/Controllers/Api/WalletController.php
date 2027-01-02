<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DomainException;
use App\Models\PromoPayout;
use App\Models\Rider;
use App\Models\WalletTransaction;
use Illuminate\Http\Request;

/**
 * The rider's (and, later, the passenger's) e-wallet: balance, LazeePH promo credit, history, cash-in.
 * Prepared only: no payment provider is connected, so cash-in answers "not available yet" until
 * config trike.wallet.enabled is turned on together with a provider. Nothing here moves money today.
 */
class WalletController extends Controller
{
    public function rider(Request $request)
    {
        abort_unless(config('trike.wallet.riders_visible'), 404);
        $r = Rider::where('user_id', $request->user()->id)->first();
        abort_unless($r, 403, 'Apply as a rider first.');
        $promo = round((float) PromoPayout::where('payee_type', 'rider')->where('payee_id', $r->id)->where('status', 'owed')->sum(\DB::raw('amount - used_amount')), 2);
        return $this->summary($request, 'rider') + ['promo_credit' => $promo];
    }

    public function passenger(Request $request)
    {
        abort_unless(config('trike.wallet.passengers_visible'), 404);
        return $this->summary($request, 'passenger');
    }

    public function riderCashIn(Request $request)
    {
        abort_unless(config('trike.wallet.riders_visible'), 404);
        abort_unless(Rider::where('user_id', $request->user()->id)->exists(), 403, 'Apply as a rider first.');
        return $this->cashIn($request);
    }

    public function passengerCashIn(Request $request)
    {
        abort_unless(config('trike.wallet.passengers_visible'), 404);
        return $this->cashIn($request);
    }

    private function summary(Request $request, string $owner): array
    {
        $u = $request->user();
        $w = config('trike.wallet');
        return [
            'enabled' => (bool) $w['enabled'],
            'balance' => WalletTransaction::balanceOf($u->id),
            'methods' => collect($w['methods'])->map(fn ($m) => ['key' => $m, 'label' => WalletTransaction::METHODS[$m] ?? $m])->values(),
            'min_cash_in' => $w['min_cash_in'], 'max_cash_in' => $w['max_cash_in'],
            'transactions' => WalletTransaction::where('user_id', $u->id)->where('owner_type', $owner)->latest('id')->limit(50)->get()->map->view(),
        ];
    }

    private function cashIn(Request $request)
    {
        $w = config('trike.wallet');
        $request->validate(['amount' => "required|numeric|min:{$w['min_cash_in']}|max:{$w['max_cash_in']}", 'method' => 'required|in:'.implode(',', $w['methods'])]);
        // No payment provider yet: never create a cash-in that could be mistaken for money received.
        throw new DomainException('Cash-in is not available yet. LazeePH will tell you when GCash, Maya and over-the-counter cash-in open.', 'wallet_not_available', 503);
    }
}
