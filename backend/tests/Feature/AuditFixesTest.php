<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\FoodOrder;
use App\Models\LedgerEntry;
use App\Models\OtpCode;
use App\Models\Promo;
use App\Models\Rider;
use App\Models\RiderGroup;
use App\Models\User;
use App\Services\BookingService;
use App\Services\FoodService;
use App\Services\OtpService;
use Illuminate\Support\Str;
use Tests\TestCase;

/** The flaws found in the December 2026 audit stay fixed. */
class AuditFixesTest extends TestCase
{
    private function rider(?RiderGroup $g = null): Rider
    {
        $c = $this->city();
        $u = User::create(['phone' => '0921'.random_int(1000000, 9999999), 'name' => 'Rider '.Str::random(4), 'role' => 'rider', 'city_id' => $c->id]);
        $r = Rider::create(['city_id' => $c->id, 'user_id' => $u->id, 'rider_group_id' => $g?->id, 'status' => 'active', 'rider_code' => 'T-R'.random_int(10000, 99999),
            'vehicle_type' => 'motorcycle', 'plate_no' => 'ABC 123', 'id_type' => 'Postal ID', 'id_number' => 'X-1'])->load('user');
        $this->actingAs($u)->postJson('/api/v1/rider/availability', ['online' => true, 'lat' => $c->map_center_lat, 'lng' => $c->map_center_lng])->assertOk();
        return $r;
    }

    private function pabakal(User $p, array $extra = []): int
    {
        $c = $this->city();
        return $this->actingAs($p)->withHeader('Idempotency-Key', Str::uuid()->toString())->postJson('/api/v1/passenger/food/pabakal', array_merge([
            'store_name' => 'Stall', 'store_lat' => $c->map_center_lat + 0.002, 'store_lng' => $c->map_center_lng, 'request_text' => '1 kilo rice', 'budget' => 250,
            'lat' => $c->map_center_lat + 0.01, 'lng' => $c->map_center_lng + 0.005, 'address' => 'Purok 3',
        ], $extra))->assertCreated()->json('order.id');
    }

    public function test_sign_in_codes_are_never_shown_outside_a_developer_computer(): void
    {
        $this->assertFalse(OtpService::devMode()); // tests run as APP_ENV=testing
        $this->postJson('/api/v1/auth/otp/request', ['phone' => '09171234567', 'role' => 'passenger'])->assertOk()->assertJsonMissingPath('dev_code');
    }

    public function test_a_code_dies_after_five_wrong_tries_even_with_the_right_one_next(): void
    {
        $code = app(OtpService::class)->issue('09171234567');
        for ($i = 0; $i < 5; $i++) $this->assertFalse(app(OtpService::class)->verify('09171234567', $code === '000000' ? '111111' : '000000'));
        $this->assertFalse(app(OtpService::class)->verify('09171234567', $code));
        $this->assertSame(5, OtpCode::latest('id')->first()->attempts);
        // A right code works once only.
        $code = app(OtpService::class)->issue('09171234568');
        $this->assertTrue(app(OtpService::class)->verify('09171234568', $code));
        $this->assertFalse(app(OtpService::class)->verify('09171234568', $code));
    }

    public function test_staff_can_close_an_order_stuck_after_pickup(): void
    {
        $p = $this->passenger();
        $r = $this->rider(RiderGroup::create(['city_id' => $this->city()->id, 'name' => 'G']));
        $admin = $this->staff('commerce_admin');
        foreach (['deliver', 'cancel'] as $what) {
            $id = $this->pabakal($p);
            $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$id}/claim")->assertOk();
            $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$id}/purchase", ['items_total' => 200])->assertOk()->assertJsonPath('order.status', 'picked_up');
            // The rider's phone dies. The customer can't cancel; staff can.
            $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/cancel")->assertStatus(409);
            $this->actingAs($admin)->postJson("/api/v1/admin/food-orders/{$id}/{$what}", ['reason' => 'Customer confirmed by phone'])
                ->assertOk()->assertJsonPath('order.status', $what === 'deliver' ? 'delivered' : 'cancelled');
        }
        $this->assertSame(1, LedgerEntry::count(), 'the delivered one still records the fee');
        $this->assertNull(FoodOrder::anyKind()->where('active_rider_id', $r->id)->first(), 'the rider is free again');
    }

    public function test_pabakal_cancel_window_and_receipt_above_budget(): void
    {
        $p = $this->passenger();
        $r = $this->rider();
        $id = $this->pabakal($p);
        $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$id}/claim")->assertOk();
        $this->travel(3)->minutes();
        $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/cancel")->assertStatus(409);
        // ₱300 on a ₱250 budget needs a receipt photo.
        $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$id}/purchase", ['items_total' => 300])->assertStatus(422)->assertJsonPath('code', 'receipt_required');
        $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$id}/purchase", ['items_total' => 240])->assertOk();
    }

    public function test_a_courier_can_hand_back_only_a_few_jobs_a_day(): void
    {
        $p = $this->passenger();
        $r = $this->rider();
        for ($i = 0; $i < 4; $i++) {
            $id = $this->pabakal($p);
            $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$id}/claim")->assertOk();
            $res = $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$id}/release");
            if ($i < 3) { $res->assertOk(); $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/cancel")->assertOk(); }
            else $res->assertStatus(429)->assertJsonPath('code', 'release_limit');
        }
    }

    public function test_a_group_promo_does_not_wipe_out_the_klik_fee(): void
    {
        $c = $this->city();
        $g = RiderGroup::create(['city_id' => $c->id, 'name' => 'G']);
        $r = $this->rider($g);
        $promo = Promo::create(['city_id' => $c->id, 'kind' => 'code', 'code' => 'FREE40', 'title' => 'Free delivery', 'discount_type' => 'fixed', 'value' => 40, 'min_order' => 0, 'per_user' => 1]);
        $o = FoodOrder::classFor('pabakal')::create(['reference' => 'T-'.Str::random(8), 'type' => 'pabakal', 'city_id' => $c->id, 'customer_id' => $this->passenger()->id,
            'rider_id' => $r->id, 'active_rider_id' => $r->id, 'status' => 'picked_up', 'store_name' => 'Stall', 'store_lat' => $c->map_center_lat, 'store_lng' => $c->map_center_lng,
            'subtotal' => 0, 'delivery_fee' => 40, 'discount' => 40, 'promo_id' => $promo->id, 'total' => 0, 'items_count' => 1,
            'deliver_lat' => $c->map_center_lat, 'deliver_lng' => $c->map_center_lng, 'idempotency_key' => Str::random(20)]);
        app(FoodService::class)->transition($o, 'delivered', $r->user, 'rider');
        $this->assertEquals(2.5, LedgerEntry::where('food_order_id', $o->id)->sole()->amount);
    }

    public function test_a_pabakal_promo_is_dropped_when_the_items_come_under_its_minimum(): void
    {
        $c = $this->city();
        $r = $this->rider();
        $p = $this->passenger();
        $promo = Promo::create(['city_id' => $c->id, 'kind' => 'code', 'code' => 'MIN200', 'title' => 'Less 20', 'discount_type' => 'fixed', 'value' => 20, 'min_order' => 200, 'per_user' => 1, 'uses_count' => 1]);
        $o = FoodOrder::classFor('pabakal')::create(['reference' => 'T-'.Str::random(8), 'type' => 'pabakal', 'city_id' => $c->id, 'customer_id' => $p->id,
            'rider_id' => $r->id, 'active_rider_id' => $r->id, 'status' => 'accepted', 'store_name' => 'Stall', 'store_lat' => $c->map_center_lat, 'store_lng' => $c->map_center_lng,
            'budget' => 250, 'subtotal' => 250, 'delivery_fee' => 40, 'discount' => 20, 'promo_id' => $promo->id, 'total' => 270, 'items_count' => 1,
            'deliver_lat' => $c->map_center_lat, 'deliver_lng' => $c->map_center_lng, 'idempotency_key' => Str::random(20)]);
        \App\Models\PromoRedemption::create(['promo_id' => $promo->id, 'user_id' => $p->id, 'food_order_id' => $o->id, 'amount' => 20]);
        $o = app(FoodService::class)->purchase($o, $r, 150, null);
        $this->assertEquals(0, $o->discount);
        $this->assertEquals(190, $o->total, '150 items + 40 fee, no discount');
        $this->assertSame('reverted', \App\Models\PromoRedemption::where('food_order_id', $o->id)->value('status'));
        $this->assertEquals(0, $promo->fresh()->uses_count, 'the customer can use the promo again');
    }

    public function test_padala_code_tries_are_counted_before_checking(): void
    {
        $c = $this->city();
        $r = $this->rider();
        $o = FoodOrder::classFor('padala')::create(['reference' => 'T-'.Str::random(8), 'type' => 'padala', 'city_id' => $c->id, 'customer_id' => $this->passenger()->id,
            'rider_id' => $r->id, 'active_rider_id' => $r->id, 'status' => 'picked_up', 'store_name' => 'Sender', 'store_lat' => $c->map_center_lat, 'store_lng' => $c->map_center_lng,
            'subtotal' => 0, 'delivery_fee' => 40, 'total' => 40, 'items_count' => 1, 'deliver_lat' => $c->map_center_lat, 'deliver_lng' => $c->map_center_lng,
            'idempotency_key' => Str::random(20), 'handover_code' => '4321', 'handover_tries' => 4]);
        $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$o->id}/deliver", ['code' => '0000'])->assertStatus(422)->assertJsonPath('tries_left', 0);
        $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$o->id}/deliver", ['code' => '4321'])->assertStatus(423);
    }

    public function test_a_late_accept_from_the_previous_driver_is_refused(): void
    {
        $p = $this->passenger();
        $a = $this->driver();
        $id = $this->book($p)->assertCreated()->json('booking.id');
        $stale = Booking::find($id);                     // driver A's request read the booking here...
        $this->assertSame($a->id, $stale->driver_id);
        $b = $this->driver(null, [], 0.003);
        Booking::whereKey($id)->update(['driver_id' => $b->id, 'active_driver_id' => $b->id]); // ...then the offer moved to B
        try {
            app(BookingService::class)->transition($stale, 'accepted', $a->user, 'driver');
            $this->fail('A could accept a ride offered to B');
        } catch (\App\Exceptions\DomainException $e) {
            $this->assertStringContainsString('no longer assigned to you', $e->getMessage());
        }
        $this->assertSame('pending', Booking::find($id)->status);
    }

    public function test_arrived_needs_the_driver_at_the_pickup_point(): void
    {
        $p = $this->passenger();
        $d = $this->driver();
        $id = $this->book($p)->json('booking.id');
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/accept")->assertOk();
        $d->update(['lat' => $d->lat + 0.05, 'location_at' => now()]);   // ~5 km away
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/arrived")->assertStatus(409)->assertJsonPath('code', 'not_at_pickup');
        $d->update(['lat' => $d->lat - 0.05]);
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/arrived")->assertOk();
    }

    public function test_a_trip_stuck_in_progress_is_closed_and_the_passenger_can_book_again(): void
    {
        $p = $this->passenger();
        $d = $this->driver();
        $id = $this->book($p)->json('booking.id');
        foreach (['accept', 'arrived', 'start'] as $a) $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/{$a}")->assertOk();
        $this->book($p)->assertStatus(409);
        $this->travel(3)->hours();   // the driver's phone died
        $this->assertSame(1, app(BookingService::class)->closeAbandonedTrips());
        $b = Booking::find($id);
        $this->assertSame('completed', $b->status);
        $this->assertNull($b->passenger_lat, 'the live location is not kept');
        $this->driver(null, ['location_at' => now()]);
        $this->book($p)->assertCreated();
    }

    public function test_an_admin_cannot_reset_a_same_level_admin(): void
    {
        $a = $this->staff('city_admin');
        $b = $this->staff('city_admin');
        $this->actingAs($a)->patchJson("/api/v1/admin/users/{$b->id}", ['password' => 'NewSecret!Pass456'])->assertStatus(403)->assertJsonPath('code', 'peer_change');
        $this->actingAs($this->staff('super_admin'))->patchJson("/api/v1/admin/users/{$b->id}", ['password' => 'NewSecret!Pass456'])->assertOk();
    }
}
