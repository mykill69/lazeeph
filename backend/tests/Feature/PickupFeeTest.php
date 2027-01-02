<?php

namespace Tests\Feature;

use App\Models\Booking;
use Tests\TestCase;

/** A driver far from the pickup asks for an extra fee; the passenger agrees (ride accepted) or declines (closed, no strike). */
class PickupFeeTest extends TestCase
{
    private function far() { return $this->driver(null, [], 0.02); } // about 2.2 km from the pickup

    private function ask($d, int $id, $amount = 20)
    {
        return $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/pickup-fee", ['amount' => $amount]);
    }

    public function test_passenger_agrees_and_pays_the_fee_on_top_of_the_fare(): void
    {
        $d = $this->far();
        $p = $this->passenger();
        $id = $this->book($p)->json('booking.id');
        $fare = Booking::find($id)->fare_estimate;

        $this->ask($d, $id)->assertOk()->assertJsonPath('booking.pickup_fee.asked', 20)->assertJsonPath('booking.status', 'pending');
        // The driver can't accept around the fee, and can't ask twice.
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/accept")->assertStatus(409)->assertJsonPath('code', 'pickup_fee_pending');
        $this->ask($d, $id, 30)->assertStatus(409)->assertJsonPath('code', 'pickup_fee_asked');

        // A price sent by the app is ignored: only the stored amount can be agreed to.
        $this->actingAs($p)->postJson("/api/v1/passenger/bookings/{$id}/pickup-fee", ['agree' => true, 'amount' => 1])
            ->assertOk()->assertJsonPath('booking.status', 'accepted')
            ->assertJsonPath('booking.pickup_fee.agreed', 20)->assertJsonPath('booking.fare_to_pay', (int) ($fare + 20));
        $this->assertNull(Booking::find($id)->passenger_strike);
    }

    public function test_passenger_declines_and_the_ride_closes_without_a_strike_and_that_driver_is_not_offered_again(): void
    {
        $d = $this->far();
        $p = $this->passenger();
        $id = $this->book($p)->json('booking.id');
        $this->ask($d, $id)->assertOk();

        $this->actingAs($p)->postJson("/api/v1/passenger/bookings/{$id}/pickup-fee", ['agree' => false])
            ->assertOk()->assertJsonPath('booking.status', 'rejected')->assertJsonPath('booking.cancelled_by', 'passenger');
        $b = Booking::find($id);
        $this->assertNull($b->passenger_strike);
        $this->assertNull($b->active_driver_id);

        // Booking again does not go back to the same driver, unless the passenger picks them by name.
        $this->book($p)->assertStatus(422)->assertJsonPath('code', 'no_driver_available');
        $this->book($p, null, ['driver_code' => $d->driver_code])->assertCreated();
    }

    public function test_fee_rules_are_checked_on_the_server(): void
    {
        $p = $this->passenger();
        $near = $this->driver();
        $id = $this->book($p)->json('booking.id');
        $this->ask($near, $id)->assertStatus(409)->assertJsonPath('code', 'pickup_fee_too_close');
        $this->actingAs($p)->postJson("/api/v1/passenger/bookings/{$id}/cancel", ['reason' => 'Changed my plans'])->assertOk();

        $d = $this->far();
        $id = $this->book($this->passenger(), null, ['driver_code' => $d->driver_code])->json('booking.id');
        foreach ([0, 3, 55, 500] as $bad) $this->ask($d, $id, $bad)->assertStatus(422);
        // The passenger can't "agree" when nothing was asked, and another passenger can't answer.
        $owner = Booking::find($id)->passenger;
        $this->actingAs($owner)->postJson("/api/v1/passenger/bookings/{$id}/pickup-fee", ['agree' => true])->assertStatus(409);
        $this->ask($d, $id)->assertOk();
        $this->actingAs($this->passenger())->postJson("/api/v1/passenger/bookings/{$id}/pickup-fee", ['agree' => true])->assertNotFound();
        // Another driver can't ask on someone else's request.
        $this->ask($this->driver(null, [], 0.03), $id)->assertNotFound();
    }

    public function test_an_unanswered_fee_expires_the_request(): void
    {
        $d = $this->far();
        $id = $this->book($this->passenger())->json('booking.id');
        $this->ask($d, $id)->assertOk();
        $this->travel(61)->seconds();
        $this->actingAs(Booking::find($id)->passenger)->postJson("/api/v1/passenger/bookings/{$id}/pickup-fee", ['agree' => true])
            ->assertStatus(409)->assertJsonPath('code', 'booking_expired');
        $this->assertSame('expired', Booking::find($id)->status);
    }
}
