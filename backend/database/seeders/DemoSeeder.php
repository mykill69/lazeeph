<?php

namespace Database\Seeders;

use App\Models\Booking;
use App\Models\City;
use App\Models\Driver;
use App\Models\DriverApplication;
use App\Models\Rating;
use App\Models\SosIncident;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * DEMO DATA — clearly labelled, never for production:
 *  - demo driver codes contain "-D" (KAB-D00001), plates start with "DMO", emails end in @demo.local
 *  - staff passwords are the shared demo password below
 */
class DemoSeeder extends Seeder
{
    public const PASSWORD = 'Demo!Pass2026';

    public function run()
    {
        if (! app()->environment(['local', 'testing'])) return; // demo data with known passwords: never on a server
        mt_srand(42);
        $city = City::where('slug', 'kabankalan')->firstOrFail();
        [$cLat, $cLng] = [$city->map_center_lat, $city->map_center_lng];

        // Staff with a post near the poblacion (offsets in degrees from the city centre), so the deployment map has content.
        $poblacion = $city->barangays()->where('name', 'like', 'Barangay 1%')->value('id');
        foreach ([
            ['city.admin@demo.local', 'Demo City Admin', 'city_admin', null, null, null, false],
            ['ctramo@demo.local', 'Demo CTRAMO Officer', 'ctramo_admin', 'CTRAMO-014', 'City Hall traffic desk', [0.0006, -0.0004], true],
            ['responder@demo.local', 'Demo Responder', 'responder', 'RSP-007', 'Public market terminal', [-0.0021, 0.0017], true],
            ['enforcer.dela@demo.local', 'Liza Delgado', 'responder', 'RSP-011', 'Gaisano / CityMall corner', [0.0042, 0.0031], false],
        ] as [$email, $name, $role, $badge, $post, $off, $duty]) {
            User::firstOrCreate(['email' => $email], ['name' => $name, 'role' => $role, 'city_id' => $city->id, 'password' => bcrypt(self::PASSWORD),
                'badge_no' => $badge, 'post_name' => $post, 'post_barangay_id' => $post ? $poblacion : null,
                'post_lat' => $off ? $cLat + $off[0] : null, 'post_lng' => $off ? $cLng + $off[1] : null,
                'shift' => $post ? '06:00–14:00' : null, 'on_duty' => $duty, 'duty_changed_at' => $duty ? now()->subHours(2) : null]);
        }

        $names = ['Juan Dela Cruz', 'Pedro Santos', 'Ramon Villanueva', 'Jose Bautista', 'Rodel Gonzaga', 'Arnel Magbanua',
            'Noel Tabanera', 'Ricardo Alvarez', 'Jun Ortega', 'Mario Lacson', 'Elmer Gamboa', 'Danilo Javier', 'Rolando Pama', 'Ernesto Sison'];
        $colors = ['Blue', 'Red', 'Green', 'Yellow', 'White', 'Orange'];
        $drivers = collect();
        foreach ($names as $i => $name) {
            $n = $i + 1;
            $user = User::firstOrCreate(['phone' => sprintf('0917000%04d', $n)], ['name' => $name, 'role' => 'driver', 'city_id' => $city->id]);
            $driver = Driver::firstOrCreate(['user_id' => $user->id], [
                'city_id' => $city->id,
                'driver_code' => sprintf('KAB-D%05d', $n),
                'verify_token' => Str::random(40),
                'status' => $n === 13 ? 'suspended' : 'active',
                'status_reason' => $n === 13 ? 'DEMO: pending complaint review' : null,
                'license_no' => sprintf('DEMO-LIC-%05d', $n),
                'license_expiry' => $n === 12 ? today()->addDays(12) : today()->addYears(2),
                'franchise_no' => sprintf('DEMO-MTOP-%04d', $n),
                'franchise_expiry' => $n === 14 ? today()->subDays(3) : today()->addYear(),
                'accredited_at' => today()->subMonths(mt_rand(1, 18)),
                'renewal_due' => today()->addMonths(mt_rand(1, 12)),
                // Only the first 10 are "online" (the simulator keeps them fresh)
                'is_online' => $n <= 10,
                'lat' => $cLat + mt_rand(-200, 200) / 10000,
                'lng' => $cLng + mt_rand(-200, 200) / 10000,
                'location_at' => $n <= 10 ? now() : now()->subHours(3),
                'heading' => mt_rand(0, 359),
            ]);
            Vehicle::firstOrCreate(['driver_id' => $driver->id], [
                'city_id' => $city->id, 'plate_no' => sprintf('DMO%03d', 100 + $n), 'body_no' => (string) (200 + $n),
                'make' => 'Honda TMX 155 sidecar', 'color' => $colors[$i % count($colors)],
            ]);
            $drivers->push($driver->fresh(['user', 'vehicle']));
        }

        $passengers = collect(range(1, 8))->map(fn ($n) => User::firstOrCreate(['phone' => sprintf('0918000%04d', $n)], [
            'name' => $n <= 5 ? ['Ana Reyes', 'Maria Clara Lim', 'Grace Uy', 'Liza Ramos', 'Kim Tan'][$n - 1] : null,
            'role' => 'passenger', 'city_id' => $city->id, 'is_guest' => $n > 5,
        ] + ($n <= 5 ? [ // already registered: name in parts, birthdate and consent on file
            'first_name' => ['Ana', 'Maria Clara', 'Grace', 'Liza', 'Kim'][$n - 1], 'last_name' => ['Reyes', 'Lim', 'Uy', 'Ramos', 'Tan'][$n - 1],
            'birthdate' => '199'.$n.'-0'.$n.'-1'.$n, 'terms_accepted_at' => now(),
        ] : [])));

        // Pending accreditation applications
        foreach ([['Carlo Fernandez', 'DMO201'], ['Benjie Ocampo', 'DMO202'], ['Rey Maglasang', 'DMO203']] as $k => [$name, $plate]) {
            DriverApplication::firstOrCreate(['plate_no' => $plate], [
                'city_id' => $city->id, 'reference' => 'APP-KAB-DEMO0'.($k + 1), 'full_name' => $name,
                'phone' => sprintf('0919000%04d', $k + 1), 'address' => 'DEMO address, Kabankalan City',
                'barangay_id' => $city->barangays()->inRandomOrder()->value('id'),
                'license_no' => 'DEMO-APP-LIC-'.($k + 1), 'license_expiry' => today()->addYears(2),
                'franchise_no' => 'DEMO-APP-MTOP-'.($k + 1), 'franchise_expiry' => today()->addYear(),
                'vehicle_make' => 'Kawasaki Barako sidecar', 'vehicle_color' => 'Blue',
                'status' => $k === 2 ? 'needs_documents' : 'pending',
                'review_notes' => $k === 2 ? 'DEMO: Please upload a clearer copy of the MTOP.' : null,
            ]);
        }

        $this->history($city, $drivers, $passengers);
        $this->activeScenario($city, $drivers, $passengers);
        $this->call(KaonDemoSeeder::class);
        $this->call(RiderDemoSeeder::class);
        $this->call(BillingDemoSeeder::class);
        $this->command?->info('Demo data seeded. Staff password: '.self::PASSWORD);
    }

    /** 14 days of archived trips straight into the transaction DB, plus ratings. */
    private function history(City $city, $drivers, $passengers): void
    {
        if (DB::connection('transactions')->table('trips')->where('reference', 'like', 'KAB-DEMO%')->exists()) return;
        $places = ['Kabankalan Public Market', 'City Plaza', 'Kabankalan City Hall', 'Bus Terminal', 'Provincial Hospital',
            'Gaisano Mall', 'Central Philippines State University', 'Barangay 1 Chapel', 'Tagukon Elementary School', 'Hilamonan Crossing'];
        $statuses = array_merge(array_fill(0, 17, 'completed'), ['cancelled', 'cancelled', 'rejected', 'expired']);
        $active = $drivers->where('status', 'active')->values();
        $seq = 0;

        foreach (range(13, 0) as $daysAgo) {
            $count = mt_rand(18, 34);
            for ($i = 0; $i < $count; $i++) {
                $d = $active[mt_rand(0, $active->count() - 1)];
                $p = $passengers[mt_rand(0, $passengers->count() - 1)];
                $status = $statuses[mt_rand(0, count($statuses) - 1)];
                $at = today()->subDays($daysAgo)->setTime(mt_rand(5, 21), mt_rand(0, 59));
                if ($at->isFuture()) continue;
                $dist = mt_rand(700, 5200);
                $seq++;
                $from = $places[mt_rand(0, 9)];
                $to = $places[mt_rand(0, 9)];
                $tripId = DB::connection('transactions')->table('trips')->insertGetId([
                    'booking_id' => 900000 + $seq, 'reference' => sprintf('KAB-DEMO%05d', $seq), 'city_id' => $city->id,
                    'passenger_id' => $p->id, 'passenger_is_guest' => $p->is_guest, 'driver_id' => $d->id,
                    'driver_code' => $d->driver_code, 'driver_name' => $d->user->name, 'plate_no' => $d->vehicle->plate_no,
                    'final_status' => $status, 'dispatch_mode' => mt_rand(0, 3) ? 'nearest' : 'selected',
                    'pickup_lat' => $city->map_center_lat + mt_rand(-150, 150) / 10000, 'pickup_lng' => $city->map_center_lng + mt_rand(-150, 150) / 10000,
                    'pickup_address' => $from, 'dest_lat' => $city->map_center_lat + mt_rand(-150, 150) / 10000,
                    'dest_lng' => $city->map_center_lng + mt_rand(-150, 150) / 10000, 'dest_address' => $to,
                    'distance_m' => $dist, 'duration_s' => (int) ($dist / 5.5),
                    'trip_seconds' => $status === 'completed' ? (int) ($dist / 5) : null,
                    'fare_estimate' => $status === 'completed' ? round(15 + max(0, $dist / 1000 - 1) * 5) : null,
                    'cancelled_by' => $status === 'cancelled' ? 'passenger' : ($status === 'completed' ? null : 'system'),
                    'cancel_reason' => ['cancelled' => 'Changed plans', 'rejected' => 'Driver declined', 'expired' => 'No response from driver'][$status] ?? null,
                    'requested_at' => $at, 'accepted_at' => $status === 'completed' ? $at->copy()->addMinute() : null,
                    'started_at' => $status === 'completed' ? $at->copy()->addMinutes(6) : null,
                    'ended_at' => $at->copy()->addMinutes(20), 'archived_at' => $at->copy()->addMinutes(21),
                ]);
                DB::connection('transactions')->statement(
                    "INSERT INTO daily_summaries (city_id, day, {$status}, distance_m, created_at, updated_at) VALUES (?, ?, 1, ?, NOW(), NOW())
                     ON DUPLICATE KEY UPDATE {$status} = {$status} + 1, distance_m = distance_m + VALUES(distance_m)",
                    [$city->id, $at->toDateString(), $status === 'completed' ? $dist : 0]);
            }
        }

        // A handful of completed demo bookings in the main DB carry the ratings (ratings need a real booking row).
        foreach ($active->take(9) as $k => $d) {
            foreach (range(1, mt_rand(3, 6)) as $j) {
                $p = $passengers[mt_rand(0, 4)];
                $b = Booking::create([
                    'city_id' => $city->id, 'reference' => 'KAB-DEMO-R'.$d->id.$j, 'passenger_id' => $p->id, 'driver_id' => $d->id,
                    'status' => 'completed', 'dispatch_mode' => 'nearest', 'pickup_lat' => $city->map_center_lat, 'pickup_lng' => $city->map_center_lng,
                    'pickup_address' => $places[mt_rand(0, 9)], 'dest_lat' => $city->map_center_lat + 0.01, 'dest_lng' => $city->map_center_lng + 0.01,
                    'dest_address' => $places[mt_rand(0, 9)], 'distance_m' => mt_rand(900, 4000), 'idempotency_key' => Str::uuid(),
                    'created_at' => now()->subDays(mt_rand(1, 12)), 'accepted_at' => now()->subDays(13), 'completed_at' => now()->subDays(13),
                    'archived_at' => now(),
                ]);
                Rating::create(['booking_id' => $b->id, 'city_id' => $city->id, 'rater_id' => $p->id, 'ratee_id' => $d->user_id,
                    'rater_role' => 'passenger', 'stars' => $k < 6 ? mt_rand(4, 5) : mt_rand(2, 5),
                    'comment' => mt_rand(0, 2) ? null : ['Safe and polite driver.', 'Arrived quickly, thank you!', 'Very careful on the road.', 'A bit late but okay.'][mt_rand(0, 3)]]);
            }
            $stats = Rating::where('ratee_id', $d->user_id)->selectRaw('AVG(stars) a, COUNT(*) c')->first();
            $d->update(['rating_avg' => round($stats->a, 2), 'rating_count' => $stats->c, 'trips_count' => mt_rand(40, 400)]);
        }
    }

    /** One live trip with an open SOS so the emergency console has something to show. */
    private function activeScenario(City $city, $drivers, $passengers): void
    {
        if (SosIncident::where('reference', 'like', 'SOS-DEMO%')->exists()) return;
        $d = $drivers[9];
        $p = $passengers[0];
        $b = Booking::create([
            'city_id' => $city->id, 'reference' => 'KAB-DEMO-LIVE1', 'passenger_id' => $p->id, 'driver_id' => $d->id,
            'status' => 'in_progress', 'dispatch_mode' => 'nearest',
            'pickup_lat' => $d->lat, 'pickup_lng' => $d->lng, 'pickup_address' => 'DEMO: Kabankalan Public Market',
            'dest_lat' => $city->map_center_lat - 0.012, 'dest_lng' => $city->map_center_lng + 0.009, 'dest_address' => 'DEMO: Provincial Hospital',
            'distance_m' => 2400, 'duration_s' => 480, 'idempotency_key' => Str::uuid(),
            'accepted_at' => now()->subMinutes(9), 'arrived_at' => now()->subMinutes(5), 'started_at' => now()->subMinutes(3),
            'active_passenger_id' => $p->id, 'active_driver_id' => $d->id,
        ]);
        $sos = SosIncident::create([
            'city_id' => $city->id, 'reference' => 'SOS-DEMO-0001', 'client_ref' => Str::uuid(), 'booking_id' => $b->id,
            'passenger_id' => $p->id, 'driver_id' => $d->id, 'driver_code' => $d->driver_code, 'driver_name' => $d->user->name,
            'plate_no' => $d->vehicle->plate_no, 'lat' => $d->lat + 0.0004, 'lng' => $d->lng + 0.0003, 'accuracy_m' => 12,
            'driver_lat' => $d->lat, 'driver_lng' => $d->lng, 'driver_location_at' => now(), 'triggered_at' => now()->subMinute(), 'status' => 'new',
        ]);
        $sos->locations()->create(['source' => 'passenger', 'lat' => $sos->lat, 'lng' => $sos->lng, 'accuracy_m' => 12]);
        DB::connection('audit')->table('sos_logs')->insert(['sos_incident_id' => $sos->id, 'city_id' => $city->id, 'action' => 'triggered',
            'to_status' => 'new', 'actor_id' => $p->id, 'actor_role' => 'passenger', 'notes' => 'DEMO incident', 'created_at' => now()]);
    }
}
