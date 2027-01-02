<?php

namespace App\Services;

use App\Models\Ad;
use App\Models\City;
use App\Models\Statement;
use Carbon\CarbonImmutable;

/**
 * Money LazeePH is owed and has not received: weekly bills (stores and riders) that are overdue or due within
 * `soon_days`, and ads that are running, ended or about to start without being paid. Plain database facts, never
 * AI: the advisor page and the daily staff alert both read this, so a reminder can never be made up.
 * An ad has no due date of its own: it is due when it starts (or when it was approved, if it has no start date).
 */
class BillWatch
{
    public function __construct(private int $soonDays = 3) {}

    public function forCity(?int $cityId, int $limit = 25): array
    {
        $today = CarbonImmutable::today();
        $soon = $today->addDays($this->soonDays);
        $bills = fn () => Statement::query()->where('status', 'open')->when($cityId, fn ($q) => $q->where('city_id', $cityId));
        $bill = fn (Statement $s) => ['id' => $s->id, 'number' => $s->number, 'payer' => Statement::PAYERS[$s->payer_type] ?? Statement::PAST_PAYERS[$s->payer_type] ?? $s->payer_type,
            'name' => $s->payer_name, 'amount' => (float) $s->amount_due, 'due_on' => $s->due_on->toDateString(),
            'days' => (int) $today->diffInDays($s->due_on, false)];

        // A switched-off ad still owes for a run that is over; one switched off before its run ended (cancelled or
        // paused by staff) is not chased, the same as the dashboard's "ads unpaid" count.
        $ads = fn () => Ad::query()->where('review_status', 'approved')->where('paid', false)->where('contract_amount', '>', 0)
            ->where(fn ($w) => $w->where('active', true)->orWhere('ends_on', '<', $today))
            ->when($cityId, fn ($q) => $q->where('city_id', $cityId));
        $ad = fn (Ad $a) => ['id' => $a->id, 'advertiser' => $a->advertiser, 'headline' => $a->headline, 'amount' => (float) $a->contract_amount,
            'starts_on' => $a->starts_on?->toDateString(), 'ends_on' => $a->ends_on?->toDateString(),
            'state' => $a->starts_on && $a->starts_on->gt($today) ? 'starts_soon' : ($a->ends_on && $a->ends_on->lt($today) ? 'ended' : 'running')];
        // Owed now: started (or no start date) and not still waiting to start. Starting soon: within soon_days.
        $owedAds = fn () => $ads()->where(fn ($w) => $w->whereNull('starts_on')->orWhere('starts_on', '<=', $today));
        $soonAds = fn () => $ads()->where('starts_on', '>', $today)->where('starts_on', '<=', $soon);

        $group = fn ($q, $map, $order) => [
            'count' => (clone $q)->count(),
            'amount' => round((float) (clone $q)->sum($q->getModel() instanceof Ad ? 'contract_amount' : 'amount_due'), 2),
            'items' => (clone $q)->orderBy(...$order)->limit($limit)->get()->map($map)->values()->all(),
        ];
        return [
            'soon_days' => $this->soonDays,
            'bills_overdue' => $group($bills()->where('due_on', '<', $today), $bill, ['due_on', 'asc']),
            'bills_due_soon' => $group($bills()->whereBetween('due_on', [$today->toDateString(), $soon->toDateString()]), $bill, ['due_on', 'asc']),
            'ads_owed' => $group($owedAds(), $ad, ['contract_amount', 'desc']),
            'ads_starting_unpaid' => $group($soonAds(), $ad, ['starts_on', 'asc']),
        ];
    }

    /** One short line per non-empty group, e.g. "3 weekly bills overdue (₱1,250.00)". Empty when nothing is owed. */
    public static function summary(array $w): array
    {
        $peso = fn ($n) => '₱'.number_format($n, 2);
        $lines = [];
        $add = function (string $key, string $one, string $many) use ($w, $peso, &$lines) {
            $g = $w[$key];
            if ($g['count'] > 0) $lines[] = $g['count'].' '.($g['count'] === 1 ? $one : $many).' ('.$peso($g['amount']).')';
        };
        $add('bills_overdue', 'weekly bill overdue', 'weekly bills overdue');
        $add('bills_due_soon', "weekly bill due within {$w['soon_days']} days", "weekly bills due within {$w['soon_days']} days");
        $add('ads_owed', 'ad running or ended unpaid', 'ads running or ended unpaid');
        $add('ads_starting_unpaid', "ad starting within {$w['soon_days']} days, not paid", "ads starting within {$w['soon_days']} days, not paid");
        return $lines;
    }

    /** Daily (from trike:billing): tell each city's billing staff and the super admin what is still unpaid. */
    public function alertStaff(Notifier $notifier): int
    {
        $sent = 0;
        foreach (City::pluck('id') as $cityId) {
            $lines = self::summary($this->forCity($cityId, 0));
            if (! $lines) continue;
            $notifier->notifyStaff($cityId, 'billing.manage', 'billing.unpaid', 'Unpaid LazeePH bills', implode('; ', $lines).'.', ['page' => 'billing']);
            $sent++;
        }
        return $sent;
    }
}
