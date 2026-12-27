<?php

namespace Tests\Feature;

use Tests\TestCase;

class TripInteractionTest extends TestCase
{
    private function acceptedTrip(): array
    {
        $d = $this->driver();
        $p = $this->passenger();
        $id = $this->book($p)->json('booking.id');
        return [$d, $p, $id];
    }

    public function test_only_participants_can_read_or_send_messages(): void
    {
        [$d, $p, $id] = $this->acceptedTrip();
        $this->actingAs($p)->postJson("/api/v1/bookings/{$id}/messages", ['body' => 'hi'])->assertStatus(409); // pending: chat closed
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/accept")->assertOk();

        $this->actingAs($p)->postJson("/api/v1/bookings/{$id}/messages", ['body' => 'I am at the gate'])->assertCreated();
        $this->actingAs($d->user)->getJson("/api/v1/bookings/{$id}/messages")->assertOk()->assertJsonPath('messages.0.body', 'I am at the gate');

        $stranger = $this->passenger();
        $this->actingAs($stranger)->getJson("/api/v1/bookings/{$id}/messages")->assertNotFound();
        $this->actingAs($stranger)->postJson("/api/v1/bookings/{$id}/messages", ['body' => 'x'])->assertNotFound();
        $this->actingAs($this->staff('city_admin'))->getJson("/api/v1/bookings/{$id}/messages")->assertForbidden();
    }

    public function test_ratings_only_for_completed_trips_once_per_participant(): void
    {
        [$d, $p, $id] = $this->acceptedTrip();
        $this->actingAs($p)->postJson("/api/v1/bookings/{$id}/rating", ['stars' => 5])->assertStatus(409);
        foreach (['accept', 'arrived', 'start', 'complete'] as $a) {
            $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/{$a}")->assertOk();
        }
        $this->actingAs($p)->postJson("/api/v1/bookings/{$id}/rating", ['stars' => 4, 'comment' => 'Good'])->assertCreated();
        $this->actingAs($p)->postJson("/api/v1/bookings/{$id}/rating", ['stars' => 1])->assertStatus(409)->assertJsonPath('code', 'already_rated');
        $this->actingAs($d->user)->postJson("/api/v1/bookings/{$id}/rating", ['stars' => 5])->assertCreated();
        $this->actingAs($this->passenger())->postJson("/api/v1/bookings/{$id}/rating", ['stars' => 1])->assertNotFound();

        $this->assertEquals(4.0, $d->fresh()->rating_avg);
        $this->assertSame(1, $d->fresh()->rating_count);
    }

    public function test_cancelled_trips_cannot_be_rated(): void
    {
        [$d, $p, $id] = $this->acceptedTrip();
        $this->actingAs($p)->postJson("/api/v1/passenger/bookings/{$id}/cancel", ['reason' => 'x'])->assertOk();
        $this->actingAs($p)->postJson("/api/v1/bookings/{$id}/rating", ['stars' => 1])->assertStatus(409);
    }

    public function test_phone_numbers_shared_only_while_trip_is_active(): void
    {
        [$d, $p, $id] = $this->acceptedTrip();
        $this->actingAs($p)->getJson("/api/v1/passenger/bookings/{$id}")->assertJsonPath('booking.driver.phone', null);
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/accept")->assertOk()
            ->assertJsonPath('booking.passenger.phone', $p->phone);
        $this->actingAs($p)->getJson("/api/v1/passenger/bookings/{$id}")->assertJsonPath('booking.driver.phone', $d->user->phone);
    }
}
