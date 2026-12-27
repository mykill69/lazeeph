<?php

namespace Tests;

use App\Models\City;
use App\Models\Driver;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

abstract class TestCase extends BaseTestCase
{
    use CreatesApplication, RefreshDatabase;

    /** Wrap all three databases in the per-test transaction. */
    protected $connectionsToTransact = ['mysql', 'transactions', 'audit'];

    protected function setUp(): void
    {
        parent::setUp();
        // No external map calls in tests: routing falls back to the approximation.
        Http::fake(['*' => Http::response([], 500)]);
        // Tests call the API as the apps would; AppOnlyTest switches the app-only rule back on.
        config(['trike.security.app_only' => false]);
        // A Pabakal rate different from the others, so the tests prove each service uses its own rate.
        config(['trike.city_defaults.earnings.job_fee_pabakal' => 2.5]);
        // The live face check needs the local face service; FaceCheckTest turns it on with a fake service.
        config(['trike.face.enabled' => false]);
    }

    protected function city(string $slug = 'testcity', float $lat = 9.9886, float $lng = 122.8148): City
    {
        return City::firstOrCreate(['slug' => $slug], [
            'name' => ucfirst($slug), 'code' => strtoupper(substr($slug, 0, 3)).random_int(10, 99),
            'office_name' => 'Test Office', 'office_short_name' => 'TO',
            'map_center_lat' => $lat, 'map_center_lng' => $lng, 'map_zoom' => 14,
        ]);
    }

    protected function passenger(?City $city = null): User
    {
        static $n = 0;
        $n++;
        return User::create(['phone' => sprintf('0918%07d', $n + random_int(0, 999) * 1000), 'name' => "Passenger {$n}",
            'role' => 'passenger', 'city_id' => ($city ?? $this->city())->id]);
    }

    protected function driver(?City $city = null, array $overrides = [], float $dLat = 0.002, float $dLng = 0.0): Driver
    {
        $city ??= $this->city();
        $user = User::create(['phone' => '0917'.random_int(1000000, 9999999), 'name' => 'Driver '.Str::random(4),
            'role' => 'driver', 'city_id' => $city->id]);
        $driver = Driver::create(array_merge([
            'user_id' => $user->id, 'city_id' => $city->id, 'driver_code' => $city->code.'-'.random_int(100000, 999999),
            'verify_token' => Str::random(40), 'status' => 'active', 'license_no' => 'L1', 'license_expiry' => today()->addYear(),
            'franchise_no' => 'F1', 'franchise_expiry' => today()->addYear(), 'accredited_at' => today(),
            'is_online' => true, 'lat' => $city->map_center_lat + $dLat, 'lng' => $city->map_center_lng + $dLng, 'location_at' => now(),
        ], $overrides));
        Vehicle::create(['driver_id' => $driver->id, 'city_id' => $city->id, 'plate_no' => 'T'.random_int(10000, 99999)]);
        return $driver->fresh(['user', 'vehicle', 'city']);
    }

    protected function staff(string $role, ?City $city = null): User
    {
        return User::create(['email' => Str::random(8).'@test.local', 'name' => ucfirst($role), 'role' => $role,
            'password' => bcrypt('Secret!Pass123'), 'city_id' => $role === 'super_admin' ? null : ($city ?? $this->city())->id]);
    }

    /** A trip request from just south of the city centre to ~1.5 km north-east. */
    protected function tripPayload(array $extra = []): array
    {
        $c = $this->city();
        return array_merge(['pickup_lat' => $c->map_center_lat, 'pickup_lng' => $c->map_center_lng,
            'dest_lat' => $c->map_center_lat + 0.01, 'dest_lng' => $c->map_center_lng + 0.01,
            'pickup_address' => 'Plaza', 'dest_address' => 'Market'], $extra);
    }

    protected function book(User $passenger, ?string $key = null, array $extra = [])
    {
        return $this->actingAs($passenger)->withHeader('Idempotency-Key', $key ?? Str::uuid()->toString())
            ->postJson('/api/v1/passenger/bookings', $this->tripPayload($extra));
    }
}
