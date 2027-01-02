<?php

namespace Tests\Feature;

use App\Models\DeviceToken;
use App\Models\Rider;
use App\Models\SosIncident;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Fixes from the 2027-01-01 security audit. */
class SecurityFixesTest extends TestCase
{
    public function test_rider_cannot_charge_far_above_the_pabakal_budget_until_the_customer_raises_it(): void
    {
        Storage::fake('local');
        $c = $this->city();
        $p = $this->passenger();
        $u = User::create(['phone' => '0921'.random_int(1000000, 9999999), 'name' => 'Rider X', 'role' => 'rider', 'city_id' => $c->id]);
        $r = Rider::create(['city_id' => $c->id, 'user_id' => $u->id, 'status' => 'active', 'rider_code' => 'T-R'.random_int(10000, 99999),
            'vehicle_type' => 'motorcycle', 'plate_no' => 'ABC 123', 'id_type' => 'Postal ID', 'id_number' => 'X']);
        $this->actingAs($u)->postJson('/api/v1/rider/availability', ['online' => true, 'lat' => $c->map_center_lat, 'lng' => $c->map_center_lng])->assertOk();
        $id = $this->actingAs($p)->withHeader('Idempotency-Key', Str::uuid()->toString())->postJson('/api/v1/passenger/food/pabakal', [
            'store_name' => 'Store', 'store_lat' => $c->map_center_lat + 0.002, 'store_lng' => $c->map_center_lng,
            'request_text' => '1 bread', 'budget' => 200, 'lat' => $c->map_center_lat + 0.01, 'lng' => $c->map_center_lng + 0.005, 'address' => 'Purok 1',
        ])->assertCreated()->json('order.id');
        $this->actingAs($u)->postJson("/api/v1/rider/jobs/{$id}/claim")->assertOk();
        $buy = fn ($amount) => $this->actingAs($u)->post("/api/v1/rider/jobs/{$id}/purchase",
            ['items_total' => $amount, 'receipt' => UploadedFile::fake()->image('r.jpg')], ['Accept' => 'application/json']);

        $buy(3000)->assertStatus(409)->assertJsonPath('code', 'over_budget');
        // Only the customer raises it, only upwards.
        $this->actingAs($u)->postJson("/api/v1/passenger/food/orders/{$id}/budget", ['budget' => 400])->assertForbidden();
        $this->actingAs($this->passenger())->postJson("/api/v1/passenger/food/orders/{$id}/budget", ['budget' => 400])->assertNotFound();
        $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/budget", ['budget' => 150])->assertStatus(422);
        $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/budget", ['budget' => 400])->assertOk()->assertJsonPath('order.budget', 400);
        $buy(3000)->assertStatus(409);
        $buy(430)->assertOk()->assertJsonPath('order.items_total', 430); // within 10% over, with a receipt
        $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/budget", ['budget' => 500])->assertStatus(409);
    }

    public function test_pressing_sos_again_on_the_same_trip_reuses_the_alarm_and_undoes_im_safe(): void
    {
        $d = $this->driver();
        $p = $this->passenger();
        $id = $this->book($p)->json('booking.id');
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/accept")->assertOk();
        $send = fn () => $this->actingAs($p)->postJson('/api/v1/passenger/sos', ['client_ref' => Str::uuid()->toString(), 'booking_id' => $id, 'lat' => 9.99, 'lng' => 122.81]);
        $first = $send()->assertCreated()->json('reference');
        $sos = SosIncident::firstOrFail();
        SosIncident::whereKey($sos->id)->update(['created_at' => now()->subMinutes(5)]);
        $this->actingAs($p)->postJson("/api/v1/passenger/sos/{$sos->id}/cancel", ['reason' => 'I am safe now'])->assertOk();

        $send()->assertOk()->assertJsonPath('reference', $first);
        $this->assertSame(1, SosIncident::count());
        $this->assertNull($sos->fresh()->passenger_cancelled_at);
    }

    public function test_one_account_keeps_at_most_five_phones_for_notifications(): void
    {
        $p = $this->passenger();
        foreach (range(1, 8) as $i) {
            $this->actingAs($p)->postJson('/api/v1/devices', ['token' => "tok-{$i}", 'platform' => 'android'])->assertNoContent();
            $this->travel(1)->seconds();
        }
        $this->assertSame(['tok-4', 'tok-5', 'tok-6', 'tok-7', 'tok-8'], DeviceToken::where('user_id', $p->id)->orderBy('token')->pluck('token')->all());
    }

    public function test_staff_cannot_change_the_deployment_of_a_higher_rank(): void
    {
        $me = $this->staff('ctramo_admin');
        foreach (['city_admin', 'commerce_admin', 'lazee_staff'] as $role) {
            $this->actingAs($me)->patchJson('/api/v1/admin/team/'.$this->staff($role)->id.'/deployment', ['badge_no' => 'X'])->assertForbidden();
        }
        $this->actingAs($me)->patchJson('/api/v1/admin/team/'.$this->staff('responder')->id.'/deployment', ['badge_no' => 'R-1'])->assertOk();
        $this->actingAs($me)->patchJson("/api/v1/admin/team/{$me->id}/deployment", ['badge_no' => 'B-1'])->assertOk();
    }

    public function test_business_admin_cannot_set_an_ads_price(): void
    {
        $ad = \App\Models\Ad::create(['city_id' => $this->city()->id, 'advertiser' => 'Shop', 'headline' => 'Sale', 'placement' => 'home',
            'contract_amount' => 1500, 'review_status' => 'approved', 'active' => true]);
        $this->actingAs($this->staff('commerce_admin'))->postJson("/api/v1/admin/ads/{$ad->id}", ['contract_amount' => 0])->assertOk();
        $this->assertEquals(1500, $ad->fresh()->contract_amount);
    }
}
