<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\Controller;
use App\Models\City;
use App\Models\FoodOrder;
use App\Services\EarningsService;
use App\Services\FoodService;
use App\Support\Audit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Pabakal and Padala prices and LazeePH's cut, on the admin dashboard. Anyone who sees the dashboard can read them
 * (customers see the same prices in the app); only the super admin (billing.rates) changes them. A change applies
 * to new orders at once; a job a rider already took keeps the cut it was taken with (FoodOrder::cut_rule).
 * Sakay (tricycle) is never charged and is not on this page.
 */
class DeliveryPricingController extends Controller
{
    private const SIZES = ['small', 'medium', 'large'];
    /** A motorbike rider carries at most this; the pricing page can lower it, never raise it. */
    private const HARD_MAX_KG = 10;

    public function show(Request $request)
    {
        $city = $this->city($request);
        return ['city' => ['id' => $city->id, 'name' => $city->name], 'pricing' => $this->pricing($city),
            'examples' => $this->examples($city), 'can_edit' => $request->user()->hasPermission('billing.rates')];
    }

    public function update(Request $request)
    {
        $money = 'required|numeric|between:0,1000';
        $d = $request->validate([
            'city_id' => 'required|integer|exists:cities,id',
            'pabakal.base' => 'required|numeric|between:0,500', 'pabakal.base_km' => 'required|numeric|between:0,20', 'pabakal.per_km' => 'required|numeric|between:0,100',
            'pabakal.extra_store_fee' => 'required|numeric|between:0,200',
            'pabakal.cut_pct' => 'required|numeric|between:0,30', 'pabakal.cut_multi_pct' => 'required|numeric|between:0,30', 'pabakal.cut_cap' => 'required|numeric|between:0,200',
            'pabakal.cut_multi_cap' => 'required|numeric|between:0,200',
            'pabakal.cut_min' => 'required|numeric|min:0|lte:pabakal.cut_cap|lte:pabakal.cut_multi_cap',
            'padala.base' => 'required|numeric|between:0,500', 'padala.base_km' => 'required|numeric|between:0,20', 'padala.per_km' => 'required|numeric|between:0,100',
            'padala.size_fee' => 'required|array', 'padala.max_kg' => 'required|array', 'padala.cut_cap' => 'required|array',
            'padala.size_fee.*' => 'numeric|between:0,500', 'padala.max_kg.*' => 'numeric|between:0.5,'.self::HARD_MAX_KG, 'padala.cut_cap.*' => 'numeric|between:0,200',
            'padala.cut_pct' => 'required|numeric|between:0,30',
        ], ['padala.max_kg.*.between' => 'A rider carries at most '.self::HARD_MAX_KG.' kg.']);
        foreach (['size_fee', 'max_kg', 'cut_cap'] as $k) {
            if (array_diff(self::SIZES, array_keys($d['padala'][$k]))) {
                throw ValidationException::withMessages(["padala.{$k}" => 'Give small, medium and large.']);
            }
        }
        $kg = array_map('floatval', array_intersect_key($d['padala']['max_kg'], array_flip(self::SIZES)));
        if (! ($kg['small'] <= $kg['medium'] && $kg['medium'] <= $kg['large'])) {
            throw ValidationException::withMessages(['padala.max_kg' => 'Each size must carry at least as much as the one before.']);
        }
        $num = fn (array $a) => array_map('floatval', array_intersect_key($a, array_flip(self::SIZES)));
        $p = $d['pabakal'];
        $q = $d['padala'];

        $out = DB::transaction(function () use ($d, $p, $q, $kg, $num, $request) {
            $city = City::whereKey($d['city_id'])->lockForUpdate()->firstOrFail();
            $before = $this->pricing($city);
            $s = $city->settings ?? [];
            $s['food']['pabakal'] = array_replace($s['food']['pabakal'] ?? [], [
                'fare' => ['base' => (float) $p['base'], 'base_km' => (float) $p['base_km'], 'per_km' => (float) $p['per_km']],
                'extra_store_fee' => (float) $p['extra_store_fee']]);
            $s['food']['padala'] = array_replace($s['food']['padala'] ?? [], [
                'fare' => ['base' => (float) $q['base'], 'base_km' => (float) $q['base_km'], 'per_km' => (float) $q['per_km']],
                'size_fee' => $num($q['size_fee']), 'max_kg' => $kg]);
            $s['earnings']['pabakal_cut'] = ['pct' => (float) $p['cut_pct'], 'multi_pct' => (float) $p['cut_multi_pct'], 'min' => (float) $p['cut_min'], 'cap' => (float) $p['cut_cap'], 'multi_cap' => (float) $p['cut_multi_cap']];
            $s['earnings']['padala_cut'] = ['pct' => (float) $q['cut_pct'], 'cap' => $num($q['cut_cap'])];
            $city->update(['settings' => $s]);
            $after = $this->pricing($city->fresh());
            // Only what changed ("padala.cut_cap.large" => [20, 25]): short enough to keep whole in the audit trail.
            [$b, $a] = [\Illuminate\Support\Arr::dot($before), \Illuminate\Support\Arr::dot($after)];
            $diff = [];
            foreach ($a as $k => $v) if (($b[$k] ?? null) != $v) $diff[$k] = [$b[$k] ?? null, $v];
            if ($diff) Audit::log('billing.delivery_pricing_changed', $city, $diff, $request->user(), $city->id);
            return $city->fresh();
        });
        \Cache::forget("public-config:{$out->slug}");
        return ['pricing' => $this->pricing($out), 'examples' => $this->examples($out)];
    }

    private function city(Request $request): City
    {
        $user = $request->user();
        $id = $user->isSuperAdmin() ? ($request->integer('city_id') ?: $user->city_id) : $user->city_id;
        return $id ? City::findOrFail($id) : City::where('slug', config('trike.default_city'))->firstOrFail();
    }

    private function pricing(City $city): array
    {
        $pb = (array) $city->setting('food.pabakal');
        $pd = (array) $city->setting('food.padala');
        $e = (array) $city->setting('earnings');
        return [
            'pabakal' => $pb['fare'] + ['extra_store_fee' => (float) $pb['extra_store_fee'], 'max_stores' => (int) $pb['max_stores'],
                'cut_pct' => (float) $e['pabakal_cut']['pct'], 'cut_multi_pct' => (float) $e['pabakal_cut']['multi_pct'],
                'cut_min' => (float) ($e['pabakal_cut']['min'] ?? 0), 'cut_cap' => (float) $e['pabakal_cut']['cap'],
                'cut_multi_cap' => (float) ($e['pabakal_cut']['multi_cap'] ?? $e['pabakal_cut']['cap'])],
            'padala' => $pd['fare'] + ['size_fee' => $pd['size_fee'], 'max_kg' => $pd['max_kg'],
                'cut_pct' => (float) $e['padala_cut']['pct'], 'cut_cap' => $e['padala_cut']['cap']],
        ];
    }

    /** What a customer pays and what LazeePH gets, for a few typical trips, worked out by the same code the apps use. */
    private function examples(City $city): array
    {
        $e = (array) $city->setting('earnings');
        $pb = (array) $city->setting('food.pabakal');
        $pd = (array) $city->setting('food.padala');
        $row = function (string $label, int $m) use ($e, $pb, $pd) {
            $fare = FoodService::riderFare($pb['fare'], $m);
            $extra = (float) $pb['extra_store_fee'];
            $pab = fn (int $stores) => $this->cut(['type' => 'pabakal', 'delivery_fee' => $fare + $extra * ($stores - 1), 'extra_store_fee' => $extra * ($stores - 1),
                'extra_stores' => array_fill(0, $stores - 1, ['status' => 'ok', 'fee' => $extra])], $e);
            $more = max(1, min(3, (int) $pb['max_stores']));   // never more stores than an order may have
            $out = ['label' => $label, 'km' => round($m / 1000, 1), 'pabakal' => $pab(1), 'pabakal_more' => $pab($more), 'more_stores' => $more];
            foreach (self::SIZES as $size) {
                $out['padala_'.$size] = $this->cut(['type' => 'padala', 'parcel_size' => $size,
                    'delivery_fee' => FoodService::riderFare($pd['fare'], $m) + (float) ($pd['size_fee'][$size] ?? 0)], $e);
            }
            return $out;
        };
        return [$row('In town', 2000), $row('Nearby barangay', 6000), $row('CPSU Main, Camingawan', 19000)];
    }

    private function cut(array $attrs, array $earnings): array
    {
        $o = new FoodOrder();
        $o->forceFill($attrs);
        return ['fee' => (float) $o->delivery_fee, 'lazeeph' => EarningsService::riderCut($o, $earnings)[1] ?? 0.0];
    }
}
