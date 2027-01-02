<?php

namespace Tests\Feature;

use App\Models\FoodOrder;
use App\Models\LedgerEntry;
use App\Models\Merchant;
use App\Models\Promo;
use App\Models\PromoPayout;
use App\Models\Rider;
use App\Models\User;
use App\Services\FoodService;
use App\Services\PromoService;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Promos LazeePH runs and pays for: first-order free delivery, budgets, order caps, and paying riders back. */
class PlatformPromoTest extends TestCase
{
    private function rider(): Rider
    {
        $c = $this->city();
        $u = User::create(['phone' => '0921'.random_int(1000000, 9999999), 'name' => 'Rider '.Str::random(4), 'role' => 'rider', 'city_id' => $c->id]);
        return Rider::create(['city_id' => $c->id, 'user_id' => $u->id, 'status' => 'active', 'rider_code' => 'T-R'.random_int(10000, 99999),
            'vehicle_type' => 'motorcycle', 'id_type' => 'Postal ID', 'id_number' => 'X-1', 'is_online' => true])->load('user');
    }

    private function padala(User $p, array $extra = [])
    {
        $c = $this->city();
        return $this->actingAs($p)->withHeader('Idempotency-Key', Str::uuid()->toString())->postJson('/api/v1/passenger/food/padala', array_merge([
            'pickup_name' => 'My house', 'pickup_lat' => $c->map_center_lat + 0.002, 'pickup_lng' => $c->map_center_lng,
            'description' => 'Documents in a brown envelope', 'parcel_size' => 'small', 'weight_kg' => 0.5, 'fee_payer' => 'sender',
            'receiver_name' => 'Ana Cruz', 'receiver_phone' => '09171234567',
            'lat' => $c->map_center_lat + 0.012, 'lng' => $c->map_center_lng + 0.004, 'address' => 'Brgy. Tampalon', 'no_prohibited_items' => true,
        ], $extra));
    }

    private function food(User $p, Merchant $m, int $qty)
    {
        $c = $this->city();
        return $this->actingAs($p)->withHeader('Idempotency-Key', Str::uuid()->toString())->postJson('/api/v1/passenger/food/orders', [
            'merchant_id' => $m->id, 'lat' => $c->map_center_lat, 'lng' => $c->map_center_lng, 'address' => 'Home', 'items' => [['id' => $m->items[0]->id, 'qty' => $qty]]]);
    }

    private function create(array $over = []): array
    {
        return $this->actingAs($this->staff('super_admin'))->postJson('/api/v1/admin/platform-promos?city_id='.$this->city()->id, array_merge([
            'title' => 'Free delivery on your first order', 'discount_type' => 'percent', 'value' => 100, 'max_discount' => 1000,
            'services' => ['store', 'pabakal', 'padala'], 'auto_apply' => true, 'first_order_only' => true, 'budget' => 5000,
            'ends_at' => now()->addDays(30)->toIso8601String(),
        ], $over))->assertCreated()->json('promo');
    }

    private function deliver(FoodOrder $o, Rider $r): FoodOrder
    {
        $o->forceFill(['rider_id' => $r->id, 'active_rider_id' => $r->id, 'status' => 'picked_up', 'driver_assigned_at' => now()])->save();
        return app(FoodService::class)->transition($o, 'delivered', $r->user, 'rider');
    }

    public function test_only_the_super_admin_manages_lazee_promos(): void
    {
        $this->actingAs($this->staff('commerce_admin'))->getJson('/api/v1/admin/platform-promos')->assertForbidden();
        $this->actingAs($this->staff('city_admin'))->postJson('/api/v1/admin/platform-promos', [])->assertForbidden();
        $p = $this->create();
        $this->assertSame('platform', Promo::find($p['id'])->kind);
        $this->assertSame('LazeePH', $p['owner']);
        // The Business office's store promo switch can't touch it.
        $this->actingAs($this->staff('commerce_admin'))->postJson("/api/v1/admin/promos/{$p['id']}/suspend", ['suspend' => true, 'note' => 'x'])->assertNotFound();
        // A promo can't be unlimited: a budget is required, and a percent can't go over 100.
        $sa = $this->staff('super_admin');
        $this->actingAs($sa)->postJson('/api/v1/admin/platform-promos', ['title' => 'No budget', 'discount_type' => 'fixed', 'value' => 20, 'services' => ['store']])
            ->assertStatus(422)->assertJsonValidationErrors('budget');
        $this->actingAs($sa)->postJson('/api/v1/admin/platform-promos?city_id='.$this->city()->id, ['title' => 'Too much', 'discount_type' => 'percent', 'value' => 150, 'services' => ['store'], 'budget' => 100])
            ->assertStatus(422)->assertJsonPath('code', 'promo_too_big');
    }

    public function test_first_order_gets_free_delivery_by_itself_once_per_phone_and_the_rider_is_paid_back(): void
    {
        $this->create();
        $p = $this->passenger();
        // The checkout sees the automatic promo before placing.
        $this->actingAs($p)->postJson('/api/v1/passenger/food/promos/auto', ['type' => 'padala', 'subtotal' => 0, 'delivery_fee' => 45])
            ->assertOk()->assertJsonPath('promo.discount', 45)->assertJsonPath('promo.owner', 'LazeePH');

        // No code sent: the server applies it anyway, for the real fee.
        $o = $this->padala($p)->assertCreated()->json('order');
        $this->assertEquals($o['delivery_fee'], $o['discount']);
        $this->assertEquals(0, $o['total']);
        $this->assertSame('lazee', $o['promo']['funded_by']);

        // A second order while the first is on its way: not a first order any more.
        $this->assertEquals(0, $this->padala($p)->assertCreated()->json('order.discount'));

        // Delivered: the rider earned the full fee (LazeePH's job fee is on that), and LazeePH owes them the discount.
        $r = $this->rider();
        $this->deliver(FoodOrder::classFor('padala')::find($o['id']), $r);
        $payout = PromoPayout::sole();
        $this->assertSame('owed', $payout->status);
        $this->assertEquals($o['delivery_fee'], $payout->amount);
        $this->assertSame($r->id, $payout->payee_id);
        $this->assertEquals($o['delivery_fee'], LedgerEntry::where('kind', 'job_fee')->value('base'));
        // This job's own fee (10% of ₱45) is already covered by what LazeePH owes: the rider owes nothing for it.
        $this->assertEquals(0, LedgerEntry::where('kind', 'job_fee')->value('amount'));
        $this->assertEquals(4.5, LedgerEntry::where('kind', 'job_fee')->value('promo_credit'));
        $this->assertEquals($o['delivery_fee'] - 4.5, $this->actingAs($r->user)->getJson('/api/v1/rider/earnings')->assertOk()->json('promo_owed'));

        // Staff can also pay what's left in cash and mark it, once.
        $sa = $this->staff('super_admin');
        $this->actingAs($sa)->getJson('/api/v1/admin/platform-promos')->assertOk()->assertJsonPath('payouts.owed_count', 1);
        $this->actingAs($sa)->postJson("/api/v1/admin/promo-payouts/{$payout->id}/paid", ['payment_ref' => 'OR-1001'])->assertOk()->assertJsonPath('payout.status', 'paid');
        $this->actingAs($sa)->postJson("/api/v1/admin/promo-payouts/{$payout->id}/paid")->assertStatus(409);

        // Deleting the account and signing up again with the same number doesn't bring the first-order promo back.
        $phone = $p->phone;
        $p->forceFill(['phone' => null, 'status' => 'deleted', 'name' => 'Deleted user'])->save();
        $again = User::create(['phone' => $phone, 'name' => 'Same Person', 'role' => 'passenger', 'city_id' => $this->city()->id]);
        $this->assertFalse(app(PromoService::class)->isFirstOrder($again));
        $this->assertEquals(0, $this->padala($again)->assertCreated()->json('order.discount'));
        $this->assertTrue(app(PromoService::class)->isFirstOrder($this->passenger()));
    }

    public function test_budget_caps_the_cost_and_a_cancelled_order_gives_it_back(): void
    {
        $promo = $this->create(['first_order_only' => false, 'per_user' => 5, 'budget' => 30]);
        $a = $this->passenger();
        $first = $this->padala($a)->assertCreated()->json('order');
        $this->assertEquals(min(30, $first['delivery_fee']), $first['discount'], 'never more than the budget left');
        $this->assertEquals($first['discount'], Promo::find($promo['id'])->given_total);

        if ($first['discount'] >= 30) {
            // Budget used up: the next customer gets nothing, and the promo shows as not live.
            $this->assertEquals(0, $this->padala($this->passenger())->assertCreated()->json('order.discount'));
            $this->assertFalse(Promo::find($promo['id'])->isLive());
        }
        // The customer cancels: the pesos go back into the budget.
        $this->actingAs($a)->postJson("/api/v1/passenger/food/orders/{$first['id']}/cancel", ['reason' => 'Changed my mind'])->assertOk();
        $this->assertEquals(0, Promo::find($promo['id'])->given_total);
        $this->assertTrue(Promo::find($promo['id'])->isLive());
    }

    public function test_order_cap_service_list_and_staff_or_rider_accounts(): void
    {
        $c = $this->city();
        $owner = User::create(['phone' => '0920'.random_int(1000000, 9999999), 'name' => 'Owner', 'role' => 'merchant', 'city_id' => $c->id]);
        $m = Merchant::create(['city_id' => $c->id, 'owner_id' => $owner->id, 'name' => 'Test Eatery', 'slug' => 'test-'.Str::random(6), 'is_open' => true,
            'category' => 'Filipino', 'address' => 'Plaza', 'lat' => $c->map_center_lat + 0.003, 'lng' => $c->map_center_lng, 'prep_minutes' => 15]);
        $m->items()->create(['name' => 'Adobo', 'price' => 100]);
        $m->load('items');
        $this->create(['title' => 'Free delivery up to ₱250', 'first_order_only' => false, 'per_user' => 3, 'max_order' => 250, 'services' => ['store']]);

        $p = $this->passenger();
        $this->assertGreaterThan(0, $this->food($p, $m, 2)->assertCreated()->json('order.discount'), '₱200 of food: free delivery');
        $this->assertEquals(0, $this->food($p, $m, 3)->assertCreated()->json('order.discount'), '₱300 of food: over the cap');
        $this->assertEquals(0, $this->padala($this->passenger())->assertCreated()->json('order.discount'), 'Padala is not in this promo');

        // Riders can't order to themselves for a LazeePH-paid discount.
        $this->assertNull(app(PromoService::class)->best($this->rider()->user, $c, ['type' => 'store', 'subtotal' => 100, 'delivery_fee' => 40]));
    }

    public function test_checkout_lists_vouchers_best_first_and_greys_out_ones_needing_a_bigger_order(): void
    {
        $c = $this->city();
        $owner = User::create(['phone' => '0920'.random_int(1000000, 9999999), 'name' => 'Owner', 'role' => 'merchant', 'city_id' => $c->id]);
        $m = Merchant::create(['city_id' => $c->id, 'owner_id' => $owner->id, 'name' => 'Test Eatery', 'slug' => 'test-'.Str::random(6), 'is_open' => true,
            'category' => 'Filipino', 'address' => 'Plaza', 'lat' => $c->map_center_lat + 0.003, 'lng' => $c->map_center_lng, 'prep_minutes' => 15]);
        $other = Merchant::create(['city_id' => $c->id, 'owner_id' => $owner->id, 'name' => 'Other', 'slug' => 'o-'.Str::random(6), 'is_open' => true,
            'category' => 'Filipino', 'address' => 'Plaza', 'lat' => $c->map_center_lat, 'lng' => $c->map_center_lng, 'prep_minutes' => 15]);
        Promo::create(['city_id' => $c->id, 'kind' => 'code', 'merchant_id' => $m->id, 'code' => 'KAON50', 'title' => '₱50 off', 'discount_type' => 'fixed', 'value' => 50, 'min_order' => 0]);
        Promo::create(['city_id' => $c->id, 'kind' => 'code', 'merchant_id' => $m->id, 'code' => 'BIG100', 'title' => '₱100 off big orders', 'discount_type' => 'fixed', 'value' => 100, 'min_order' => 500]);
        Promo::create(['city_id' => $c->id, 'kind' => 'code', 'merchant_id' => $other->id, 'code' => 'ELSEWHERE', 'title' => 'Other store', 'discount_type' => 'fixed', 'value' => 80, 'min_order' => 0]);
        $this->create(['max_discount' => 30]);   // LazeePH first order: up to ₱30 off delivery

        $p = $this->passenger();
        $r = $this->actingAs($p)->postJson('/api/v1/passenger/food/promos/available', ['type' => 'store', 'merchant_id' => $m->id, 'subtotal' => 200, 'delivery_fee' => 40])
            ->assertOk()->json();
        $this->assertSame('KAON50', $r['best'], 'the biggest saving is picked');
        $this->assertSame(['KAON50', Promo::where('kind', 'platform')->value('code'), 'BIG100'], array_column($r['promos'], 'code'), 'usable best first, then greyed; other stores left out');
        $this->assertFalse($r['promos'][2]['eligible']);
        $this->assertStringContainsString('Add ₱300 more', $r['promos'][2]['reason']);
    }

    public function test_a_freelance_riders_promo_payback_covers_their_next_job_fees_until_used_up(): void
    {
        $r = $this->rider();
        $c = $this->city();
        $promo = Promo::create(['city_id' => $c->id, 'kind' => 'platform', 'code' => 'LZ-TEST1', 'title' => 'Free delivery', 'discount_type' => 'percent',
            'value' => 100, 'min_order' => 0, 'budget' => 1000, 'auto_apply' => true]);
        $job = fn (array $o) => $this->deliver(FoodOrder::classFor('padala')::create($o + ['reference' => 'T-'.Str::random(8), 'type' => 'padala', 'city_id' => $c->id,
            'customer_id' => $this->passenger()->id, 'status' => 'accepted', 'store_name' => 'Home', 'store_lat' => $c->map_center_lat, 'store_lng' => $c->map_center_lng,
            'subtotal' => 0, 'delivery_fee' => 50, 'total' => 50, 'items_count' => 1, 'deliver_lat' => $c->map_center_lat, 'deliver_lng' => $c->map_center_lng,
            'idempotency_key' => Str::random(20)]), $r);

        // A new customer's free delivery: ₱50 the rider didn't collect. That job's ₱5 fee comes out of it: ₱45 left.
        $job(['promo_id' => $promo->id, 'discount' => 50, 'total' => 0]);
        $this->assertEquals(45, PromoPayout::sole()->amount - PromoPayout::sole()->used_amount);
        // Nine ordinary jobs: each ₱5 fee is covered, the rider owes LazeePH nothing for them.
        for ($i = 0; $i < 9; $i++) $job([]);
        $this->assertEquals(0, (float) LedgerEntry::where('kind', 'job_fee')->sum('amount'));
        $this->assertSame('paid', PromoPayout::sole()->status, 'paid back in full after 10 jobs');
        $this->assertSame('Covered LazeePH job fees', PromoPayout::sole()->payment_ref);
        // The 11th job's fee is the rider's again.
        $job([]);
        $this->assertEquals(5, (float) LedgerEntry::where('kind', 'job_fee')->sum('amount'));
        $this->assertEquals(0, $this->actingAs($r->user)->getJson('/api/v1/rider/earnings')->assertOk()->json('promo_owed'));
    }
}
