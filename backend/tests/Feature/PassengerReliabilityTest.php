<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\User;
use Tests\TestCase;

class PassengerReliabilityTest extends TestCase
{
    /** Book, let the driver accept, and age the booking past the free-cancel window. */
    private function accepted(User $p, $driver, int $ageSeconds = 300): Booking
    {
        $id = $this->book($p)->assertCreated()->json('booking.id');
        $this->actingAs($driver->user)->postJson("/api/v1/driver/bookings/{$id}/accept")->assertOk();
        Booking::whereKey($id)->update(['created_at' => now()->subSeconds($ageSeconds), 'accepted_at' => now()->subSeconds($ageSeconds - 10)]);
        return Booking::find($id);
    }

    private function cancel(User $p, Booking $b)
    {
        return $this->actingAs($p)->postJson("/api/v1/passenger/bookings/{$b->id}/cancel", ['reason' => 'Changed my mind']);
    }

    private function oldPassenger(): User
    {
        $p = $this->passenger();
        $p->forceFill(['created_at' => now()->subMonth()])->save();
        return $p;
    }

    public function test_cancelling_a_pending_request_or_within_two_minutes_is_free(): void
    {
        $d = $this->driver();
        $p = $this->oldPassenger();
        $id = $this->book($p)->json('booking.id');
        $this->cancel($p, Booking::find($id))->assertOk()->assertJsonPath('booking.strike', null);

        $b = $this->accepted($p, $d, 30);
        $this->actingAs($p)->getJson("/api/v1/passenger/bookings/{$b->id}")->assertJsonPath('booking.cancel_strike', false);
        $this->cancel($p, $b)->assertOk()->assertJsonPath('booking.strike', null);
    }

    public function test_late_cancel_is_a_strike_and_the_app_is_warned_first(): void
    {
        $d = $this->driver();
        $p = $this->oldPassenger();
        $b = $this->accepted($p, $d);
        $this->actingAs($p)->getJson("/api/v1/passenger/bookings/{$b->id}")->assertJsonPath('booking.cancel_strike', true);
        $this->cancel($p, $b)->assertOk()->assertJsonPath('booking.strike', 'late_cancel');
    }

    public function test_cancel_is_free_when_the_driver_is_very_late(): void
    {
        $d = $this->driver();
        $p = $this->oldPassenger();
        $b = $this->accepted($p, $d, 20 * 60);
        $this->cancel($p, $b)->assertOk()->assertJsonPath('booking.strike', null);
    }

    public function test_three_strikes_pause_booking_and_eight_red_flag_the_account(): void
    {
        $d = $this->driver();
        $p = $this->oldPassenger();
        for ($i = 0; $i < 3; $i++) {
            $this->cancel($p, $this->accepted($p, $d))->assertOk();
        }
        $this->assertTrue($p->fresh()->booking_paused_until->isFuture());
        $this->book($p->fresh())->assertStatus(423)->assertJsonPath('code', 'booking_paused');

        // Strikes older than the weekly window still count toward the monthly red flag.
        Booking::where('passenger_id', $p->id)->update(['cancelled_at' => now()->subDays(10)]);
        for ($i = 0; $i < 4; $i++) {
            Booking::create(['city_id' => $p->city_id, 'reference' => "OLD-{$i}", 'passenger_id' => $p->id, 'driver_id' => $d->id,
                'status' => 'cancelled', 'cancelled_by' => 'passenger', 'passenger_strike' => 'late_cancel', 'cancelled_at' => now()->subDays(12),
                'pickup_lat' => 1, 'pickup_lng' => 1, 'dest_lat' => 1, 'dest_lng' => 1, 'idempotency_key' => "old-key-{$i}"]);
        }
        $p = $p->fresh(); $p->forceFill(['booking_paused_until' => null])->save();
        $this->cancel($p, $this->accepted($p, $d))->assertOk();
        $this->assertNotNull($p->fresh()->red_flag_at);
        $this->book($p->fresh())->assertStatus(423)->assertJsonPath('code', 'account_under_review');
    }

    public function test_new_accounts_are_paused_one_strike_sooner(): void
    {
        $d = $this->driver();
        $p = $this->passenger(); // created just now
        $this->cancel($p, $this->accepted($p, $d))->assertOk();
        $this->assertNull($p->fresh()->booking_paused_until);
        $this->cancel($p, $this->accepted($p, $d))->assertOk();
        $this->assertNotNull($p->fresh()->booking_paused_until);
    }

    public function test_no_show_needs_the_driver_at_the_pickup_after_waiting(): void
    {
        $d = $this->driver(); // ~220 m from the pickup
        $p = $this->oldPassenger();
        $b = $this->accepted($p, $d);
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$b->id}/arrived")->assertOk();
        $url = "/api/v1/driver/bookings/{$b->id}/no-show";

        $this->actingAs($d->user)->postJson($url)->assertStatus(409)->assertJsonPath('code', 'no_show_too_soon');
        Booking::whereKey($b->id)->update(['arrived_at' => now()->subMinutes(6)]);
        $this->actingAs($d->user)->postJson($url)->assertStatus(409)->assertJsonPath('code', 'not_at_pickup');

        $d->update(['lat' => $b->pickup_lat + 0.0005, 'lng' => $b->pickup_lng, 'location_at' => now()]);
        $this->actingAs($d->user)->postJson($url)->assertOk()->assertJsonPath('booking.status', 'cancelled');
        $this->assertSame('no_show', Booking::find($b->id)->passenger_strike);
    }

    public function test_driver_cannot_fake_a_no_show_through_the_cancel_reason(): void
    {
        $d = $this->driver();
        $p = $this->oldPassenger();
        $b = $this->accepted($p, $d);
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$b->id}/cancel", ['reason' => 'Passenger did not show up at the pickup point'])->assertOk();
        $this->assertNull(Booking::find($b->id)->passenger_strike);
    }

    public function test_fake_gps_phone_cannot_book_and_repeat_tries_put_the_account_on_hold(): void
    {
        \Illuminate\Support\Facades\Cache::flush();
        $this->driver();
        $p = $this->oldPassenger();
        $this->book($p, null, ['mocked' => true])->assertStatus(422)->assertJsonPath('code', 'fake_location');
        $this->book($p, null, ['mocked' => true])->assertStatus(422);
        $this->book($p, null, ['mocked' => true])->assertStatus(423)->assertJsonPath('code', 'account_under_review');
        $this->assertSame(0, Booking::where('passenger_id', $p->id)->count());
        $this->book($p->fresh())->assertStatus(423); // even with the fake app turned off, staff must clear the account first
    }

    public function test_turning_on_fake_gps_during_a_ride_cancels_it_so_the_driver_is_not_sent(): void
    {
        \Illuminate\Support\Facades\Cache::flush();
        $d = $this->driver();
        $p = $this->oldPassenger();
        $b = $this->accepted($p, $d);
        $this->actingAs($p)->postJson("/api/v1/passenger/bookings/{$b->id}/location", ['lat' => $b->pickup_lat, 'lng' => $b->pickup_lng, 'mocked' => true])
            ->assertStatus(422)->assertJsonPath('code', 'fake_location');
        $b = $b->fresh();
        $this->assertSame('cancelled', $b->status);
        $this->assertSame('system', $b->cancelled_by);
        $this->assertSame('fake_gps', $b->passenger_strike);
        $this->assertDatabaseHas('app_notifications', ['user_id' => $d->user_id, 'type' => 'booking.cancelled']);
    }

    public function test_staff_see_flagged_passengers_and_can_clear_them(): void
    {
        $p = $this->oldPassenger();
        $p->forceFill(['red_flag_at' => now(), 'red_flag_reason' => '8 strikes in 30 days'])->save();
        $admin = $this->staff('city_admin');

        $this->actingAs($admin)->getJson('/api/v1/admin/passenger-reviews')->assertOk()->assertJsonPath('0.id', $p->id);
        $this->actingAs($admin)->postJson("/api/v1/admin/passenger-reviews/{$p->id}", ['decision' => 'clear'])->assertOk();
        $this->assertNull($p->fresh()->red_flag_at);
        $this->actingAs($admin)->getJson('/api/v1/admin/passenger-reviews')->assertOk()->assertJsonCount(0);
    }

    public function test_passenger_cannot_see_the_review_list(): void
    {
        $this->actingAs($this->passenger())->getJson('/api/v1/admin/passenger-reviews')->assertForbidden();
    }
}
