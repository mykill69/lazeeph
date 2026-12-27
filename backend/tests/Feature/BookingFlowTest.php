<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\Trip;
use App\Services\ArchiveService;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class BookingFlowTest extends TestCase
{
    public function test_passenger_books_nearest_driver_and_retry_is_idempotent(): void
    {
        $driver = $this->driver();
        $p = $this->passenger();

        $first = $this->book($p, 'key-123456789')->assertCreated();
        $this->assertSame('pending', $first->json('booking.status'));
        $this->assertSame($driver->driver_code, $first->json('booking.driver.driver_code'));

        $retry = $this->book($p, 'key-123456789')->assertOk();
        $this->assertSame($first->json('booking.id'), $retry->json('booking.id'));
        $this->assertSame(1, Booking::count());
    }

    public function test_booking_requires_idempotency_key(): void
    {
        $this->driver();
        $this->actingAs($this->passenger())->postJson('/api/v1/passenger/bookings', $this->tripPayload())
            ->assertStatus(400)->assertJsonPath('code', 'idempotency_key_required');
    }

    public function test_passenger_cannot_hold_two_active_bookings(): void
    {
        $this->driver();
        $this->driver(null, [], 0.003);
        $p = $this->passenger();
        $this->book($p)->assertCreated();
        $this->book($p)->assertStatus(409)->assertJsonPath('code', 'passenger_has_active_booking');
        $this->assertSame(1, Booking::active()->count());
    }

    public function test_driver_with_a_pending_request_is_not_offered_to_another_passenger(): void
    {
        $this->driver();
        $this->book($this->passenger())->assertCreated();
        $this->book($this->passenger())->assertStatus(422)->assertJsonPath('code', 'no_driver_available');
    }

    public function test_selected_driver_who_is_busy_is_rejected_with_clear_error(): void
    {
        $d = $this->driver();
        $this->book($this->passenger(), null, ['driver_code' => $d->driver_code])->assertCreated();
        $this->book($this->passenger(), null, ['driver_code' => $d->driver_code])->assertStatus(422);
    }

    public function test_database_guard_blocks_second_active_booking_even_if_logic_is_bypassed(): void
    {
        $d = $this->driver();
        $this->book($this->passenger())->assertCreated();
        $other = $this->passenger();
        $this->expectException(QueryException::class);
        DB::table((new \App\Models\Booking)->getTable())->insert([
            'city_id' => $d->city_id, 'reference' => 'RAW-1', 'passenger_id' => $other->id, 'driver_id' => $d->id,
            'status' => 'pending', 'pickup_lat' => 1, 'pickup_lng' => 1, 'dest_lat' => 1, 'dest_lng' => 1,
            'idempotency_key' => 'raw-key-1', 'active_passenger_id' => $other->id, 'active_driver_id' => $d->id,
        ]);
    }

    public function test_full_trip_lifecycle_archives_exactly_once_and_releases_locks(): void
    {
        $d = $this->driver();
        $p = $this->passenger();
        $id = $this->book($p)->json('booking.id');

        foreach (['accept' => 'accepted', 'arriving' => 'driver_arriving', 'arrived' => 'arrived', 'start' => 'in_progress', 'complete' => 'completed'] as $action => $status) {
            $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/{$action}")
                ->assertOk()->assertJsonPath('booking.status', $status);
        }

        $this->assertSame(1, Trip::where('booking_id', $id)->count());
        $this->assertNotNull(Booking::find($id)->archived_at);
        $this->assertFalse(app(ArchiveService::class)->archive($id), 'second archive must be a no-op');
        $this->assertSame(1, Trip::where('booking_id', $id)->count());
        $this->assertEquals(1, DB::connection('transactions')->table('daily_summaries')->sum('completed'));
        $this->assertSame(1, $d->fresh()->trips_count);
        $this->assertSame(5, DB::connection('audit')->table('booking_status_logs')->where('booking_id', $id)->where('actor_role', 'driver')->count());

        // Both parties are free again.
        $this->book($p)->assertCreated();
    }

    public function test_invalid_transitions_are_rejected(): void
    {
        $d = $this->driver();
        $id = $this->book($this->passenger())->json('booking.id');
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/complete")
            ->assertStatus(409)->assertJsonPath('code', 'invalid_transition');
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/start")->assertStatus(409);
    }

    public function test_passenger_cannot_use_driver_endpoints_and_drivers_cannot_touch_others_bookings(): void
    {
        $this->driver();
        $p = $this->passenger();
        $id = $this->book($p)->json('booking.id');
        $this->actingAs($p)->postJson("/api/v1/driver/bookings/{$id}/accept")->assertForbidden();
        $stranger = $this->driver(null, [], 0.01);
        $this->actingAs($stranger->user)->postJson("/api/v1/driver/bookings/{$id}/accept")->assertNotFound();
    }

    public function test_unanswered_request_expires_and_cannot_be_accepted(): void
    {
        $d = $this->driver();
        $id = $this->book($this->passenger())->json('booking.id');
        Booking::whereKey($id)->update(['expires_at' => now()->subSecond()]);

        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/accept")
            ->assertStatus(409)->assertJsonPath('code', 'booking_expired');
        $b = Booking::find($id);
        $this->assertSame('expired', $b->status);
        $this->assertNull($b->active_driver_id);
        $this->assertSame(1, Trip::where('booking_id', $id)->where('final_status', 'expired')->count());
    }

    public function test_passenger_can_cancel_and_cancellation_reason_is_recorded(): void
    {
        $this->driver();
        $p = $this->passenger();
        $id = $this->book($p)->json('booking.id');
        $this->actingAs($p)->postJson("/api/v1/passenger/bookings/{$id}/cancel", ['reason' => 'Changed plans'])
            ->assertOk()->assertJsonPath('booking.status', 'cancelled');
        $this->assertSame('Changed plans', Booking::find($id)->cancel_reason);
        $this->assertSame('passenger', Booking::find($id)->cancelled_by);
    }

    public function test_driver_cannot_go_offline_during_active_trip(): void
    {
        $d = $this->driver();
        $id = $this->book($this->passenger())->json('booking.id');
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/accept")->assertOk();
        $this->actingAs($d->user)->postJson('/api/v1/driver/availability', ['online' => false])->assertStatus(409);
    }

    public function test_bookings_outside_service_area_are_refused(): void
    {
        $this->driver();
        $this->book($this->passenger(), null, ['dest_lat' => 14.5995, 'dest_lng' => 120.9842])
            ->assertStatus(422)->assertJsonPath('code', 'outside_service_area');
    }
}
