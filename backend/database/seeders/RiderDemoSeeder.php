<?php

namespace Database\Seeders;

use App\Models\City;
use App\Models\Rider;
use App\Models\RiderGroup;
use App\Models\User;
use Illuminate\Database\Seeder;

/**
 * Rider groups that operate in Kabankalan, plus DEMO riders (0921000000N).
 * The group list is only a starting point: confirm each group's name and contact person before go-live.
 * Safe to run again (php artisan db:seed --class=RiderDemoSeeder).
 */
class RiderDemoSeeder extends Seeder
{
    public const GROUPS = [
        ['Pasugo', '#DC2626'],
        ['Kab 6111', '#2563EB'],
        ['Quick - Kabankalan Food Delivery', '#EA580C'],
        ['G Delivers', '#16A34A'],
        ['Kabankalan Food Delivery (KFD)', '#9333EA'],
        ['Go Kab Delivery', '#0891B2'],
    ];

    public function run()
    {
        $city = City::where('slug', 'kabankalan')->firstOrFail();
        $groups = [];
        foreach (self::GROUPS as [$name, $color]) {
            $groups[] = RiderGroup::firstOrCreate(['city_id' => $city->id, 'name' => $name], ['color' => $color, 'status' => 'active']);
        }
        if (! app()->environment(['local', 'testing'])) return; // demo data with known passwords: never on a server

        $demo = [['Demo Rider Jun', 0, 'motorcycle', 'active'], ['Demo Rider Mae', 1, 'motorcycle', 'active'],
            ['Demo Rider Paolo', 3, 'bicycle', 'active'], ['Demo Rider Lito', 0, 'motorcycle', 'pending']]; // pending in Pasugo: pasugo@demo.local approves him
        foreach ($demo as $i => [$name, $g, $vehicle, $status]) {
            $user = User::firstOrCreate(['phone' => sprintf('0921000%04d', $i + 1)], ['name' => $name, 'role' => 'rider', 'city_id' => $city->id, 'is_guest' => false]);
            $rider = Rider::firstOrCreate(['user_id' => $user->id], [
                'city_id' => $city->id, 'rider_group_id' => $groups[$g]->id, 'status' => $status, 'vehicle_type' => $vehicle,
                'plate_no' => $vehicle === 'bicycle' ? null : sprintf('DEMO %03d', $i + 1), 'id_type' => "Driver's license", 'id_number' => 'DEMO-'.($i + 1),
            ]);
            if ($status === 'active' && ! $rider->rider_code) {
                $rider->update(['rider_code' => strtoupper($city->code).'-R'.str_pad((string) $rider->id, 5, '0', STR_PAD_LEFT), 'reviewed_at' => now()->subDays(70)]);
            }
        }

        // Group in-charges (see only their own group's riders and income).
        foreach ([['pasugo@demo.local', 'Demo Pasugo In-charge', 0], ['kab6111@demo.local', 'Demo Kab 6111 In-charge', 1]] as [$email, $name, $g]) {
            User::firstOrCreate(['email' => $email], ['name' => $name, 'role' => 'group_admin', 'city_id' => $city->id,
                'rider_group_id' => $groups[$g]->id, 'password' => bcrypt(DemoSeeder::PASSWORD)]);
        }
        $this->history($city);
    }

    /** About 60 days of finished DEMO deliveries so the income dashboards have something to show. References start with KAB-FDEMO. */
    private function history(City $city): void
    {
        if (\App\Models\FoodOrder::both(fn ($q) => $q->where('reference', 'like', '%-FDEMO%'))->exists()) return;
        $riders = Rider::where('city_id', $city->id)->where('status', 'active')->get();
        $customers = User::where('role', 'passenger')->where('phone', 'like', '0918000%')->pluck('id');
        if ($riders->isEmpty() || $customers->isEmpty()) return;
        $stalls = [['Public market stall (DEMO)', 0.0009, 0.0004], ['Plaza burger stand (DEMO)', -0.0012, 0.0010], ['Bakery near the church (DEMO)', 0.0021, -0.0006], ['Night market lechon (DEMO)', -0.0030, -0.0015]];
        $merchants = \App\Models\Merchant::where('city_id', $city->id)->get();
        [$lat, $lng] = [$city->map_center_lat, $city->map_center_lng];
        $seq = 0;
        $rows = [];
        foreach (range(60, 1) as $daysAgo) {
            $day = now()->subDays($daysAgo)->startOfDay();
            foreach ($riders as $i => $r) {
                $n = max(0, random_int(0, 5) - ($i === 2 ? 2 : 0) + ($day->isWeekend() ? 1 : 0));
                for ($k = 0; $k < $n; $k++) {
                    $seq++;
                    $assigned = $day->copy()->addMinutes(random_int(7 * 60, 21 * 60));
                    $done = $assigned->copy()->addMinutes(random_int(18, 55));
                    $pab = random_int(1, 10) <= 6 || $merchants->isEmpty();
                    $dist = random_int(900, 9000);
                    $fee = 30 + max(0, ceil(($dist - 1000) / 1000)) * 8 + ($pab ? 20 : 0);
                    $goods = $pab ? random_int(8, 60) * 10 : random_int(9, 45) * 10;
                    $cancelled = random_int(1, 25) === 1;
                    $s = $stalls[array_rand($stalls)];
                    $m = $pab ? null : $merchants->random();
                    $rows[] = [
                        'reference' => sprintf('%s-FDEMO%05d', strtoupper($city->code), $seq), 'type' => $pab ? 'pabakal' : 'store', 'city_id' => $city->id,
                        'merchant_id' => $m?->id, 'customer_id' => $customers->random(), 'rider_id' => $r->id, 'status' => $cancelled ? 'cancelled' : 'delivered',
                        'store_name' => $pab ? $s[0] : null, 'store_lat' => $pab ? $lat + $s[1] : null, 'store_lng' => $pab ? $lng + $s[2] : null,
                        'request_text' => $pab ? 'DEMO order' : null, 'budget' => $pab ? $goods + 100 : null, 'items_total' => $pab && ! $cancelled ? $goods : null,
                        'subtotal' => $goods, 'delivery_fee' => $fee, 'total' => $goods + $fee, 'items_count' => 1, 'distance_m' => $dist,
                        'deliver_lat' => $lat + random_int(-200, 200) / 10000, 'deliver_lng' => $lng + random_int(-200, 200) / 10000, 'deliver_address' => 'DEMO address',
                        'idempotency_key' => 'demo-'.$seq.'-'.\Illuminate\Support\Str::random(8),
                        'accepted_at' => $assigned, 'driver_assigned_at' => $assigned, 'picked_up_at' => $cancelled ? null : $assigned->copy()->addMinutes(12),
                        'delivered_at' => $cancelled ? null : $done, 'cancelled_at' => $cancelled ? $assigned->copy()->addMinutes(5) : null,
                        'cancel_reason' => $cancelled ? 'Customer changed their mind (DEMO)' : null, 'cancelled_by' => $cancelled ? 'customer' : null,
                        'rider_rating' => ! $cancelled && random_int(1, 3) === 1 ? random_int(4, 5) : null,
                        'created_at' => $assigned->copy()->subMinutes(3), 'updated_at' => $cancelled ? $assigned->copy()->addMinutes(5) : $done,
                    ];
                }
            }
        }
        // Kaon orders go to the food database, Pabakal to the Pasugo database.
        foreach (array_chunk(array_values(array_filter($rows, fn ($r) => $r['type'] === 'store')), 300) as $chunk) \App\Models\FoodOrder::insert($chunk);
        foreach (array_chunk(array_values(array_filter($rows, fn ($r) => $r['type'] !== 'store')), 300) as $chunk) \App\Models\PasugoOrder::insert($chunk);
        foreach ($riders as $r) {
            $done = \App\Models\FoodOrder::anyKind()->where('rider_id', $r->id)->where('status', 'delivered');
            $rated = (clone $done)->whereNotNull('rider_rating');
            $r->update(['jobs_count' => $done->count(), 'rating_count' => $rated->count(), 'rating_avg' => round((float) $rated->avg('rider_rating'), 2)]);
        }
    }
}
