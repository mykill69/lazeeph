<?php

namespace Tests\Feature;

use Tests\TestCase;

class PassengerLocationTest extends TestCase
{
    public function test_driver_sees_passenger_live_location_from_request_until_trip_start(): void
    {
        $d = $this->driver();
        $p = $this->passenger();
        $id = $this->book($p)->json('booking.id');
        $c = $this->city();
        $here = ['lat' => $c->map_center_lat + 0.0003, 'lng' => $c->map_center_lng + 0.0002, 'accuracy' => 12];

        // The requested driver already sees where the passenger is on the incoming request.
        $this->actingAs($p)->postJson("/api/v1/passenger/bookings/{$id}/location", $here)->assertOk()->assertJsonPath('recorded', true);
        $this->actingAs($d->user)->getJson('/api/v1/driver/current')->assertOk()->assertJsonPath('booking.passenger.location.lng', fn ($v) => abs($v - $here['lng']) < 1e-6);

        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/accept")->assertOk();
        $this->actingAs($p)->postJson("/api/v1/passenger/bookings/{$id}/location", $here)->assertOk();
        $this->actingAs($d->user)->getJson('/api/v1/driver/current')->assertOk()
            ->assertJsonPath('booking.passenger.location.lat', $here['lat'])->assertJsonPath('booking.passenger.location.accuracy_m', 12);

        // Once on board, the live position is no longer shared or stored.
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/arrived")->assertOk();
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/start")->assertOk();
        $this->actingAs($d->user)->getJson('/api/v1/driver/current')->assertOk()->assertJsonPath('booking.passenger.location', null);
        $this->actingAs($p)->postJson("/api/v1/passenger/bookings/{$id}/location", $here)->assertOk()->assertJsonPath('recorded', false);

        // Another passenger cannot post to this booking.
        $this->actingAs($this->passenger())->postJson("/api/v1/passenger/bookings/{$id}/location", $here)->assertNotFound();
    }
}
