<?php

namespace Tests\Feature;

use App\Models\City;
use App\Models\FoodOrder;
use App\Models\OrderMessage;
use App\Models\Rider;
use App\Models\User;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * "First to take it wins", with real concurrency: several riders press "take job" at the same instant, each in its own
 * PHP process and database connection. Exactly one may win. The rows are really saved (no test transaction), so the
 * test removes them itself. Checked: with the row locks in FoodService::claim removed, all five racers "win".
 */
class RaceTest extends TestCase
{
    protected $connectionsToTransact = [];

    public function test_riders_pressing_take_at_the_same_instant_only_one_wins(): void
    {
        $made = ['users' => [], 'riders' => []];
        $hadCity = City::where('slug', 'racecity')->exists();
        $c = $this->city('racecity');
        try {
            $riders = [];
            foreach (range(1, 4) as $i) {
                $u = User::create(['phone' => '0922'.random_int(1000000, 9999999), 'name' => "Racer {$i}", 'role' => 'rider', 'city_id' => $c->id]);
                $made['users'][] = $u->id;
                $r = Rider::create(['city_id' => $c->id, 'user_id' => $u->id, 'status' => 'active', 'rider_code' => 'RC-'.random_int(10000, 99999),
                    'vehicle_type' => 'motorcycle', 'plate_no' => 'RACE '.$i, 'id_type' => 'Postal ID', 'id_number' => 'X',
                    'is_online' => true, 'lat' => $c->map_center_lat, 'lng' => $c->map_center_lng, 'location_at' => now()]);
                $made['riders'][] = $r->id;
                $riders[] = $r;
            }
            $p = $this->passenger($c);
            $made['users'][] = $p->id;
            $id = $this->actingAs($p)->withHeader('Idempotency-Key', Str::uuid()->toString())->postJson('/api/v1/passenger/food/pabakal', [
                'store_name' => 'Race Store', 'store_lat' => $c->map_center_lat + 0.002, 'store_lng' => $c->map_center_lng,
                'request_text' => '1 bread', 'budget' => 100, 'lat' => $c->map_center_lat + 0.01, 'lng' => $c->map_center_lng + 0.005, 'address' => 'Purok 1',
            ])->assertCreated()->json('order.id');
            $made['order'] = $id;

            // The same rider double-tapping is one of the racers too.
            $racers = [...$riders, $riders[0]];
            $start = microtime(true) + 4; // every process is booted and waiting by then
            $procs = [];
            foreach ($racers as $r) {
                $procs[] = proc_open([PHP_BINARY, base_path('tests/race-claim.php'), (string) $id, (string) $r->id, (string) $start],
                    [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
                $out[] = $pipes;
            }
            $results = [];
            foreach ($procs as $i => $proc) {
                $results[] = trim(stream_get_contents($out[$i][1])).trim(stream_get_contents($out[$i][2]));
                proc_close($proc);
            }

            $this->assertSame(1, count(array_filter($results, fn ($r) => $r === 'won')), 'results: '.implode(', ', $results));
            foreach ($results as $r) $this->assertContains($r, ['won', 'job_taken', 'job_unavailable', 'driver_busy'], 'results: '.implode(', ', $results));
            $o = FoodOrder::locate($id);
            $this->assertNotNull($o->rider_id);
            $this->assertSame(1, FoodOrder::both(fn ($q) => $q->whereIn('active_rider_id', $made['riders']))->count());
        } finally {
            if (! empty($made['order'])) {
                OrderMessage::where('food_order_id', $made['order'])->delete();
                FoodOrder::locate($made['order'])?->forceDelete();
            }
            Rider::whereIn('id', $made['riders'])->delete();
            User::whereIn('id', $made['users'])->delete();
            if (! $hadCity) City::where('slug', 'racecity')->delete();
        }
    }
}
