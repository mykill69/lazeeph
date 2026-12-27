<?php

namespace App\Services;

use App\Exceptions\DomainException;
use App\Models\FoodOrder;
use App\Models\GroupRemittance;
use App\Models\GroupShare;
use App\Models\LedgerEntry;
use App\Models\Rider;
use App\Models\RiderGroup;
use App\Models\User;
use App\Support\Audit;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * How a rider group earns, cash only (no wallet, no payment method).
 *
 * 1. The owner sets the group's share of every delivery fee: fixed pesos per job, or a percent.
 * 2. record(): when a group rider delivers a job, the share is written to group_shares (the rate then).
 * 3. The rider hands the cash to the owner; the owner records it (remit) with a receipt number.
 * 4. A rider's balance = all shares - all valid remittances. The group's income is the shares it earned,
 *    and LazeePH's ₱5 per job fee (EarningsService) is paid out of it.
 */
class GroupIncomeService
{
    public const MAX_PERCENT = 50;    // a group may not take more than half of what the rider earns
    public const MAX_FIXED = 100;     // pesos per job
    public const MAX_EXTRA = 20;      // pesos per extra Pabakal store (the customer pays ₱20 per extra store)
    public const REPORT = ['day' => 14, 'week' => 12, 'month' => 12, 'year' => 5];   // how many periods back

    /** Called inside the "delivered" transaction. Safe to call twice: one share per order. */
    public function record(FoodOrder $o, Rider $rider, float $earned): void
    {
        if (! $rider->rider_group_id) return;
        $g = RiderGroup::find($rider->rider_group_id);
        if (! $g || (float) $g->share_value <= 0 || $earned <= 0) return;
        // Extra Pabakal stores raise the fee (₱20 each). A percent share grows with it by itself; a fixed share
        // adds the group's "per extra store" pesos. Never more than the rider earned.
        $extraStores = $o->isPabakal() ? count(array_filter($o->extra_stores ?? [], fn ($x) => ($x['status'] ?? 'ok') === 'ok')) : 0;
        $amount = $g->share_type === 'percent'
            ? $earned * (float) $g->share_value / 100
            : min((float) $g->share_value + (float) $g->share_extra * $extraStores, $earned);
        if (round($amount, 2) <= 0) return;   // nothing owed: no empty row
        GroupShare::firstOrCreate(['order_id' => $o->id], [
            'city_id' => $o->city_id, 'rider_group_id' => $g->id, 'rider_id' => $rider->id, 'order_type' => $o->type,
            'reference' => $o->reference, 'fee' => round($earned, 2), 'extra_fee' => round(min((float) $o->extra_store_fee, $earned), 2),
            'stores' => 1 + $extraStores, 'share_type' => $g->share_type, 'rate' => (float) $g->share_value,
            'amount' => round($amount, 2), 'earned_at' => $o->delivered_at ?? now(),
        ]);
    }

    /** $extra: for "fixed" only, pesos more for each extra Pabakal store on a job. */
    public function setShare(RiderGroup $g, string $type, float $value, User $by, float $extra = 0): RiderGroup
    {
        $max = $type === 'percent' ? self::MAX_PERCENT : self::MAX_FIXED;
        if ($value < 0 || $value > $max) {
            throw new DomainException($type === 'percent' ? 'The share can be 0 to '.self::MAX_PERCENT.'% of the delivery fee.' : 'The share can be ₱0 to ₱'.self::MAX_FIXED.' per job.', 'invalid_share');
        }
        if ($type === 'percent') $extra = 0;
        if ($extra < 0 || $extra > self::MAX_EXTRA) throw new DomainException('The extra-store share can be ₱0 to ₱'.self::MAX_EXTRA.' per store.', 'invalid_share');
        $old = ['type' => $g->share_type, 'value' => (float) $g->share_value, 'extra' => (float) $g->share_extra];
        $g->update(['share_type' => $type, 'share_value' => round($value, 2), 'share_extra' => round($extra, 2)]);
        Audit::log('group.share_changed', $g, ['from' => $old, 'to' => ['type' => $type, 'value' => $value, 'extra' => $extra]], $by, $g->city_id);
        return $g;
    }

    /** What the rider still has to hand over to the group (all time). */
    public function balance(Rider $r): float
    {
        // Only what is owed to the rider's current group: shares from a group they left are not this group's money.
        $shares = (float) GroupShare::where('rider_id', $r->id)->where('rider_group_id', $r->rider_group_id)->sum('amount');
        $paid = (float) GroupRemittance::valid()->where('rider_id', $r->id)->where('rider_group_id', $r->rider_group_id)->sum('amount');
        return round($shares - $paid, 2);
    }

    /** The owner received cash from a rider. Never more than the rider owes. */
    public function remit(RiderGroup $g, Rider $r, float $amount, ?string $receipt, ?string $note, User $by): GroupRemittance
    {
        if ($r->rider_group_id !== $g->id) throw new DomainException('That rider is not in your group.', 'not_in_group', 403);
        return DB::transaction(function () use ($g, $r, $amount, $receipt, $note, $by) {
            Rider::whereKey($r->id)->lockForUpdate()->first();   // two owners recording at once cannot overpay
            $owed = $this->balance($r);
            if ($amount <= 0) throw new DomainException('Enter the amount received.', 'invalid_amount');
            if ($amount > $owed + 0.001) throw new DomainException('This rider only owes ₱'.number_format($owed, 2).'.', 'more_than_owed');
            $rem = GroupRemittance::create(['rider_group_id' => $g->id, 'rider_id' => $r->id, 'amount' => round($amount, 2),
                'receipt_no' => $receipt, 'note' => $note, 'received_by' => $by->id, 'received_at' => now()]);
            Audit::log('group.cash_received', $rem, ['rider' => $r->rider_code, 'amount' => $rem->amount, 'receipt' => $receipt], $by, $g->city_id);
            return $rem;
        });
    }

    public function void(GroupRemittance $rem, string $reason, User $by): GroupRemittance
    {
        if ($rem->voided_at) throw new DomainException('This entry was already voided.', 'already_voided', 409);
        $rem->update(['voided_at' => now(), 'voided_by' => $by->id, 'void_reason' => $reason]);
        Audit::log('group.cash_voided', $rem, ['amount' => $rem->amount, 'reason' => $reason], $by);
        return $rem;
    }

    /** The owner's page: totals for the period, every rider's share and balance, and the cash received. */
    public function overview(RiderGroup $g, CarbonImmutable $from, CarbonImmutable $to): array
    {
        $shares = GroupShare::where('rider_group_id', $g->id);
        $sum = function (CarbonImmutable $a, CarbonImmutable $b) use ($g, $shares) {
            $s = (clone $shares)->whereBetween('earned_at', [$a, $b])->selectRaw('COUNT(*) n, SUM(fee) fees, SUM(extra_fee) extra, SUM(amount) share')->first();
            $klik = (float) LedgerEntry::where('rider_group_id', $g->id)->where('kind', 'job_fee')->whereBetween('earned_at', [$a, $b])->sum('amount');
            $cash = (float) GroupRemittance::valid()->where('rider_group_id', $g->id)->whereBetween('received_at', [$a, $b])->sum('amount');
            return ['jobs' => (int) $s->n, 'fees' => round((float) $s->fees, 2), 'extra_fees' => round((float) $s->extra, 2), 'share' => round((float) $s->share, 2),
                'klik_fees' => round($klik, 2), 'net' => round((float) $s->share - $klik, 2), 'cash_received' => round($cash, 2)];
        };

        $period = (clone $shares)->whereBetween('earned_at', [$from, $to])
            ->selectRaw('rider_id, COUNT(*) n, SUM(fee) fees, SUM(amount) share')->groupBy('rider_id')->get()->keyBy('rider_id');
        $allShares = GroupShare::where('rider_group_id', $g->id)->selectRaw('rider_id, SUM(amount) s')->groupBy('rider_id')->pluck('s', 'rider_id');
        $allPaid = GroupRemittance::valid()->where('rider_group_id', $g->id)->selectRaw('rider_id, SUM(amount) s')->groupBy('rider_id')->pluck('s', 'rider_id');
        $riders = Rider::with('user')->where('rider_group_id', $g->id)->whereIn('status', ['active', 'suspended'])->get()
            ->map(function ($r) use ($period, $allShares, $allPaid) {
                $p = $period[$r->id] ?? null;
                return ['id' => $r->id, 'name' => $r->user?->name, 'code' => $r->rider_code, 'jobs' => (int) ($p->n ?? 0),
                    'fees' => round((float) ($p->fees ?? 0), 2), 'share' => round((float) ($p->share ?? 0), 2),
                    'remitted' => round((float) ($allPaid[$r->id] ?? 0), 2),
                    'balance' => round((float) ($allShares[$r->id] ?? 0) - (float) ($allPaid[$r->id] ?? 0), 2)];
            })->sortByDesc('balance')->values();

        return [
            'group' => ['id' => $g->id, 'name' => $g->name, 'share_type' => $g->share_type, 'share_value' => (float) $g->share_value, 'share_extra' => (float) $g->share_extra],
            'limits' => ['percent' => self::MAX_PERCENT, 'fixed' => self::MAX_FIXED, 'extra' => self::MAX_EXTRA],
            'range' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
            'totals' => $sum($from, $to),
            'today' => $sum(CarbonImmutable::now()->startOfDay(), CarbonImmutable::now()),
            'this_week' => $sum(CarbonImmutable::now()->startOfWeek(), CarbonImmutable::now()),
            'this_month' => $sum(CarbonImmutable::now()->startOfMonth(), CarbonImmutable::now()),
            'this_year' => $sum(CarbonImmutable::now()->startOfYear(), CarbonImmutable::now()),
            'outstanding' => round((float) $riders->sum('balance'), 2),
            'riders' => $riders,
            'remittances' => GroupRemittance::with(['rider.user', 'receiver'])->where('rider_group_id', $g->id)->latest('received_at')->latest('id')
                ->limit(50)->get()->map->view()->values(),
        ];
    }

    /**
     * Income by day, week (Monday to Sunday), month or year, newest first, empty periods included.
     * fees = every delivery fee the riders collected (it varies: distance, ₱20 per extra store), of which
     * extra_fees came from extra stores; share = what the group earned from them; klik_fees = LazeePH's ₱5 per job;
     * net = share - klik_fees; cash = cash the owner recorded as received in that period.
     */
    public function report(RiderGroup $g, string $by): array
    {
        $n = self::REPORT[$by];
        $now = CarbonImmutable::now();
        $start = fn (CarbonImmutable $d) => match ($by) { 'day' => $d->startOfDay(), 'week' => $d->startOfWeek(), 'month' => $d->startOfMonth(), 'year' => $d->startOfYear() };
        $step = fn (CarbonImmutable $d, int $k) => match ($by) { 'day' => $d->subDays($k), 'week' => $d->subWeeks($k), 'month' => $d->subMonths($k), 'year' => $d->subYears($k) };
        $first = $step($start($now), $n - 1);
        // One SQL key per period: the date it starts on (weeks start on Monday, like LazeePH's weekly bills).
        $key = fn (string $col) => match ($by) {
            'day' => "DATE({$col})",
            'week' => "DATE(DATE_SUB({$col}, INTERVAL WEEKDAY({$col}) DAY))",
            'month' => "DATE_FORMAT({$col}, '%Y-%m-01')",
            'year' => "DATE_FORMAT({$col}, '%Y-01-01')",
        };
        $shares = GroupShare::where('rider_group_id', $g->id)->where('earned_at', '>=', $first)
            ->selectRaw($key('earned_at').' k, COUNT(*) n, SUM(fee) fees, SUM(extra_fee) extra, SUM(amount) share')->groupBy('k')->get()->keyBy('k');
        $klik = LedgerEntry::where('rider_group_id', $g->id)->where('kind', 'job_fee')->where('earned_at', '>=', $first)
            ->selectRaw($key('earned_at').' k, SUM(amount) s')->groupBy('k')->pluck('s', 'k');
        $cash = GroupRemittance::valid()->where('rider_group_id', $g->id)->where('received_at', '>=', $first)
            ->selectRaw($key('received_at').' k, SUM(amount) s')->groupBy('k')->pluck('s', 'k');

        $rows = [];
        for ($i = 0; $i < $n; $i++) {
            $a = $step($start($now), $i);
            $k = $a->toDateString();
            $s = $shares[$k] ?? null;
            $share = round((float) ($s->share ?? 0), 2);
            $fee = round((float) ($klik[$k] ?? 0), 2);
            $rows[] = ['start' => $k, 'end' => match ($by) { 'day' => $k, 'week' => $a->endOfWeek()->toDateString(), 'month' => $a->endOfMonth()->toDateString(), 'year' => $a->endOfYear()->toDateString() },
                'jobs' => (int) ($s->n ?? 0), 'fees' => round((float) ($s->fees ?? 0), 2), 'extra_fees' => round((float) ($s->extra ?? 0), 2),
                'share' => $share, 'klik_fees' => $fee, 'net' => round($share - $fee, 2), 'cash' => round((float) ($cash[$k] ?? 0), 2)];
        }
        return ['by' => $by, 'rows' => $rows];
    }

    /** The rider's side: the group's rate, what they owe, and the cash they handed over. */
    public function forRider(Rider $r): ?array
    {
        if (! $r->rider_group_id || ! ($g = RiderGroup::find($r->rider_group_id))) return null;
        $week = CarbonImmutable::now()->startOfWeek();
        return [
            'group' => $g->name, 'share_type' => $g->share_type, 'share_value' => (float) $g->share_value,
            'owed' => $this->balance($r),
            'this_week' => round((float) GroupShare::where('rider_id', $r->id)->where('earned_at', '>=', $week)->sum('amount'), 2),
            'remittances' => GroupRemittance::with('receiver')->where('rider_id', $r->id)->latest('received_at')->limit(10)->get()
                ->map(fn ($x) => ['id' => $x->id, 'at' => $x->received_at->toIso8601String(), 'amount' => $x->amount, 'receipt_no' => $x->receipt_no, 'voided' => $x->voided_at !== null])->values(),
        ];
    }
}
