<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\FoodOrder;
use App\Models\Merchant;
use App\Models\Promo;
use App\Models\Rider;
use App\Models\RiderGroup;
use App\Models\User;
use App\Services\BookingService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Padala, promos and referrals, pharmacy prescriptions, booked rides, extra stops and Sabay. */
class GrowthTest extends TestCase
{
    private function rider(?RiderGroup $group = null): Rider
    {
        $c = $this->city();
        $u = User::create(['phone' => '0921'.random_int(1000000, 9999999), 'name' => 'Rider '.Str::random(4), 'role' => 'rider', 'city_id' => $c->id]);
        $r = Rider::create(['city_id' => $c->id, 'user_id' => $u->id, 'rider_group_id' => $group?->id, 'status' => 'active',
            'rider_code' => 'T-R'.random_int(10000, 99999), 'vehicle_type' => 'motorcycle', 'plate_no' => 'ABC 123',
            'id_type' => 'Postal ID', 'id_number' => 'X'])->load('user');
        $this->actingAs($r->user)->postJson('/api/v1/rider/availability', ['online' => true, 'lat' => $c->map_center_lat, 'lng' => $c->map_center_lng])->assertOk();
        return $r;
    }

    private function group(string $name = 'Pasugo'): RiderGroup
    {
        return RiderGroup::create(['city_id' => $this->city()->id, 'name' => $name]);
    }

    private function store(array $over = []): Merchant
    {
        $c = $this->city();
        $owner = User::create(['phone' => '0920'.random_int(1000000, 9999999), 'name' => 'Owner', 'role' => 'merchant', 'city_id' => $c->id]);
        $m = Merchant::create(array_merge(['city_id' => $c->id, 'owner_id' => $owner->id, 'name' => 'Test Eatery', 'slug' => 'test-'.Str::random(6),
            'category' => 'Filipino', 'address' => 'Plaza', 'lat' => $c->map_center_lat + 0.003, 'lng' => $c->map_center_lng, 'prep_minutes' => 15], $over));
        $m->items()->create(['name' => 'Adobo', 'price' => 100]);
        return $m->fresh(['owner', 'items']);
    }

    private function order(User $p, Merchant $m, array $extra = [])
    {
        $c = $this->city();
        return $this->actingAs($p)->withHeader('Idempotency-Key', Str::uuid()->toString())->postJson('/api/v1/passenger/food/orders', array_merge([
            'merchant_id' => $m->id, 'lat' => $c->map_center_lat, 'lng' => $c->map_center_lng, 'address' => 'Home',
            'items' => [['id' => $m->items[0]->id, 'qty' => 2]],
        ], $extra));
    }

    private function padala(User $p, array $extra = [])
    {
        $c = $this->city();
        return $this->actingAs($p)->withHeader('Idempotency-Key', Str::uuid()->toString())->postJson('/api/v1/passenger/food/padala', array_merge([
            'pickup_name' => 'My house', 'pickup_lat' => $c->map_center_lat + 0.002, 'pickup_lng' => $c->map_center_lng,
            'description' => 'Documents in a brown envelope', 'parcel_size' => 'small', 'fee_payer' => 'sender',
            'receiver_name' => 'Ana Cruz', 'receiver_phone' => '09171234567',
            'lat' => $c->map_center_lat + 0.012, 'lng' => $c->map_center_lng + 0.004, 'address' => 'Brgy. Tampalon', 'no_prohibited_items' => true,
        ], $extra));
    }

    public function test_padala_goes_to_the_group_and_only_completes_with_the_receivers_code(): void
    {
        Storage::fake('local');
        $p = $this->passenger();
        $pasugo = $this->group();
        $mine = $this->rider($pasugo);
        $outsider = $this->rider();

        $this->padala($p, ['no_prohibited_items' => false])->assertStatus(422);
        $res = $this->padala($p, ['rider_group_id' => $pasugo->id, 'parcel_size' => 'medium'])->assertCreated()
            ->assertJsonPath('order.type', 'padala')->assertJsonPath('order.status_label', 'Finding a rider');
        $id = $res->json('order.id');
        $code = $res->json('order.parcel.handover_code');
        $this->assertMatchesRegularExpression('/^\d{4}$/', $code);
        // Size surcharge on top of the distance fee.
        $this->assertEquals(FoodOrder::locate($id)->delivery_fee, $res->json('order.delivery_fee'));

        // Only the chosen group's riders see and take it.
        $this->actingAs($outsider->user)->getJson('/api/v1/rider/jobs')->assertJsonCount(0, 'jobs');
        $this->actingAs($outsider->user)->postJson("/api/v1/rider/jobs/{$id}/claim")->assertStatus(403);
        $this->actingAs($mine->user)->getJson('/api/v1/rider/jobs')->assertJsonPath('jobs.0.parcel.size', 'medium');
        $this->actingAs($mine->user)->postJson("/api/v1/rider/jobs/{$id}/claim")->assertOk()
            ->assertJsonPath('order.parcel.handover_code', null)        // the rider never sees the code
            ->assertJsonPath('order.parcel.receiver_phone', '09171234567');

        $this->actingAs($mine->user)->post("/api/v1/rider/jobs/{$id}/pickup", ['photo' => UploadedFile::fake()->image('parcel.jpg')])
            ->assertOk()->assertJsonPath('order.status', 'picked_up')->assertJsonPath('order.parcel.has_pickup_photo', true);
        $this->actingAs($mine->user)->postJson("/api/v1/rider/jobs/{$id}/deliver", ['code' => '0000' === $code ? '1111' : '0000'])
            ->assertStatus(422)->assertJsonPath('code', 'wrong_code');
        $this->actingAs($mine->user)->postJson("/api/v1/rider/jobs/{$id}/deliver", ['code' => $code])->assertOk()->assertJsonPath('order.status', 'delivered');
        $this->actingAs($p)->getJson("/api/v1/passenger/food/orders/{$id}")->assertJsonPath('order.parcel.handover_code', null); // closed: code hidden
    }

    public function test_store_promo_discounts_goods_counts_once_per_person_and_comes_back_when_rejected(): void
    {
        $m = $this->store();
        $this->actingAs($m->owner)->postJson('/api/v1/merchant/promos', ['title' => 'Opening week', 'code' => 'KAON20',
            'discount_type' => 'percent', 'value' => 20, 'max_discount' => 30, 'max_uses' => 100])->assertCreated();
        $this->actingAs($m->owner)->postJson('/api/v1/merchant/promos', ['title' => 'Too much', 'discount_type' => 'percent', 'value' => 90])
            ->assertStatus(422)->assertJsonPath('code', 'promo_too_big');

        $p = $this->passenger();
        // Goods ₱200 → 20% = ₱40, capped at ₱30. The rider hands the store ₱170.
        $o = $this->order($p, $m, ['promo_code' => 'kaon20'])->assertCreated()->assertJsonPath('order.discount', 30)
            ->assertJsonPath('order.pay_store', 170)->json('order');
        $this->assertEquals($o['subtotal'] + $o['delivery_fee'] - 30, $o['total']);
        $this->order($p, $m, ['promo_code' => 'KAON20'])->assertStatus(422)->assertJsonPath('code', 'promo_used');

        // The store declines the order: the promo use is given back.
        $this->actingAs($m->owner)->postJson("/api/v1/merchant/orders/{$o['id']}/reject", ['reason' => 'Out of gas'])->assertOk();
        $this->assertSame(0, Promo::where('code', 'KAON20')->value('uses_count'));
        $this->order($p, $m, ['promo_code' => 'KAON20'])->assertCreated();

        // A code from another store does not work here.
        $other = $this->store(['name' => 'Other']);
        $this->order($this->passenger(), $other, ['promo_code' => 'KAON20'])->assertStatus(422)->assertJsonPath('code', 'promo_not_here');

        // The Business office can switch it off; the owner cannot switch it back on.
        $biz = $this->staff('commerce_admin');
        $promo = Promo::where('code', 'KAON20')->first();
        $this->actingAs($biz)->postJson("/api/v1/admin/promos/{$promo->id}/suspend", ['suspend' => true, 'note' => 'Misleading'])->assertOk();
        $this->actingAs($m->owner)->patchJson("/api/v1/merchant/promos/{$promo->id}", ['active' => true])->assertForbidden();
        // ...and sees it in the city-wide promo list (not the rider-group owner's list).
        $this->actingAs($biz)->getJson('/api/v1/admin/promos')->assertOk()->assertJsonPath('promos.0.code', 'KAON20')->assertJsonPath('promos.0.owner_type', 'store');
    }

    public function test_a_blank_code_gets_a_generated_one_and_editing_keeps_it(): void
    {
        $m = $this->store();
        $code = $this->actingAs($m->owner)->postJson('/api/v1/merchant/promos', ['title' => 'Merienda', 'code' => null, 'discount_type' => 'fixed', 'value' => 20])
            ->assertCreated()->json('promo.code');
        $this->assertNotEmpty($code);
        $id = Promo::where('code', $code)->value('id');
        $this->actingAs($m->owner)->patchJson("/api/v1/merchant/promos/{$id}", ['title' => 'Merienda treat', 'code' => null])
            ->assertOk()->assertJsonPath('promo.code', $code)->assertJsonPath('promo.title', 'Merienda treat');
    }

    public function test_referral_gives_the_new_customer_a_discount_and_the_friend_a_voucher_after_delivery(): void
    {
        $m = $this->store();
        $this->actingAs($m->owner)->postJson('/api/v1/merchant/promos', ['kind' => 'referral', 'title' => 'Bring a friend',
            'discount_type' => 'fixed', 'value' => 25, 'reward_value' => 40])->assertCreated();

        $friend = $this->passenger();
        $code = $this->actingAs($friend)->getJson('/api/v1/passenger/food/vouchers')->assertOk()->json('referral_code');
        $this->actingAs($friend)->postJson('/api/v1/passenger/food/promos/check', ['code' => $code, 'type' => 'store', 'merchant_id' => $m->id,
            'subtotal' => 200, 'delivery_fee' => 30])->assertStatus(422)->assertJsonPath('code', 'promo_self');

        $newbie = $this->passenger();
        $id = $this->order($newbie, $m, ['promo_code' => $code])->assertCreated()->assertJsonPath('order.discount', 25)->json('order.id');
        $order = FoodOrder::locate($id);
        $r = $this->rider();
        $order->forceFill(['status' => 'picked_up', 'rider_id' => $r->id, 'active_rider_id' => $r->id])->save();
        app(\App\Services\FoodService::class)->transition($order, 'delivered', $r->user, 'rider');
        $voucher = Promo::where('kind', 'voucher')->where('user_id', $friend->id)->first();
        $this->assertNotNull($voucher);
        $this->assertEquals(40, $voucher->value);

        // Only the friend can use the voucher; the referral is for first orders only.
        $this->order($newbie, $m, ['promo_code' => $voucher->code])->assertStatus(422)->assertJsonPath('code', 'promo_invalid');
        $this->order($newbie, $m, ['promo_code' => $code])->assertStatus(422);
        $this->order($friend, $m, ['promo_code' => $voucher->code])->assertCreated()->assertJsonPath('order.discount', 40);
    }

    public function test_group_promo_lowers_the_delivery_fee_only_for_requests_sent_to_that_group(): void
    {
        $g = $this->group();
        $owner = User::create(['email' => 'o@test.local', 'name' => 'Owner', 'role' => 'group_admin', 'password' => bcrypt('Secret!Pass123'),
            'city_id' => $this->city()->id, 'rider_group_id' => $g->id]);
        $this->actingAs($owner)->postJson('/api/v1/admin/my-group/promos', ['title' => 'Free delivery Friday', 'code' => 'PASUGO',
            'discount_type' => 'fixed', 'value' => 600])->assertStatus(422);   // above the ₱500 cap
        $this->actingAs($owner)->postJson('/api/v1/admin/my-group/promos', ['title' => '₱20 off', 'code' => 'PASUGO',
            'discount_type' => 'fixed', 'value' => 20])->assertCreated();

        $p = $this->passenger();
        $this->padala($p, ['promo_code' => 'PASUGO'])->assertStatus(422)->assertJsonPath('code', 'promo_not_here');
        $o = $this->padala($p, ['promo_code' => 'PASUGO', 'rider_group_id' => $g->id])->assertCreated()->json('order');
        $this->assertEquals(20, $o['discount']);
        $this->assertEquals($o['delivery_fee'] - 20, $o['total']);
        $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$o['id']}/open-to-all")->assertStatus(409);
    }

    public function test_prescription_items_need_a_photo_that_only_the_customer_and_pharmacy_can_open(): void
    {
        Storage::fake('local');
        $this->city()->update(['settings' => ['food' => ['store_types' => ['food', 'pharmacy']]]]); // pharmacy is paused by default
        $ph = $this->store(['name' => 'Botika', 'store_type' => 'pharmacy', 'category' => 'Pharmacy']);
        $this->actingAs($ph->owner)->patchJson("/api/v1/merchant/menu/items/{$ph->items[0]->id}", ['requires_rx' => true, 'unit' => 'box of 10'])->assertOk();
        $p = $this->passenger();

        $this->actingAs($p)->getJson('/api/v1/passenger/food/merchants?type=pharmacy')->assertJsonPath('merchants.0.store_type', 'pharmacy');
        $this->actingAs($p)->getJson('/api/v1/passenger/food/merchants')->assertJsonCount(0, 'merchants'); // not in the food tab
        $this->order($p, $ph)->assertStatus(422)->assertJsonPath('code', 'prescription_required');
        $rx = $this->actingAs($p)->post('/api/v1/passenger/food/prescriptions', ['photo' => UploadedFile::fake()->image('rx.jpg')])->assertCreated()->json('prescription_id');
        $id = $this->order($p, $ph, ['prescription_id' => $rx])->assertCreated()->assertJsonPath('order.needs_prescription', true)->json('order.id');

        $this->actingAs($ph->owner)->get("/api/v1/merchant/orders/{$id}/prescription")->assertOk();
        $this->actingAs($this->passenger())->get("/api/v1/passenger/food/orders/{$id}/prescription")->assertNotFound();
        // A prescription is used once.
        $this->order($p, $ph, ['prescription_id' => $rx])->assertStatus(422);
    }

    public function test_booked_ride_is_sent_to_a_driver_near_the_time_and_moves_on_when_declined(): void
    {
        $p = $this->passenger();
        $d1 = $this->driver();
        $d2 = $this->driver(null, [], 0.003);
        $at = now()->addHour()->startOfMinute();

        $this->book($p, null, ['scheduled_at' => now()->addMinutes(5)->toIso8601String()])->assertStatus(422)->assertJsonPath('code', 'schedule_too_soon');
        $id = $this->book($p, null, ['scheduled_at' => $at->toIso8601String()])->assertCreated()
            ->assertJsonPath('booking.status', 'scheduled')->json('booking.id');
        $this->actingAs($p)->getJson('/api/v1/passenger/bookings/active')->assertJsonPath('booking', null)->assertJsonPath('upcoming.0.id', $id);

        $svc = app(BookingService::class);
        $this->assertSame(0, $svc->dispatchDue());           // too early
        $this->travelTo($at->copy()->subMinutes(9));
        foreach ([$d1, $d2] as $d) $d->update(['location_at' => now()]);
        $this->assertSame(1, $svc->dispatchDue());
        $b = Booking::find($id);
        $this->assertSame('pending', $b->status);
        $first = $b->driver_id;

        // The driver declines: the ride goes to the other driver, not back to the passenger as a failure.
        $firstUser = $first === $d1->id ? $d1->user : $d2->user;
        $this->actingAs($firstUser)->postJson("/api/v1/driver/bookings/{$id}/reject")->assertOk();
        $b->refresh();
        $this->assertSame('pending', $b->status);
        $this->assertNotSame($first, $b->driver_id);

        // Nobody else: after the give-up time it expires.
        $this->actingAs($b->driver->user)->postJson("/api/v1/driver/bookings/{$id}/reject")->assertOk();
        $this->assertSame('scheduled', $b->fresh()->status);
        $this->travelTo($at->copy()->addMinutes(20));
        $svc->dispatchDue();
        $this->assertSame('expired', $b->fresh()->status);
    }

    public function test_stops_add_to_the_fare(): void
    {
        $p = $this->passenger();
        $c = $this->city();
        $plain = $this->actingAs($p)->postJson('/api/v1/passenger/estimate', $this->tripPayload())->assertOk()->json('fare_estimate');
        $withStop = $this->actingAs($p)->postJson('/api/v1/passenger/estimate', $this->tripPayload(['stops' => [
            ['lat' => $c->map_center_lat + 0.005, 'lng' => $c->map_center_lng + 0.005, 'address' => 'Pharmacy']]]))->assertOk()->json('fare_estimate');
        $this->assertGreaterThan($plain, $withStop);
    }

    public function test_sabay_adds_a_second_passenger_who_is_on_the_way_and_both_save(): void
    {
        $c = $this->city();
        $d = $this->driver();
        $a = $this->passenger();
        $idA = $this->book($a, null, ['share' => true])->assertCreated()->json('booking.id');
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$idA}/accept")->assertOk();
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$idA}/arrived")->assertOk();
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$idA}/start")->assertOk();

        // Someone who does not want to share gets no driver (the only one is busy).
        $this->book($this->passenger())->assertStatus(422)->assertJsonPath('code', 'no_driver_available');

        // Someone going the same way who agrees to share is matched to the same tricycle.
        $b = $this->passenger();
        $res = $this->book($b, null, ['share' => true, 'pickup_lat' => $c->map_center_lat + 0.003, 'pickup_lng' => $c->map_center_lng + 0.003,
            'dest_lat' => $c->map_center_lat + 0.009, 'dest_lng' => $c->map_center_lng + 0.009])->assertCreated();
        $idB = $res->json('booking.id');
        $this->assertSame($d->driver_code, $res->json('booking.driver.driver_code'));
        $this->assertNotNull($res->json('booking.sabay_discount'));

        $cur = $this->actingAs($d->user)->getJson('/api/v1/driver/current')->assertOk();
        $this->assertSame($idA, $cur->json('booking.id'));
        $this->assertSame($idB, $cur->json('second.id'));
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$idB}/accept")->assertOk();
        $this->assertNotNull(Booking::find($idA)->pool_discount);           // the first passenger saves too
        $this->actingAs($a)->getJson("/api/v1/passenger/bookings/{$idA}")->assertJsonPath('booking.sabay', true);

        // A third Sabay passenger can't be added (two bookings per tricycle at most).
        $this->book($this->passenger(), null, ['share' => true, 'pickup_lat' => $c->map_center_lat + 0.003, 'pickup_lng' => $c->map_center_lng + 0.003,
            'dest_lat' => $c->map_center_lat + 0.009, 'dest_lng' => $c->map_center_lng + 0.009])->assertStatus(422);
    }
}
