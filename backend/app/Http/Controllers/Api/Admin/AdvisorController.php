<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\Controller;
use App\Services\BillWatch;
use App\Services\BusinessAdvisor;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;

/**
 * Super admin: unpaid bills to chase (plain database facts) and the local AI's business review of the dashboard.
 * The AI reads the same numbers as the Universal dashboard, as totals only.
 */
class AdvisorController extends Controller
{
    public function show(Request $request, BusinessAdvisor $advisor)
    {
        $cid = $request->validate(['city_id' => 'nullable|integer|exists:cities,id'])['city_id'] ?? null;
        return ['ai' => $advisor->status(), 'bills' => (new BillWatch((int) config('trike.advisor.soon_days')))->forCity($cid)];
    }

    public function analyse(Request $request, BusinessAdvisor $advisor)
    {
        $d = $request->validate(['from' => 'nullable|date_format:Y-m-d', 'to' => 'nullable|date_format:Y-m-d',
            'city_id' => 'nullable|integer|exists:cities,id', 'question' => 'nullable|string|min:2|max:300', 'fresh' => 'nullable|boolean',
            'earlier' => 'nullable|array|max:3', 'earlier.*' => 'string|max:300']);
        $q = isset($d['question']) ? trim($d['question']) : null;
        if ($q !== null && BusinessAdvisor::offTopic($q)) return $advisor->analyse([], $q) + ['facts' => 0];   // refused, model not called

        // A local model takes 10-60 seconds; the review of one range is kept 10 minutes so a reload does not ask again
        // ("fresh" asks again). Questions are never cached.
        // Give the model time, but only ever raise the limit: 0 (no limit, e.g. the CLI) must stay 0.
        $limit = (int) ini_get('max_execution_time');
        if ($limit > 0 && $limit < (int) config('trike.advisor.timeout') + 30) @set_time_limit((int) config('trike.advisor.timeout') + 30);
        // Earlier questions give a follow-up its context; any that the advisor would refuse are dropped.
        $earlier = array_values(array_filter(array_map('trim', $d['earlier'] ?? []), fn ($e) => $e !== '' && ! BusinessAdvisor::offTopic($e)));
        $run = function () use ($advisor, $d, $q, $earlier) {
            $facts = $this->facts($d);
            return $advisor->analyse($facts, $q, $earlier) + ['facts' => count($facts), 'range' => $facts['range'][0], 'at' => now()->toIso8601String()];
        };
        if ($q !== null) return $run();
        $key = 'advisor:'.($d['from'] ?? '').':'.($d['to'] ?? '').':'.($d['city_id'] ?? 'all');
        if (! empty($d['fresh'])) Cache::forget($key);
        return Cache::remember($key, 600, $run);
    }

    /** The dashboard's numbers as key => [value, label]. Totals and rates only: no names of people or stores. */
    private function facts(array $d): array
    {
        $o = app(PlatformController::class)->overview(Request::create('/', 'GET', array_filter(['from' => $d['from'] ?? null, 'to' => $d['to'] ?? null, 'city_id' => $d['city_id'] ?? null])));
        $f = ['range' => ["{$o['range']['from']} to {$o['range']['to']}", 'Date range of "this period"'],
            'city' => [$o['scope']['city']['name'] ?? 'All cities', 'Area covered']];
        $period = ['trips' => 'Tricycle trips completed', 'trips_lost' => 'Trip requests not completed', 'fares' => 'Tricycle fares (pesos)',
            'ride_customers' => 'Passengers who rode', 'orders_placed' => 'Orders placed', 'orders_delivered' => 'Orders delivered',
            'orders_failed' => 'Orders cancelled, rejected or expired', 'kaon' => 'Kaon food orders delivered', 'pabakal' => 'Pabakal orders delivered',
            'padala' => 'Padala parcels delivered', 'gmv' => 'Value of goods delivered (pesos)', 'courier_fees' => 'Delivery fees (pesos)',
            'food_customers' => 'Customers who ordered', 'ad_revenue' => 'Ad money received (pesos)', 'sos' => 'SOS alerts'];
        // Fewer is better for these; more is better for the rest.
        $lessIsBetter = ['trips_lost', 'orders_failed', 'sos'];
        foreach ($period as $k => $label) {
            $now = $o['period'][$k] ?? null;
            $prev = $o['previous'][$k] ?? null;
            if ($now === null) continue;
            $f[$k] = [$now, "{$label}, this period"];
            $f["{$k}_before"] = [$prev, "{$label}, the same length of time before"];
            // The change, already worked out and in words, so the model never calculates (the third value is for checking only).
            if (! $prev && ! $now) continue;
            $diff = round(abs($now - $prev), 2);
            $pct = $prev ? abs((int) round(($now - $prev) / $prev * 100)) : null;
            $meta = ['dir' => $now <=> $prev, 'good' => in_array($k, $lessIsBetter, true) ? -1 : 1, 'by' => array_values(array_filter([$diff, $pct], fn ($x) => $x !== null))];
            $f["{$k}_trend"] = [match (true) {
                ! $prev => "new this period (from 0 to {$now})",
                $now == $prev => "no change (still {$now})",
                default => ($now > $prev ? 'up' : 'down')." {$pct}% (from {$prev} to {$now}, {$diff} ".($now > $prev ? 'more' : 'fewer').')',
            }, "{$label}: change vs before", $meta];
        }
        foreach (['trips_active' => 'Trips happening right now', 'drivers_online' => 'Drivers online now', 'riders_online' => 'Riders online now',
            'orders_open' => 'Orders open now', 'orders_waiting_rider' => 'Orders waiting for a rider now', 'stores_open' => 'Stores open now'] as $k => $label) {
            $f["now_{$k}"] = [$o['now'][$k], $label];
        }
        foreach (['passengers' => 'Passengers signed up (all time)', 'passengers_new' => 'New passengers this period', 'drivers' => 'Active tricycle drivers',
            'riders' => 'Active riders', 'stores' => 'Active stores', 'stores_new' => 'New stores this period', 'ads_running' => 'Ads running'] as $k => $label) {
            $f["people_{$k}"] = [$o['people'][$k], $label];
        }
        foreach (['driver_applications' => 'Driver applications waiting', 'rider_applications' => 'Rider applications waiting',
            'safety_reports' => 'Open safety reports', 'expiring_permits' => 'Drivers with licence or franchise expiring within 30 days',
            'ads_in_review' => 'Ads waiting for review'] as $k => $label) {
            $f["todo_{$k}"] = [$o['attention'][$k], $label];
        }
        $i = $o['insights'];
        foreach (['delivery_minutes' => 'Average minutes from order to delivery', 'order_value' => 'Average order value (pesos)',
            'repeat_customers_pct' => 'Customers who ordered more than once, percent', 'trip_completion_pct' => 'Trip requests completed, percent'] as $k => $label) {
            if ($i['service'][$k] !== null) $f[$k] = [$i['service'][$k], $label];
        }
        foreach (['orders' => 'Orders that used a LazeePH promo', 'given' => 'Promo discounts given (pesos)', 'new_customers' => 'First-time customers brought by promos',
            'owed_now' => 'Promo money still owed to riders (pesos)'] as $k => $label) {
            $f["promo_{$k}"] = [$i['promos'][$k], $label];
        }
        foreach (['billed' => 'Weekly bills issued this period (pesos)', 'collected' => 'Weekly bills collected this period (pesos)',
            'open_now' => 'Weekly bills still open (pesos)', 'overdue_now' => 'Weekly bills overdue (count)'] as $k => $label) {
            $f["bills_{$k}"] = [$i['bills'][$k], $label];
        }
        foreach (['billed' => 'Ads approved this period (pesos)', 'collected' => 'Ad money collected this period (pesos)',
            'outstanding' => 'Ad money not yet paid (pesos)'] as $k => $label) {
            $f["ads_{$k}"] = [$o['ads'][$k], $label];
        }
        $w = (new BillWatch((int) config('trike.advisor.soon_days')))->forCity($d['city_id'] ?? null, 0);
        $f['ads_unpaid_running'] = [$w['ads_owed']['count'], 'Ads running or ended without payment (count)'];
        $f['ads_unpaid_starting'] = [$w['ads_starting_unpaid']['count'], 'Ads starting soon without payment (count)'];
        $f['bills_due_soon'] = [$w['bills_due_soon']['count'], 'Weekly bills due within '.$w['soon_days'].' days (count)'];
        $f['wallet_live'] = [(bool) $i['wallet']['live'], 'E-wallet top-ups switched on'];

        // Busiest and quietest hours, as words the model can repeat ("6 PM to 7 PM").
        $hour = fn (int $h) => date('g A', mktime($h, 0, 0)).' to '.date('g A', mktime(($h + 1) % 24, 0, 0));
        foreach (['trips' => 'trip requests', 'orders' => 'orders'] as $k => $label) {
            $hours = collect($i['hours'])->filter(fn ($h) => $h[$k] > 0);
            if ($hours->isEmpty()) continue;
            $top = $hours->sortByDesc($k)->first();
            $f["busiest_hour_{$k}"] = [$hour($top['hour'])." ({$top[$k]})", "Busiest hour for {$label} (count in brackets)"];
        }
        if (count($o['cities']) > 1) {
            foreach ($o['cities'] as $c) $f['city_'.$c['id']] = ["{$c['name']}: {$c['trips']} trips, {$c['orders']} orders", 'One city this period'];
        }
        return array_filter($f, fn ($v) => $v[0] !== null);
    }
}
