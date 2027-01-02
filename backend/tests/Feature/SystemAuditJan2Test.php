<?php

namespace Tests\Feature;

use App\Models\Promo;
use App\Models\PromoRedemption;
use App\Models\User;
use App\Services\OtpService;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Fixes from the 2027-01-02 full system audit. */
class SystemAuditJan2Test extends TestCase
{
    public function test_a_stranger_asking_for_a_new_code_does_not_cancel_the_one_being_typed(): void
    {
        $otp = app(OtpService::class);
        $mine = $otp->issue('09171234567');
        $otp->issue('09171234567');                              // someone else asks with the same number
        $this->assertTrue($otp->verify('09171234567', $mine), 'the code in my SMS still works');
        $this->assertFalse($otp->verify('09171234567', $mine), 'once only');
        // Only the newest earlier code stays alive: three requests later the first one is gone.
        $first = $otp->issue('09181234567');
        $otp->issue('09181234567');
        $otp->issue('09181234567');
        $this->assertFalse($otp->verify('09181234567', $first));
    }

    public function test_staff_without_a_city_see_nothing_and_a_role_change_needs_a_city(): void
    {
        $c = $this->city();
        $sa = $this->staff('super_admin');
        // An account that somehow has no city is refused, never shown every city.
        $lost = $this->staff('commerce_admin');
        $lost->forceFill(['city_id' => null])->save();
        $this->actingAs($lost)->getJson('/api/v1/admin/billing/statements')->assertForbidden()->assertJsonPath('code', 'no_city');
        // Its role can't be changed without giving it a city; with one, it works again.
        $this->actingAs($sa)->patchJson("/api/v1/admin/users/{$lost->id}", ['role' => 'lazee_staff'])->assertStatus(422)->assertJsonPath('code', 'city_required');
        $this->actingAs($sa)->patchJson("/api/v1/admin/users/{$lost->id}", ['role' => 'lazee_staff', 'city_id' => $c->id])->assertOk();
        $this->assertSame($c->id, $lost->fresh()->city_id);
    }

    public function test_removing_a_pabakal_store_never_leaves_a_promo_bigger_than_the_fee(): void
    {
        $c = $this->city();
        $promo = Promo::create(['city_id' => $c->id, 'kind' => 'platform', 'code' => 'LZ-FREE1', 'title' => 'Free delivery', 'discount_type' => 'percent',
            'value' => 100, 'min_order' => 0, 'budget' => 1000, 'auto_apply' => true]);
        $p = $this->passenger();
        $store = fn ($n, $d) => ['name' => $n, 'lat' => $c->map_center_lat + $d, 'lng' => $c->map_center_lng, 'items' => 'Bread'];
        $o = $this->actingAs($p)->withHeader('Idempotency-Key', Str::uuid()->toString())->postJson('/api/v1/passenger/food/pabakal', [
            'store_name' => 'Stall', 'store_lat' => $c->map_center_lat + 0.002, 'store_lng' => $c->map_center_lng, 'request_text' => '1 kilo rice', 'budget' => 250,
            'lat' => $c->map_center_lat + 0.01, 'lng' => $c->map_center_lng + 0.005, 'address' => 'Purok 3',
            'extra_stores' => [$store('Bakery', 0.001), $store('Pharmacy', 0.003)],
        ])->assertCreated()->json('order');
        $this->assertEquals($o['delivery_fee'], $o['discount'], 'free delivery covers all three stores');
        $given = (float) Promo::find($promo->id)->given_total;

        $v = $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$o['id']}/list/lock")->assertOk()->json('order.list.version');
        $after = $this->actingAs($p)->putJson("/api/v1/passenger/food/orders/{$o['id']}/list", ['request_text' => '1 kilo rice', 'version' => $v, 'stores' => []])
            ->assertOk()->json('order');
        $this->assertEquals($o['delivery_fee'] - 30, $after['delivery_fee']);
        $this->assertEquals($after['delivery_fee'], $after['discount'], 'the discount shrinks with the fee');
        $this->assertEquals(round($after['subtotal'] + $after['delivery_fee'] - $after['discount'], 2), $after['total']);
        $this->assertEquals($after['discount'], PromoRedemption::where('food_order_id', $o['id'])->value('amount'));
        $this->assertEquals($given - 30, (float) Promo::find($promo->id)->given_total);
    }
}
