<?php

namespace Tests\Feature;

use App\Models\Driver;
use App\Models\Rider;
use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Tests\TestCase;

class LocationGuardTest extends TestCase
{
    private function send(Driver $d, array $body)
    {
        // Skip the 2 s server throttle between fixes.
        $d->forceFill(['location_at' => now()->subSeconds(10)])->save();
        return $this->actingAs($d->user)->postJson('/api/v1/driver/location', $body);
    }

    private function here(Driver $d, float $dLat = 0.0003): array
    {
        return ['lat' => $d->lat + $dLat, 'lng' => $d->lng, 'accuracy' => 8];
    }

    protected function setUp(): void
    {
        parent::setUp();
        Cache::flush();
    }

    public function test_a_normal_fix_is_accepted(): void
    {
        $d = $this->driver();
        $this->send($d, $this->here($d) + ['mocked' => false, 'fix_at' => now()->getTimestampMs()])->assertOk()->assertJsonPath('accepted', true);
    }

    public function test_mock_location_warns_then_takes_the_driver_offline(): void
    {
        $d = $this->driver();
        $this->send($d, $this->here($d) + ['mocked' => true])->assertStatus(422)->assertJsonPath('code', 'location_rejected')->assertJsonPath('warnings_left', 2);
        $this->send($d->fresh(), $this->here($d) + ['mocked' => true])->assertStatus(422);
        $this->send($d->fresh(), $this->here($d) + ['mocked' => true])->assertStatus(403)->assertJsonPath('code', 'location_blocked');

        $d = $d->fresh();
        $this->assertFalse($d->is_online);
        $this->assertTrue($d->spoof_blocked_until->isFuture());
        // Cannot simply go online again with a clean fix.
        $this->actingAs($d->user)->postJson('/api/v1/driver/availability', ['online' => true] + $this->here($d))
            ->assertStatus(403)->assertJsonPath('code', 'location_blocked');
    }

    public function test_rooted_phone_cannot_go_online_or_send_locations(): void
    {
        $d = $this->driver();
        $this->send($d, $this->here($d) + ['rooted' => true])->assertStatus(403)->assertJsonPath('code', 'rooted_device');
        $this->assertFalse($d->fresh()->is_online);
    }

    public function test_teleport_is_a_strike_small_jumps_are_only_dropped(): void
    {
        $d = $this->driver();
        // ~400 m in 10 s (~145 km/h): dropped, no strike.
        $this->send($d, $this->here($d, 0.0036))->assertStatus(422)->assertJsonPath('code', 'implausible');
        // ~5.5 km in 10 s: teleport strike.
        $this->send($d->fresh(), $this->here($d, 0.05))->assertStatus(422)->assertJsonPath('code', 'location_rejected');
    }

    public function test_old_and_perfect_fixes_are_dropped(): void
    {
        $d = $this->driver();
        $this->send($d, $this->here($d) + ['fix_at' => now()->subMinutes(5)->getTimestampMs()])->assertStatus(422)->assertJsonPath('code', 'stale_location');
        $this->send($d->fresh(), ['accuracy' => 0] + $this->here($d))->assertStatus(422)->assertJsonPath('code', 'suspicious_location');
    }

    public function test_rider_with_mock_location_cannot_go_online(): void
    {
        $c = $this->city();
        $u = User::create(['phone' => '0921'.random_int(1000000, 9999999), 'name' => 'Rider X', 'role' => 'rider', 'city_id' => $c->id]);
        $r = Rider::create(['city_id' => $c->id, 'user_id' => $u->id, 'status' => 'active', 'rider_code' => 'T-R'.random_int(10000, 99999),
            'vehicle_type' => 'motorcycle', 'plate_no' => 'ABC 123', 'id_type' => 'Postal ID', 'id_number' => 'X']);
        $this->actingAs($u)->postJson('/api/v1/rider/availability', ['online' => true, 'lat' => $c->map_center_lat, 'lng' => $c->map_center_lng, 'mocked' => true])
            ->assertStatus(422)->assertJsonPath('code', 'location_rejected');
        $this->assertFalse((bool) $r->fresh()->is_online);
    }
}
