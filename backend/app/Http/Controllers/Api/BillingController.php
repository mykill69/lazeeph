<?php

namespace App\Http\Controllers\Api;

use App\Models\City;
use App\Models\LedgerEntry;
use App\Models\Merchant;
use App\Models\Rider;
use App\Models\RateChange;
use App\Models\Statement;
use App\Services\EarningsService;
use App\Services\Rates;
use App\Support\Audit;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;

/**
 * LazeePH fees and weekly bills, seen three ways:
 *   - a store owner: every delivered order, the food sold, LazeePH's commission, and the store's bills
 *   - a rider: their own jobs, what they earned and the fee on each
 *   - Business admin / super admin: every bill in the city, marking them paid; super admin sets the rates
 * Customer names and phones are never part of a ledger.
 */
class BillingController extends Controller
{
    use Concerns\Tabular;

    public function __construct(private EarningsService $earnings) {}

    // ------------------------------------------------------------------ the ledgers

    public function merchant(Request $request)
    {
        $m = Merchant::where('owner_id', $request->user()->id)->first();
        abort_unless($m, 403, 'No store is linked to this account.');
        return $this->ledger($request, LedgerEntry::where('merchant_id', $m->id)->where('kind', 'store_commission'), 'merchant', $m, $m->city, "{$m->name}-ledger");
    }

    public function rider(Request $request)
    {
        $r = Rider::with('city')->where('user_id', $request->user()->id)->first();
        abort_unless($r, 403, 'Apply as a rider first.');
        $out = $this->ledger($request, LedgerEntry::where('rider_id', $r->id)->where('kind', 'job_fee'), 'rider', $r, $r->city, "{$r->rider_code}-earnings");
        if (! is_array($out)) return $out;
        return $out + ['on_hold' => EarningsService::riderOnHold($r),
            // LazeePH promos the rider gave on its behalf, not paid back yet.
            'promo_owed' => round((float) \App\Models\PromoPayout::where('payee_type', 'rider')->where('payee_id', $r->id)->where('status', 'owed')->sum(\DB::raw('amount - used_amount')), 2)];
    }

    /** Totals, this week so far, the entries (paged, or CSV), and the payer's bills. */
    private function ledger(Request $request, Builder $entries, string $payerType, Model $payer, City $city, string $csvName)
    {
        $d = $request->validate(['from' => 'nullable|date_format:Y-m-d', 'to' => 'nullable|date_format:Y-m-d', 'format' => 'nullable|in:csv']);
        $to = isset($d['to']) ? CarbonImmutable::parse($d['to'])->endOfDay() : CarbonImmutable::now()->endOfDay();
        $from = isset($d['from']) ? CarbonImmutable::parse($d['from'])->startOfDay() : $to->subDays(29)->startOfDay();
        if ($from->gt($to)) [$from, $to] = [$to->startOfDay(), $from->endOfDay()];
        if ($from->diffInDays($to) > 400) $from = $to->subDays(400)->startOfDay();
        $inRange = (clone $entries)->whereBetween('earned_at', [$from, $to]);

        if (($d['format'] ?? null) === 'csv') {
            Audit::log('billing.ledger_exported', $payer, ['from' => $from->toDateString(), 'to' => $to->toDateString()]);
            $slug = preg_replace('/[^A-Za-z0-9-]+/', '-', $csvName);
            return $this->csv("{$slug}-{$from->toDateString()}-to-{$to->toDateString()}.csv",
                ['Date', 'Reference', 'Type', 'Store', 'Rider', 'Earned', 'LazeePH fee', 'Kept', 'Statement'],
                (clone $inRange)->with(['rider.user', 'merchant', 'order:id,store_name', 'statement:id,number'])->orderBy('earned_at')->limit(10000)->get()
                    ->map(fn ($e) => [$e->earned_at->format('Y-m-d H:i'), $e->reference, ['pabakal' => 'Pabakal', 'padala' => 'Padala'][$e->order_type] ?? 'Kaon',
                        $e->merchant?->name ?? $e->order?->store_name, $e->rider?->user?->name, $e->base, $e->amount, round($e->base - $e->amount, 2), $e->statement?->number]));
        }

        $sum = fn (Builder $q) => (function ($r) { return ['jobs' => (int) $r->jobs, 'earned' => round((float) $r->earned, 2), 'fees' => round((float) $r->fees, 2),
            'kept' => round((float) $r->earned - (float) $r->fees, 2)]; })($q->selectRaw('COUNT(*) jobs, SUM(base) earned, SUM(amount) fees')->first());

        $statements = Statement::where('payer_type', $payerType)->where('payer_id', $payer->id)->latest('period_end')->limit(12)->get();
        $open = Statement::where('payer_type', $payerType)->where('payer_id', $payer->id)->where('status', 'open')->get();
        return [
            'range' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
            'totals' => $sum(clone $inRange),
            'this_week' => $sum((clone $entries)->where('earned_at', '>=', CarbonImmutable::now()->startOfWeek())),
            // Paged for the console's data table (per_page, sort, q optional: the rider and store apps send only page).
            'entries' => $this->tablePage($request, (clone $inRange)->with(['rider.user', 'merchant', 'order:id,store_name', 'statement:id,number'])->latest('earned_at')->latest('id'),
                ['at' => 'earned_at', 'reference' => 'reference', 'earned' => 'base', 'fee' => 'amount'],
                fn ($q, $s, $like) => $q->where(fn ($w) => $w->where('reference', 'like', $like)
                    ->orWhereHas('rider.user', fn ($u) => $u->where('name', 'like', $like))->orWhereHas('rider', fn ($r) => $r->where('rider_code', 'like', $like))
                    ->orWhereHas('merchant', fn ($m) => $m->where('name', 'like', $like))->orWhereHas('order', fn ($o) => $o->where('store_name', 'like', $like)))
            )->through(fn ($e) => $e->view()),
            'statements' => $statements->map->view()->values(),
            'owing' => round((float) $open->sum('amount_due'), 2),
            'overdue' => $open->contains(fn ($s) => $s->isOverdue()),
            'on_hold' => (bool) ($payer->billing_hold_at ?? false),
            'rates' => $this->rates($city),
            'next_rates' => ($n = Rates::next($city)) ? ['effective_at' => $n->effective_at->toIso8601String()] + $n->rates : null,
        ];
    }

    // ------------------------------------------------------------------ staff

    private function cityId(Request $request): ?int
    {
        $u = $request->user();
        return $u->isSuperAdmin() ? ((int) $request->query('city_id') ?: null) : $u->city_id;
    }

    private function guard(Request $request, int $cityId): void
    {
        $u = $request->user();
        if (! $u->isSuperAdmin() && $u->city_id !== $cityId) abort(404);
    }

    public function summary(Request $request)
    {
        $city = $this->cityId($request);
        $st = Statement::query()->when($city, fn ($q) => $q->where('city_id', $city));
        $led = LedgerEntry::query()->when($city, fn ($q) => $q->where('city_id', $city));
        $month = now()->startOfMonth();
        $byKind = (clone $led)->where('earned_at', '>=', $month)->selectRaw('kind, order_type, COUNT(*) n, SUM(amount) fees')->groupBy('kind', 'order_type')->get();
        return [
            'owing' => round((float) (clone $st)->where('status', 'open')->sum('amount_due'), 2),
            'overdue' => round((float) (clone $st)->where('status', 'open')->where('due_on', '<', today())->sum('amount_due'), 2),
            'overdue_count' => (clone $st)->where('status', 'open')->where('due_on', '<', today())->count(),
            'paid_this_month' => round((float) (clone $st)->where('status', 'paid')->where('paid_at', '>=', $month)->sum('amount_due'), 2),
            'unbilled' => round((float) (clone $led)->whereNull('statement_id')->sum('amount'), 2),
            'earned_this_month' => round((float) $byKind->sum('fees'), 2),
            'this_month' => $byKind->map(fn ($r) => ['kind' => $r->kind, 'type' => $r->order_type, 'jobs' => (int) $r->n, 'fees' => round((float) $r->fees, 2)])->values(),
            'paused' => [
                'stores' => Merchant::whereNotNull('billing_hold_at')->when($city, fn ($q) => $q->where('city_id', $city))->count(),
                'riders' => Rider::whereNotNull('billing_hold_at')->when($city, fn ($q) => $q->where('city_id', $city))->count(),
            ],
        ];
    }

    public function statements(Request $request)
    {
        $d = $request->validate(['status' => 'nullable|in:open,overdue,paid,waived', 'payer_type' => 'nullable|in:merchant,rider', 'q' => 'nullable|string|max:60']);
        $city = $this->cityId($request);
        $q = Statement::with('settledBy')->when($city, fn ($q) => $q->where('city_id', $city))
            ->when($d['payer_type'] ?? null, fn ($q, $t) => $q->where('payer_type', $t))
            ->when($d['q'] ?? null, fn ($q, $s) => $q->where(fn ($w) => $w->where('payer_name', 'like', '%'.addcslashes($s, '%_\\').'%')->orWhere('number', $s)));
        match ($d['status'] ?? null) {
            'overdue' => $q->where('status', 'open')->where('due_on', '<', today()),
            'open' => $q->where('status', 'open')->where('due_on', '>=', today()),
            null => null,
            default => $q->where('status', $d['status']),
        };
        // The search above stays the endpoint's own (name, or the exact statement number); the table adds sort and rows per page.
        return $this->tablePage($request, $q->orderByRaw("status = 'open' DESC")->orderBy('due_on')->orderByDesc('id'),
            ['payer' => 'payer_name', 'number' => 'number', 'week' => 'period_end', 'jobs' => 'jobs', 'gross' => 'gross', 'fee' => 'amount_due', 'due' => 'due_on', 'status' => 'status'])
            ->through(fn ($s) => $s->view());
    }

    public function statement(Request $request, Statement $statement)
    {
        $this->guard($request, $statement->city_id);
        return ['statement' => $statement->load('settledBy')->view(),
            'entries' => $statement->entries()->with(['rider.user', 'merchant', 'order:id,store_name'])->orderBy('earned_at')->limit(2000)->get()->map(fn ($e) => $e->view() + ['statement' => $statement->number])];
    }

    public function settle(Request $request, Statement $statement)
    {
        $this->guard($request, $statement->city_id);
        $d = $request->validate(['action' => 'required|in:paid,waive', 'payment_ref' => 'required_if:action,paid|nullable|string|max:60',
            'note' => 'required_if:action,waive|nullable|string|max:200']);
        return ['statement' => $this->earnings->settle($statement, $request->user(), $d['action'], $d['payment_ref'] ?? null, $d['note'] ?? null)->load('settledBy')->view()];
    }

    public function showRates(Request $request)
    {
        $city = City::find($this->cityId($request) ?: City::where('slug', config('trike.default_city'))->value('id'));
        return ['city' => ['id' => $city->id, 'name' => $city->name], 'rates' => $this->rates($city), 'can_edit' => $request->user()->hasPermission('billing.rates')];
    }

    /**
     * Super admin: billing settings (on/off, days to pay, pausing, how to pay) change at once. Fees sent here are a
     * rate change in force from now; to set a later date use scheduleRates. Fees are never written over in the city
     * settings: those stay the starting rates, so the history of what was charged when is never lost.
     */
    public function updateRates(Request $request)
    {
        $d = $request->validate(['city_id' => 'required|integer|exists:cities,id', 'enabled' => 'required|boolean',
            'store_commission_pct' => 'sometimes|numeric|between:0,30', 'job_fee' => 'sometimes|numeric|between:0,50',
            'due_days' => 'required|integer|between:1,30', 'pause_when_overdue' => 'required|boolean', 'pay_note' => 'required|string|max:200']);
        $city = City::findOrFail($d['city_id']);
        $before = $this->rates($city);
        // Merge onto a locked, fresh copy: a save on another settings page at the same moment is never written over.
        \Illuminate\Support\Facades\DB::transaction(function () use ($d) {
            $fresh = City::whereKey($d['city_id'])->lockForUpdate()->firstOrFail();
            $s = $fresh->settings ?? [];
            $s['earnings'] = array_merge($s['earnings'] ?? [], collect($d)->only(['enabled', 'due_days', 'pause_when_overdue', 'pay_note'])->all());
            $fresh->update(['settings' => $s]);
        });
        $city->refresh();
        $fees = collect($d)->only(Rates::FEES)->map(fn ($v) => (float) $v)->all();
        $now = Rates::at($city->fresh());
        if ($fees && array_merge($now, $fees) != $now) $this->newRateChange($city, array_merge($now, $fees), now(), 'Changed on the Billing page', $request->user());
        Audit::log('billing.rates_changed', $city, ['before' => $before, 'after' => $this->rates($city->fresh())], null, $city->id);
        return ['rates' => $this->rates($city->fresh())];
    }

    /** The Charge rates page: what is charged now, what is coming, and every change made. */
    public function rateChanges(Request $request)
    {
        $city = City::find($this->cityId($request) ?: City::where('slug', config('trike.default_city'))->value('id'));
        $current = Rates::current($city);
        $history = RateChange::with(['creator:id,name', 'canceller:id,name'])->where('city_id', $city->id)
            ->orderByDesc('effective_at')->orderByDesc('id')->limit(200)->get();
        return ['city' => ['id' => $city->id, 'name' => $city->name], 'rates' => $this->rates($city),
            'next' => Rates::next($city)?->view(), 'changes' => $history->map(fn ($c) => $c->view($current?->id))->values(),
            'can_edit' => $request->user()->hasPermission('billing.rates')];
    }

    /** Super admin approves new rates from a date (now or later). Jobs taken before that date keep the old rates. */
    public function scheduleRates(Request $request)
    {
        $d = $request->validate(['city_id' => 'required|integer|exists:cities,id',
            'store_commission_pct' => 'required|numeric|between:0,30', 'job_fee' => 'required|numeric|between:0,50',
            'effective_at' => 'nullable|date|before:'.now()->addYear()->toDateTimeString(), 'note' => 'required|string|min:3|max:200']);
        $city = City::findOrFail($d['city_id']);
        // A date in the past would re-price jobs already taken: anything earlier than now starts now.
        $at = isset($d['effective_at']) ? max(\Carbon\Carbon::parse($d['effective_at']), now()) : now();
        $c = $this->newRateChange($city, collect($d)->only(Rates::FEES)->map(fn ($v) => (float) $v)->all(), $at, strip_tags($d['note']), $request->user());
        return response()->json(['change' => $c->view(Rates::current($city)?->id)], 201);
    }

    /** A change that has not started yet can be called off. One already in force needs a new change instead. */
    public function cancelRateChange(Request $request, RateChange $change)
    {
        $cancelled = RateChange::whereKey($change->id)->whereNull('cancelled_at')->where('effective_at', '>', now())
            ->update(['cancelled_at' => now(), 'cancelled_by' => $request->user()->id]);
        if (! $cancelled) {
            return response()->json(['message' => 'Only a change that has not started yet can be cancelled. Approve new rates instead.', 'code' => 'already_in_effect'], 409);
        }
        Audit::log('billing.rate_change_cancelled', $change, ['effective_at' => $change->effective_at->toIso8601String(), 'rates' => $change->rates], $request->user(), $change->city_id);
        return ['change' => $change->fresh(['creator', 'canceller'])->view()];
    }

    private function newRateChange(City $city, array $rates, $at, string $note, $by): RateChange
    {
        $c = RateChange::create(['city_id' => $city->id, 'rates' => $rates, 'previous' => Rates::at($city, $at), 'effective_at' => $at, 'note' => $note, 'created_by' => $by->id]);
        Audit::log('billing.rates_scheduled', $c, ['rates' => $rates, 'effective_at' => $c->effective_at->toIso8601String(), 'note' => $note], $by, $city->id);
        return $c->load('creator');
    }

    private function rates(City $city): array
    {
        $e = (array) $city->setting('earnings');
        return ['enabled' => (bool) ($e['enabled'] ?? false)] + Rates::at($city) + [
            'pabakal_cut' => $e['pabakal_cut'] ?? null, 'padala_cut' => $e['padala_cut'] ?? null,
            'due_days' => (int) ($e['due_days'] ?? 7), 'pause_when_overdue' => (bool) ($e['pause_when_overdue'] ?? false), 'pay_note' => (string) ($e['pay_note'] ?? '')];
    }

    private function csv(string $name, array $head, $rows)
    {
        return response()->streamDownload(function () use ($head, $rows) {
            $out = fopen('php://output', 'w');
            fwrite($out, "\xEF\xBB\xBF");
            fputcsv($out, $head);
            foreach ($rows as $r) fputcsv($out, \App\Support\Csv::row($r));
            fclose($out);
        }, $name, ['Content-Type' => 'text/csv; charset=UTF-8']);
    }
}
