<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\Controller;
use App\Models\Ad;
use App\Models\AdRate;
use App\Models\Booking;
use App\Models\City;
use App\Models\Driver;
use App\Models\DriverApplication;
use App\Models\FoodOrder;
use App\Models\Merchant;
use App\Models\Rider;
use App\Models\RiderGroup;
use App\Models\SafetyReport;
use App\Models\SosIncident;
use App\Models\User;
use Carbon\CarbonImmutable;
use Carbon\CarbonPeriod;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Super admin "universal dashboard": every service (rides, Kaon, Pabakal, riders, stores, ads, safety)
 * across every city, or one city. Counts and money only; no personal data.
 */
class PlatformController extends Controller
{
    private const FMT = ['day' => ['%Y-%m-%d', 'Y-m-d', 'M j'], 'week' => ['%x-W%v', 'o-\WW', '\W\k \o\f M j'], 'month' => ['%Y-%m', 'Y-m', 'M Y']];

    public function overview(Request $request)
    {
        $d = $request->validate(['from' => 'nullable|date_format:Y-m-d', 'to' => 'nullable|date_format:Y-m-d',
            'by' => 'nullable|in:day,week,month', 'city_id' => 'nullable|integer|exists:cities,id']);
        $to = isset($d['to']) ? CarbonImmutable::parse($d['to'])->endOfDay() : CarbonImmutable::now()->endOfDay();
        $from = isset($d['from']) ? CarbonImmutable::parse($d['from'])->startOfDay() : $to->subDays(29)->startOfDay();
        if ($from->gt($to)) [$from, $to] = [$to->startOfDay(), $from->endOfDay()];
        if ($from->diffInDays($to) > 400) $from = $to->subDays(400)->startOfDay();
        $span = $from->diffInDays($to);
        $by = $d['by'] ?? ($span > 120 ? 'month' : ($span > 45 ? 'week' : 'day'));
        $cid = $d['city_id'] ?? null;
        $city = fn ($q, $col = 'city_id') => $q->when($cid, fn ($w) => $w->where($col, $cid));

        $period = $this->period($from, $to, $cid);
        $prevTo = $from->subSecond();
        $previous = $this->period($prevTo->subDays($span)->startOfDay(), $prevTo, $cid);

        $freshDriver = now()->subSeconds(120);
        $freshRider = now()->subMinutes(5);
        $now = [
            'trips_active' => $city(Booking::query())->active()->count(),
            'drivers_online' => $city(Driver::query())->where('status', 'active')->where('is_online', true)->where('location_at', '>=', $freshDriver)->count(),
            'riders_online' => $city(Rider::query())->where('status', 'active')->where('is_online', true)->where('location_at', '>=', $freshRider)->count(),
            'orders_open' => $city(FoodOrder::anyKind())->whereIn('status', FoodOrder::OPEN)->count(),
            'orders_waiting_rider' => $city(FoodOrder::anyKind())->whereNull('driver_id')->whereNull('rider_id')
                ->where(fn ($q) => $q->where(fn ($s) => $s->where('type', 'store')->whereIn('status', FoodOrder::CLAIMABLE))->orWhere(fn ($p) => $p->whereIn('type', ['pabakal', 'padala'])->where('status', 'placed')))->count(),
            'stores_open' => $city(Merchant::query())->where('status', 'active')->where('is_open', true)->count(),
            'sos_open' => $city(SosIncident::query())->whereIn('status', SosIncident::OPEN)->count(),
        ];
        $attention = [
            'driver_applications' => $city(DriverApplication::query())->whereIn('status', ['pending', 'needs_documents'])->count(),
            'rider_applications' => $city(Rider::query())->where('status', 'pending')->count(),
            'safety_reports' => $city(SafetyReport::query())->where('status', 'open')->count(),
            'expiring_permits' => $city(Driver::query())->where('status', 'active')
                ->where(fn ($q) => $q->where('license_expiry', '<=', today()->addDays(30))->orWhere('franchise_expiry', '<=', today()->addDays(30)))->count(),
            'ads_unpaid' => $city(Ad::query())->where('active', true)->where('paid', false)->where('contract_amount', '>', 0)->count(),
            'ads_in_review' => $city(Ad::query())->where('review_status', 'pending')->count(),
        ];
        $people = [
            'passengers' => $city(User::query())->where('role', 'passenger')->count(),
            'passengers_new' => $city(User::query())->where('role', 'passenger')->whereBetween('created_at', [$from, $to])->count(),
            'drivers' => $city(Driver::query())->where('status', 'active')->count(),
            'riders' => $city(Rider::query())->where('status', 'active')->count(),
            'rider_groups' => $city(RiderGroup::query())->where('status', 'active')->count(),
            'stores' => $city(Merchant::query())->where('status', 'active')->count(),
            'stores_new' => $city(Merchant::query())->whereBetween('created_at', [$from, $to])->count(),
            'staff' => $city(User::query())->whereIn('role', config('trike.staff_roles'))->where('role', '!=', 'super_admin')->count(),
            'ads_running' => $city(Ad::query())->where('active', true)
                ->where(fn ($q) => $q->whereNull('ends_on')->orWhere('ends_on', '>=', today()))->count(),
        ];

        // Cities, side by side (only when looking at all of them).
        $cities = $cid ? [] : City::orderBy('name')->get(['id', 'name'])->map(function ($c) use ($from, $to, $freshDriver, $freshRider) {
            $p = $this->period($from, $to, $c->id);
            return ['id' => $c->id, 'name' => $c->name, 'trips' => $p['trips'], 'fares' => $p['fares'], 'orders' => $p['orders_delivered'],
                'gmv' => $p['gmv'], 'courier_fees' => $p['courier_fees'],
                'drivers_online' => Driver::where('city_id', $c->id)->where('status', 'active')->where('is_online', true)->where('location_at', '>=', $freshDriver)->count(),
                'riders_online' => Rider::where('city_id', $c->id)->where('status', 'active')->where('is_online', true)->where('location_at', '>=', $freshRider)->count(),
                'sos_open' => SosIncident::where('city_id', $c->id)->whereIn('status', SosIncident::OPEN)->count()];
        })->values();

        $delivered = fn () => $city(FoodOrder::anyKind(), 'food_orders.city_id')->where('food_orders.status', 'delivered')->whereBetween('food_orders.delivered_at', [$from, $to]);
        $topStores = $delivered()->join((new Merchant)->getTable().' as merchants', 'merchants.id', '=', 'food_orders.merchant_id')->where('food_orders.type', 'store')
            ->groupBy('merchants.id', 'merchants.name', 'merchants.brand_color')
            ->selectRaw('merchants.id, merchants.name, merchants.brand_color color, COUNT(*) orders, SUM(food_orders.subtotal) sales')
            ->orderByDesc('sales')->limit(5)->get()->map(fn ($r) => ['id' => $r->id, 'name' => $r->name, 'color' => $r->color, 'orders' => (int) $r->orders, 'sales' => round((float) $r->sales, 2)]);
        $topGroups = $delivered()->join((new Rider)->getTable().' as riders', 'riders.id', '=', 'food_orders.rider_id')->join((new RiderGroup)->getTable().' as rider_groups', 'rider_groups.id', '=', 'riders.rider_group_id')
            ->groupBy('rider_groups.id', 'rider_groups.name', 'rider_groups.color')
            ->selectRaw('rider_groups.id, rider_groups.name, rider_groups.color, COUNT(*) jobs, SUM(food_orders.delivery_fee) fees')
            ->orderByDesc('fees')->limit(6)->get()->map(fn ($r) => ['id' => $r->id, 'name' => $r->name, 'color' => $r->color, 'jobs' => (int) $r->jobs, 'fees' => round((float) $r->fees, 2)]);

        return [
            'scope' => ['city' => $cid ? City::find($cid, ['id', 'name']) : null, 'cities' => City::orderBy('name')->get(['id', 'name'])],
            'range' => ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'by' => $by],
            'period' => $period, 'previous' => $previous, 'now' => $now, 'attention' => $attention, 'people' => $people,
            'series' => $this->series($from, $to, $by, $cid),
            'cities' => $cities, 'top_stores' => $topStores, 'top_groups' => $topGroups,
            'ads' => $this->adBilling($from, $to, $cid),
        ];
    }

    /** Totals for one window. Trips live in the transaction archive (completed trips are archived when they end). */
    private function period(CarbonImmutable $from, CarbonImmutable $to, ?int $cid): array
    {
        $t = DB::connection('transactions')->table('trips')->when($cid, fn ($q) => $q->where('city_id', $cid))->whereBetween('requested_at', [$from, $to])
            ->selectRaw("SUM(final_status = 'completed') done, SUM(final_status <> 'completed') lost,
                SUM(CASE WHEN final_status = 'completed' THEN fare_estimate ELSE 0 END) fares, COUNT(DISTINCT CASE WHEN final_status = 'completed' THEN passenger_id END) riders")->first();
        $f = FoodOrder::anyKind()->when($cid, fn ($q) => $q->where('city_id', $cid))
            ->where(fn ($w) => $w->whereBetween('delivered_at', [$from, $to])->orWhereBetween('cancelled_at', [$from, $to])->orWhere(fn ($x) => $x->whereBetween('created_at', [$from, $to])))
            ->selectRaw("SUM(created_at BETWEEN ? AND ?) placed,
                SUM(status = 'delivered' AND delivered_at BETWEEN ? AND ?) delivered,
                SUM(status IN ('cancelled','rejected','expired') AND created_at BETWEEN ? AND ?) failed,
                SUM(CASE WHEN status = 'delivered' AND delivered_at BETWEEN ? AND ? AND type = 'pabakal' THEN 1 ELSE 0 END) pabakal,
                SUM(CASE WHEN status = 'delivered' AND delivered_at BETWEEN ? AND ? AND type = 'padala' THEN 1 ELSE 0 END) padala,
                SUM(CASE WHEN status = 'delivered' AND delivered_at BETWEEN ? AND ? THEN COALESCE(items_total, subtotal) ELSE 0 END) gmv,
                SUM(CASE WHEN status = 'delivered' AND delivered_at BETWEEN ? AND ? THEN delivery_fee ELSE 0 END) fees,
                COUNT(DISTINCT CASE WHEN status = 'delivered' AND delivered_at BETWEEN ? AND ? THEN customer_id END) customers",
                array_merge(...array_fill(0, 8, [$from, $to])))->first();
        $delivered = (int) $f->delivered;
        return [
            'trips' => (int) $t->done, 'trips_lost' => (int) $t->lost, 'fares' => round((float) $t->fares, 2), 'ride_customers' => (int) $t->riders,
            'orders_placed' => (int) $f->placed, 'orders_delivered' => $delivered, 'orders_failed' => (int) $f->failed,
            'pabakal' => (int) $f->pabakal, 'padala' => (int) $f->padala, 'kaon' => $delivered - (int) $f->pabakal - (int) $f->padala,
            'gmv' => round((float) $f->gmv, 2), 'courier_fees' => round((float) $f->fees, 2), 'food_customers' => (int) $f->customers,
            'ad_revenue' => round((float) Ad::query()->when($cid, fn ($q) => $q->where('city_id', $cid))->where('paid', true)->whereNotNull('paid_at')
                ->whereBetween('paid_at', [$from, $to])->sum('contract_amount'), 2),
            'sos' => SosIncident::query()->when($cid, fn ($q) => $q->where('city_id', $cid))->whereBetween('created_at', [$from, $to])->count(),
        ];
    }

    private function series(CarbonImmutable $from, CarbonImmutable $to, string $by, ?int $cid): array
    {
        [$sql, $php, $label] = self::FMT[$by];
        $trips = DB::connection('transactions')->table('trips')->when($cid, fn ($q) => $q->where('city_id', $cid))
            ->where('final_status', 'completed')->whereBetween('requested_at', [$from, $to])
            ->selectRaw("DATE_FORMAT(requested_at, '$sql') k, COUNT(*) n, SUM(fare_estimate) fares")->groupBy('k')->get()->keyBy('k');
        $food = FoodOrder::anyKind()->when($cid, fn ($q) => $q->where('city_id', $cid))->where('status', 'delivered')->whereBetween('delivered_at', [$from, $to])
            ->selectRaw("DATE_FORMAT(delivered_at, '$sql') k, COUNT(*) n, SUM(COALESCE(items_total, subtotal)) gmv, SUM(delivery_fee) fees")->groupBy('k')->get()->keyBy('k');
        $step = ['day' => '1 day', 'week' => '1 week', 'month' => '1 month'][$by];
        $start = ['day' => $from, 'week' => $from->startOfWeek(), 'month' => $from->startOfMonth()][$by];
        $out = [];
        foreach (CarbonPeriod::create($start, $step, $to) as $p) {
            $k = $p->format($php);
            $out[] = ['key' => $k, 'label' => $p->format($label), 'trips' => (int) ($trips[$k]->n ?? 0), 'fares' => round((float) ($trips[$k]->fares ?? 0), 2),
                'orders' => (int) ($food[$k]->n ?? 0), 'gmv' => round((float) ($food[$k]->gmv ?? 0), 2), 'courier_fees' => round((float) ($food[$k]->fees ?? 0), 2)];
        }
        return $out;
    }

    /** Ads and billing: rate card, what was billed (approved contracts started in the window), collected, still owed. */
    private function adBilling(CarbonImmutable $from, CarbonImmutable $to, ?int $cid): array
    {
        $ads = fn () => Ad::query()->when($cid, fn ($q) => $q->where('city_id', $cid));
        $rateCity = $cid ?: City::where('slug', config('trike.default_city'))->value('id');
        $billed = $ads()->where('review_status', 'approved')->whereBetween('created_at', [$from, $to]);
        $byType = (clone $billed)->groupBy('advertiser_type')
            ->selectRaw('advertiser_type t, COUNT(*) n, SUM(contract_amount) billed, SUM(CASE WHEN paid THEN contract_amount ELSE 0 END) paid')->get()
            ->map(fn ($r) => ['type' => $r->t, 'label' => AdRate::TYPES[$r->t] ?? $r->t, 'ads' => (int) $r->n, 'billed' => round((float) $r->billed, 2), 'paid' => round((float) $r->paid, 2)])
            ->sortByDesc('billed')->values();
        $owing = $ads()->where('review_status', 'approved')->where('paid', false)->where('contract_amount', '>', 0)
            ->groupBy('advertiser')->selectRaw('advertiser, COUNT(*) n, SUM(contract_amount) due, MIN(created_at) since')->orderByDesc('due')->limit(6)->get()
            ->map(fn ($r) => ['advertiser' => $r->advertiser, 'ads' => (int) $r->n, 'due' => round((float) $r->due, 2), 'since' => (string) $r->since]);
        $live = $ads()->where('active', true)->where('review_status', 'approved')
            ->where(fn ($w) => $w->whereNull('starts_on')->orWhere('starts_on', '<=', today()))
            ->where(fn ($w) => $w->whereNull('ends_on')->orWhere('ends_on', '>=', today()))
            ->groupBy('placement')->selectRaw('placement, COUNT(*) n')->pluck('n', 'placement');
        return [
            'billed' => round((float) (clone $billed)->sum('contract_amount'), 2),
            'collected' => round((float) $ads()->where('paid', true)->whereBetween('paid_at', [$from, $to])->sum('contract_amount'), 2),
            'outstanding' => round((float) $ads()->where('review_status', 'approved')->where('paid', false)->sum('contract_amount'), 2),
            'in_review' => $ads()->where('review_status', 'pending')->count(),
            'live' => ['all' => (int) ($live['all'] ?? 0), 'home' => (int) ($live['home'] ?? 0), 'food' => (int) ($live['food'] ?? 0)],
            'by_type' => $byType, 'owing' => $owing,
            'types' => AdRate::TYPES, 'placements' => AdRate::PLACEMENTS,
            'rate_city' => City::find($rateCity, ['id', 'name']),
            'rates' => AdRate::where('city_id', $rateCity)->get(['advertiser_type', 'placement', 'per_day', 'per_week', 'per_month']),
        ];
    }
}
