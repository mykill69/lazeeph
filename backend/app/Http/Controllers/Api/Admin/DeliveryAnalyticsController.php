<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\Controller;
use App\Models\City;
use App\Models\FoodOrder;
use App\Models\Rider;
use App\Models\RiderGroup;
use App\Support\Audit;
use Carbon\CarbonImmutable;
use Carbon\CarbonPeriod;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Rider delivery income and jobs.
 * - Business admin / super admin (delivery.analytics): every group and rider in the city, optionally filtered by group.
 * - Group in-charge (group.dashboard): locked to their own group; never sees other groups or customer identities.
 *
 * Money terms: "fees" = what riders earned (delivery + buying fee); "goods" = what riders paid the store and the customer
 * paid back; "collected" = fees + goods, the cash riders took from customers.
 */
class DeliveryAnalyticsController extends Controller
{
    private const MAX_DAYS = 400;

    /** @return array{city:int, group:?int, locked:bool} */
    private function scope(Request $request): array
    {
        $u = $request->user();
        if ($u->role === 'group_admin') {
            abort_unless($u->rider_group_id, 403, 'Your account is not linked to a rider group.');
            return ['city' => $u->city_id, 'group' => (int) $u->rider_group_id, 'locked' => true];
        }
        abort_unless($u->hasPermission('delivery.analytics'), 403);
        $city = $u->isSuperAdmin() ? (int) ($request->input('city_id') ?: City::where('slug', config('trike.default_city'))->value('id')) : $u->city_id;
        $g = (int) $request->query('group') ?: null;
        if ($g && ! RiderGroup::where('city_id', $city)->whereKey($g)->exists()) $g = null;
        return ['city' => $city, 'group' => $g, 'locked' => false];
    }

    /** @return array{0: CarbonImmutable, 1: CarbonImmutable, 2: string} from, to (inclusive days), granularity */
    private function range(Request $request): array
    {
        $d = $request->validate(['from' => 'nullable|date_format:Y-m-d', 'to' => 'nullable|date_format:Y-m-d', 'by' => 'nullable|in:day,week,month']);
        $to = isset($d['to']) ? CarbonImmutable::parse($d['to'])->endOfDay() : CarbonImmutable::now()->endOfDay();
        $from = isset($d['from']) ? CarbonImmutable::parse($d['from'])->startOfDay() : $to->subDays(29)->startOfDay();
        if ($from->gt($to)) [$from, $to] = [$to->startOfDay(), $from->endOfDay()];
        if ($from->diffInDays($to) > self::MAX_DAYS) $from = $to->subDays(self::MAX_DAYS)->startOfDay();
        $by = $d['by'] ?? ($from->diffInDays($to) > 120 ? 'month' : ($from->diffInDays($to) > 45 ? 'week' : 'day'));
        return [$from, $to, $by];
    }

    /** Rider jobs (Kaon + Pabakal) in scope; the finished time decides the day a job counts on. */
    private function jobs(array $s): Builder
    {
        return FoodOrder::anyKind()->where('food_orders.city_id', $s['city'])->whereNotNull('food_orders.rider_id')
            ->when($s['group'], fn ($q) => $q->whereIn('food_orders.rider_id', Rider::where('rider_group_id', $s['group'])->select('id')));
    }

    private function totals(Builder $q, CarbonImmutable $from, CarbonImmutable $to): array
    {
        $r = (clone $q)->where(fn ($w) => $w->where(fn ($d) => $d->where('status', 'delivered')->whereBetween('delivered_at', [$from, $to]))
                ->orWhere(fn ($c) => $c->where('status', 'cancelled')->whereBetween('cancelled_at', [$from, $to])))
            ->selectRaw("SUM(status = 'delivered') jobs, SUM(status = 'cancelled') cancelled,
                SUM(CASE WHEN status = 'delivered' THEN delivery_fee - IF(merchant_id IS NULL, discount, 0) ELSE 0 END) fees,
                SUM(CASE WHEN status = 'delivered' THEN total ELSE 0 END) collected,
                SUM(CASE WHEN status = 'delivered' THEN COALESCE(items_total, subtotal) ELSE 0 END) goods,
                SUM(CASE WHEN status = 'delivered' AND type = 'pabakal' THEN 1 ELSE 0 END) pabakal,
                SUM(CASE WHEN status = 'delivered' AND type = 'padala' THEN 1 ELSE 0 END) padala,
                COUNT(DISTINCT CASE WHEN status = 'delivered' THEN rider_id END) riders,
                AVG(CASE WHEN status = 'delivered' AND driver_assigned_at IS NOT NULL THEN TIMESTAMPDIFF(MINUTE, driver_assigned_at, delivered_at) END) minutes,
                AVG(CASE WHEN status = 'delivered' THEN rider_rating END) rating")->first();
        $jobs = (int) $r->jobs;
        return ['jobs' => $jobs, 'cancelled' => (int) $r->cancelled, 'fees' => round((float) $r->fees, 2), 'goods' => round((float) $r->goods, 2),
            'collected' => round((float) $r->collected, 2), 'pabakal' => (int) $r->pabakal, 'padala' => (int) $r->padala, 'kaon' => $jobs - (int) $r->pabakal - (int) $r->padala,
            'active_riders' => (int) $r->riders, 'avg_fee' => $jobs ? round((float) $r->fees / $jobs, 2) : 0,
            'avg_minutes' => $r->minutes !== null ? (int) round((float) $r->minutes) : null, 'avg_rating' => $r->rating !== null ? round((float) $r->rating, 2) : null];
    }

    public function summary(Request $request)
    {
        $s = $this->scope($request);
        [$from, $to, $by] = $this->range($request);
        $q = $this->jobs($s);
        $days = $from->diffInDays($to) + 1;
        $prev = $this->totals($q, $from->subDays($days), $from->subSecond());

        $fmt = ['day' => '%Y-%m-%d', 'week' => '%x-W%v', 'month' => '%Y-%m'][$by];
        $rows = (clone $q)->where('status', 'delivered')->whereBetween('delivered_at', [$from, $to])
            ->selectRaw("DATE_FORMAT(delivered_at, '{$fmt}') k, COUNT(*) jobs, SUM(delivery_fee) fees, SUM(COALESCE(items_total, subtotal)) goods")
            ->groupBy('k')->get()->keyBy('k');
        $series = [];
        $step = ['day' => '1 day', 'week' => '1 week', 'month' => '1 month'][$by];
        $start = ['day' => $from, 'week' => $from->startOfWeek(), 'month' => $from->startOfMonth()][$by];
        foreach (CarbonPeriod::create($start, $step, $to) as $p) {
            $k = $p->format(['day' => 'Y-m-d', 'week' => 'o-\WW', 'month' => 'Y-m'][$by]);
            $label = ['day' => $p->format('M j'), 'week' => 'Wk of '.$p->format('M j'), 'month' => $p->format('M Y')][$by];
            $r = $rows[$k] ?? null;
            $series[] = ['key' => $k, 'label' => $label, 'jobs' => (int) ($r->jobs ?? 0), 'fees' => round((float) ($r->fees ?? 0), 2), 'goods' => round((float) ($r->goods ?? 0), 2)];
        }

        $groups = $s['locked'] ? [] : RiderGroup::where('city_id', $s['city'])->orderBy('name')->get()->map(function ($g) use ($s, $from, $to) {
            $t = $this->totals($this->jobs(['group' => $g->id] + $s), $from, $to);
            return ['id' => $g->id, 'name' => $g->name, 'color' => $g->color, 'riders' => Rider::where('rider_group_id', $g->id)->where('status', 'active')->count()] + $t;
        })->sortByDesc('fees')->values();

        return [
            'scope' => ['group' => $s['group'] ? RiderGroup::find($s['group'])?->only(['id', 'name', 'color']) : null, 'locked' => $s['locked']],
            'range' => ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'by' => $by],
            'totals' => $this->totals($q, $from, $to), 'previous' => $prev, 'series' => $series, 'groups' => $groups,
            'riders_online' => Rider::where('city_id', $s['city'])->where('status', 'active')->where('is_online', true)->where('location_at', '>=', now()->subMinutes(5))
                ->when($s['group'], fn ($r) => $r->where('rider_group_id', $s['group']))->count(),
            'open_jobs' => (clone $q)->whereIn('status', FoodOrder::OPEN)->count(),
        ];
    }

    /** One row per rider: jobs and money in the range, plus account state. CSV with ?format=csv. */
    public function riders(Request $request)
    {
        $s = $this->scope($request);
        [$from, $to] = $this->range($request);
        $stats = $this->jobs($s)->where('status', 'delivered')->whereBetween('delivered_at', [$from, $to])
            ->selectRaw('rider_id, COUNT(*) jobs, SUM(delivery_fee) fees, SUM(COALESCE(items_total, subtotal)) goods, AVG(rider_rating) rating, MAX(delivered_at) last_at')
            ->groupBy('rider_id')->get()->keyBy('rider_id');
        $cancelled = $this->jobs($s)->where('status', 'cancelled')->whereBetween('cancelled_at', [$from, $to])
            ->selectRaw('rider_id, COUNT(*) n')->groupBy('rider_id')->pluck('n', 'rider_id');
        $rows = Rider::with(['user', 'group'])->where('city_id', $s['city'])->whereIn('status', ['active', 'suspended'])
            ->when($s['group'], fn ($r) => $r->where('rider_group_id', $s['group']))->get()
            ->map(function (Rider $r) use ($stats, $cancelled) {
                $x = $stats[$r->id] ?? null;
                return ['id' => $r->id, 'name' => $r->user?->name, 'code' => $r->rider_code, 'group' => $r->group?->name, 'group_color' => $r->group?->color,
                    'status' => $r->status, 'online' => $r->is_online && $r->hasFreshLocation(), 'vehicle' => Rider::VEHICLES[$r->vehicle_type] ?? $r->vehicle_type,
                    'jobs' => (int) ($x->jobs ?? 0), 'fees' => round((float) ($x->fees ?? 0), 2), 'goods' => round((float) ($x->goods ?? 0), 2),
                    'cancelled' => (int) ($cancelled[$r->id] ?? 0), 'rating' => $x?->rating !== null ? round((float) $x->rating, 1) : null,
                    'last_job_at' => $x?->last_at ? CarbonImmutable::parse($x->last_at)->toIso8601String() : null,
                    'lifetime_jobs' => $r->jobs_count, 'rating_avg' => round($r->rating_avg, 1)];
            })->sortByDesc('fees')->values();

        if ($request->query('format') === 'csv') {
            Audit::log('delivery.riders_exported', null, ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'group' => $s['group']]);
            return $this->csv("rider-income-{$from->toDateString()}-to-{$to->toDateString()}.csv",
                ['Rider', 'Code', 'Group', 'Status', 'Jobs', 'Fees earned', 'Goods bought', 'Collected from customers', 'Cancelled', 'Rating'],
                $rows->map(fn ($r) => [$r['name'], $r['code'], $r['group'], $r['status'], $r['jobs'], $r['fees'], $r['goods'], $r['fees'] + $r['goods'], $r['cancelled'], $r['rating']]));
        }
        return ['riders' => $rows, 'range' => ['from' => $from->toDateString(), 'to' => $to->toDateString()]];
    }

    /** Every job of one rider in the range. Customer identity is never included. CSV with ?format=csv. */
    public function transactions(Request $request, Rider $rider)
    {
        $s = $this->scope($request);
        if ($rider->city_id !== $s['city'] || ($s['group'] && $rider->rider_group_id !== $s['group']) || ($s['locked'] && $rider->rider_group_id !== $s['group'])) abort(404);
        [$from, $to] = $this->range($request);
        $q = FoodOrder::anyKind()->with('merchant')->where('rider_id', $rider->id)->whereIn('status', ['delivered', 'cancelled'])
            ->whereBetween(DB::raw('COALESCE(delivered_at, cancelled_at)'), [$from, $to])->orderByDesc(DB::raw('COALESCE(delivered_at, cancelled_at)'));
        $row = fn (FoodOrder $o) => [
            'id' => $o->id, 'reference' => $o->reference, 'type' => $o->type, 'status' => $o->status,
            'store' => $o->isErrand() ? $o->store_name : $o->merchant?->name,
            'at' => ($o->delivered_at ?? $o->cancelled_at)?->toIso8601String(),
            'fee' => $o->status === 'delivered' ? (float) $o->delivery_fee : 0, 'goods' => $o->status === 'delivered' ? (float) ($o->items_total ?? $o->subtotal) : 0,
            'distance_m' => $o->distance_m, 'minutes' => $o->driver_assigned_at && $o->delivered_at ? $o->driver_assigned_at->diffInMinutes($o->delivered_at) : null,
            'rating' => $o->rider_rating, 'cancel_reason' => $o->status === 'cancelled' ? $o->cancel_reason : null,
        ];
        $rider->load(['user', 'group']);
        $head = ['id' => $rider->id, 'name' => $rider->user?->name, 'code' => $rider->rider_code, 'group' => $rider->group?->name, 'status' => $rider->status,
            'vehicle' => Rider::VEHICLES[$rider->vehicle_type] ?? $rider->vehicle_type, 'plate_no' => $rider->plate_no,
            'phone' => $rider->user?->phone, 'joined_at' => $rider->reviewed_at?->toDateString()];

        if ($request->query('format') === 'csv') {
            Audit::log('delivery.rider_exported', $rider, ['from' => $from->toDateString(), 'to' => $to->toDateString()]);
            return $this->csv("{$rider->rider_code}-{$from->toDateString()}-to-{$to->toDateString()}.csv",
                ['Date', 'Reference', 'Type', 'Status', 'Store', 'Fee earned', 'Goods bought', 'Collected', 'Distance km', 'Minutes', 'Rating'],
                $q->limit(5000)->get()->map(function ($o) use ($row) { $r = $row($o); return [$r['at'], $r['reference'], ['pabakal' => 'Pabakal', 'padala' => 'Padala'][$r['type']] ?? 'Kaon',
                    $r['status'], $r['store'], $r['fee'], $r['goods'], $r['fee'] + $r['goods'], $r['distance_m'] ? round($r['distance_m'] / 1000, 1) : '', $r['minutes'], $r['rating']]; }));
        }
        return ['rider' => $head, 'totals' => $this->totals(FoodOrder::anyKind()->where('rider_id', $rider->id), $from, $to),
            'transactions' => $q->paginate(25)->through($row), 'range' => ['from' => $from->toDateString(), 'to' => $to->toDateString()]];
    }

    private function csv(string $name, array $head, $rows)
    {
        return response()->streamDownload(function () use ($head, $rows) {
            $out = fopen('php://output', 'w');
            fwrite($out, "\xEF\xBB\xBF"); // so Excel reads ₱ and ñ correctly
            fputcsv($out, $head);
            // Neutralise spreadsheet formulas in text cells (CSV injection).
            foreach ($rows as $r) fputcsv($out, \App\Support\Csv::row($r));
            fclose($out);
        }, $name, ['Content-Type' => 'text/csv; charset=UTF-8']);
    }
}
