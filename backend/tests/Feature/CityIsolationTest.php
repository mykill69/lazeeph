<?php

namespace Tests\Feature;

use App\Models\SosIncident;
use Tests\TestCase;

class CityIsolationTest extends TestCase
{
    public function test_staff_cannot_see_other_cities_records(): void
    {
        $a = $this->city();
        $b = $this->city('othercity', 10.5, 123.0);
        $driverA = $this->driver($a);
        $adminB = $this->staff('city_admin', $b);

        $this->actingAs($adminB)->getJson("/api/v1/admin/drivers/{$driverA->id}")->assertNotFound();
        $this->assertSame(0, $this->actingAs($adminB)->getJson('/api/v1/admin/drivers')->json('total'));
        $this->actingAs($adminB)->postJson("/api/v1/admin/drivers/{$driverA->id}/status", ['status' => 'suspended', 'reason' => 'x'])->assertNotFound();
        $this->assertSame('active', $driverA->fresh()->status);

        $super = $this->staff('super_admin');
        $this->actingAs($super)->getJson("/api/v1/admin/drivers/{$driverA->id}")->assertOk();
    }

    public function test_responder_from_another_city_cannot_open_incident(): void
    {
        $d = $this->driver();
        $p = $this->passenger();
        $id = $this->book($p)->json('booking.id');
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/accept");
        $this->actingAs($p)->postJson('/api/v1/passenger/sos', ['client_ref' => \Illuminate\Support\Str::uuid(), 'booking_id' => $id])->assertCreated();

        $other = $this->staff('responder', $this->city('othercity', 10.5, 123.0));
        $this->actingAs($other)->getJson('/api/v1/admin/sos/'.SosIncident::first()->id)->assertNotFound();
        $this->assertSame(0, $this->actingAs($other)->getJson('/api/v1/admin/sos')->json('total'));
    }

    public function test_city_admin_cannot_create_super_admin(): void
    {
        $this->actingAs($this->staff('city_admin'))->postJson('/api/v1/admin/users', [
            'name' => 'X', 'email' => 'x@test.local', 'role' => 'super_admin', 'password' => 'Very!Strong123pass',
        ])->assertStatus(422);
    }
}
