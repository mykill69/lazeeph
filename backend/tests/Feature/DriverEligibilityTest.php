<?php

namespace Tests\Feature;

use App\Models\DriverApplication;
use App\Models\Driver;
use Tests\TestCase;

class DriverEligibilityTest extends TestCase
{
    private function nearbyCodes($passenger): array
    {
        $c = $this->city();
        return collect($this->actingAs($passenger)->getJson("/api/v1/passenger/drivers/nearby?lat={$c->map_center_lat}&lng={$c->map_center_lng}")
            ->assertOk()->json('drivers'))->pluck('driver_code')->all();
    }

    public function test_only_approved_active_drivers_with_fresh_location_appear(): void
    {
        $ok = $this->driver();
        $suspended = $this->driver(null, ['status' => 'suspended'], 0.001);
        $expiredLicense = $this->driver(null, ['license_expiry' => today()->subDay()], 0.001, 0.001);
        $expiredFranchise = $this->driver(null, ['franchise_expiry' => today()->subDay()], 0.0015);
        $stale = $this->driver(null, ['location_at' => now()->subMinutes(5)], 0.0012);
        $offline = $this->driver(null, ['is_online' => false], 0.0013);

        $codes = $this->nearbyCodes($this->passenger());
        $this->assertSame([$ok->driver_code], $codes);
    }

    public function test_nearby_coordinates_are_approximate(): void
    {
        $this->driver(null, [], 0.0012345, 0.0006789);
        $c = $this->city();
        $d = $this->actingAs($this->passenger())->getJson("/api/v1/passenger/drivers/nearby?lat={$c->map_center_lat}&lng={$c->map_center_lng}")->json('drivers.0');
        $this->assertEquals(round($c->map_center_lat + 0.0012345, 4), $d['lat']);
        $this->assertArrayNotHasKey('phone', $d);
    }

    public function test_ineligible_driver_cannot_go_online(): void
    {
        $d = $this->driver(null, ['is_online' => false, 'license_expiry' => today()->subDay()]);
        $c = $this->city();
        $this->actingAs($d->user)->postJson('/api/v1/driver/availability', ['online' => true, 'lat' => $c->map_center_lat, 'lng' => $c->map_center_lng])
            ->assertForbidden()->assertJsonPath('code', 'driver_ineligible');
        $this->assertFalse($d->fresh()->is_online);
    }

    public function test_location_updates_are_throttled_and_validated(): void
    {
        $d = $this->driver(null, ['location_at' => now()->subSeconds(10)]);
        $c = $this->city();
        $this->actingAs($d->user)->postJson('/api/v1/driver/location', ['lat' => $c->map_center_lat, 'lng' => $c->map_center_lng])
            ->assertOk()->assertJsonPath('accepted', true);
        // Immediately again: throttled
        $this->actingAs($d->user)->postJson('/api/v1/driver/location', ['lat' => $c->map_center_lat, 'lng' => $c->map_center_lng])
            ->assertStatus(202)->assertJsonPath('reason', 'throttled');
        // Far outside the service area
        Driver::whereKey($d->id)->update(['location_at' => now()->subSeconds(10)]);
        $this->actingAs($d->user)->postJson('/api/v1/driver/location', ['lat' => 14.5995, 'lng' => 120.9842])->assertStatus(422);
    }

    public function test_application_approval_creates_verifiable_driver_and_suspension_takes_effect(): void
    {
        $city = $this->city();
        $app = DriverApplication::create([
            'city_id' => $city->id, 'reference' => 'APP-T-1', 'full_name' => 'New Driver', 'phone' => '09171112222',
            'address' => 'X', 'license_no' => 'LIC9', 'license_expiry' => today()->addYear(), 'plate_no' => 'NEW123',
            'franchise_no' => 'FR9', 'franchise_expiry' => today()->addYear(),
        ]);
        $admin = $this->staff('ctramo_admin', $city);

        $code = $this->actingAs($admin)->postJson("/api/v1/admin/applications/{$app->id}/approve")->assertOk()->json('driver_code');
        $driver = Driver::where('driver_code', $code)->firstOrFail();
        $this->assertSame(strtoupper($city->code).'-'.str_pad((string) $driver->id, 6, '0', STR_PAD_LEFT), $code);

        // Public QR check reads live status; never leaks the license number.
        $res = $this->getJson('/api/v1/verify/'.$driver->verify_token)->assertOk()->assertJsonPath('valid', true);
        $this->assertStringNotContainsString('LIC9', $res->getContent());

        $this->actingAs($admin)->postJson("/api/v1/admin/drivers/{$driver->id}/status", ['status' => 'suspended', 'reason' => 'Complaint'])->assertOk();
        $this->getJson('/api/v1/verify/'.$driver->verify_token)->assertOk()->assertJsonPath('valid', false);
        $this->getJson('/api/v1/verify/not-a-real-token')->assertNotFound()->assertJsonPath('valid', false);
    }

    public function test_responder_cannot_review_applications(): void
    {
        $city = $this->city();
        $app = DriverApplication::create(['city_id' => $city->id, 'reference' => 'APP-T-2', 'full_name' => 'X', 'phone' => '09171113333',
            'address' => 'X', 'license_no' => 'L', 'license_expiry' => today()->addYear(), 'plate_no' => 'P2', 'franchise_no' => 'F']);
        $this->actingAs($this->staff('responder', $city))->postJson("/api/v1/admin/applications/{$app->id}/approve")->assertForbidden();
    }
}
