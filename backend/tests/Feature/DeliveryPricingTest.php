<?php

namespace Tests\Feature;

use App\Models\LedgerEntry;
use App\Models\PasugoOrder;
use App\Models\Rider;
use App\Models\User;
use App\Services\FoodService;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Pabakal and Padala prices on the admin dashboard: who sees them, who changes them, and what a change reaches. */
class DeliveryPricingTest extends TestCase
{
    private function body(array $over = []): array
    {
        return array_replace_recursive([
            'city_id' => $this->city()->id,
            'pabakal' => ['base' => 50, 'base_km' => 3, 'per_km' => 12, 'extra_store_fee' => 15, 'cut_pct' => 20, 'cut_multi_pct' => 20, 'cut_min' => 5, 'cut_cap' => 30, 'cut_multi_cap' => 12],
            'padala' => ['base' => 50, 'base_km' => 3, 'per_km' => 12, 'cut_pct' => 10,
                'size_fee' => ['small' => 0, 'medium' => 15, 'large' => 30], 'max_kg' => ['small' => 3, 'medium' => 6, 'large' => 10],
                'cut_cap' => ['small' => 10, 'medium' => 15, 'large' => 20]],
        ], $over);
    }

    public function test_staff_see_prices_only_the_super_admin_changes_them_and_limits_hold(): void
    {
        $c = $this->city();
        $res = $this->actingAs($this->staff('city_admin'))->getJson('/api/v1/admin/delivery-pricing')->assertOk()
            ->assertJsonPath('can_edit', false)->assertJsonPath('pricing.pabakal.base', 45)->assertJsonPath('pricing.padala.cut_cap.large', 20);
        // CPSU Main (19 km): ₱205; LazeePH never more than ₱20 on a Pabakal, ₱10 on a small Padala.
        $far = collect($res->json('examples'))->firstWhere('km', 19);
        $this->assertEquals([205, 20, 10], [$far['pabakal']['fee'], $far['pabakal']['lazeeph'], $far['padala_small']['lazeeph']]);
        // More stores: 15% of fare + one store fee, never over ₱20 however many stores (town 2 km: 15% of ₱60 = ₱9).
        $town = collect($res->json('examples'))->firstWhere('km', 2);
        $this->assertEquals([5, 9, 20], [$town['pabakal']['lazeeph'], $town['pabakal_more']['lazeeph'], $far['pabakal_more']['lazeeph']]);
        $this->actingAs($this->staff('city_admin'))->putJson('/api/v1/admin/delivery-pricing', $this->body())->assertForbidden();

        $sa = $this->staff('super_admin');
        $this->actingAs($sa)->putJson('/api/v1/admin/delivery-pricing', $this->body(['padala' => ['max_kg' => ['large' => 11.5]]]))->assertStatus(422);
        $this->actingAs($sa)->putJson('/api/v1/admin/delivery-pricing', $this->body(['padala' => ['max_kg' => ['small' => 8]]]))->assertStatus(422);
        $this->actingAs($sa)->putJson('/api/v1/admin/delivery-pricing', $this->body(['pabakal' => ['cut_pct' => 90]]))->assertStatus(422);
        $this->actingAs($sa)->putJson('/api/v1/admin/delivery-pricing', $this->body(['padala' => ['cut_cap' => ['huge' => 5, 'small' => null]]]))->assertStatus(422);
        $this->actingAs($sa)->putJson('/api/v1/admin/delivery-pricing', $this->body())->assertOk()->assertJsonPath('pricing.pabakal.base', 50);

        $c->refresh();
        $this->assertEquals(50, $c->setting('food.pabakal.fare.base'));
        $this->assertSame(3000.0, (float) $c->setting('food.pabakal.max_budget'), 'other Pabakal settings are kept');
        $this->actingAs($sa)->putJson('/api/v1/admin/delivery-pricing', $this->body(['pabakal' => ['cut_min' => 40]]))->assertStatus(422); // above the cap
        $this->actingAs($sa)->putJson('/api/v1/admin/delivery-pricing', $this->body(['pabakal' => ['cut_min' => 15]]))->assertStatus(422); // above the more-stores cap
        $this->assertEquals(['pct' => 20, 'multi_pct' => 20, 'min' => 5, 'cap' => 30, 'multi_cap' => 12], $c->setting('earnings.pabakal_cut'));
        // The apps' public config is rebuilt at once.
        $this->getJson('/api/v1/config?city='.$c->slug)->assertOk();
    }

    public function test_a_price_change_never_re_prices_stores_the_customer_already_agreed_to(): void
    {
        $c = $this->city();
        $p = $this->passenger();
        $store = ['name' => 'Mercury Drug', 'lat' => $c->map_center_lat + 0.001, 'lng' => $c->map_center_lng, 'items' => 'Biogesic'];
        $o = $this->actingAs($p)->withHeader('Idempotency-Key', Str::uuid()->toString())->postJson('/api/v1/passenger/food/pabakal', [
            'store_name' => 'Stall', 'store_lat' => $c->map_center_lat + 0.002, 'store_lng' => $c->map_center_lng, 'request_text' => '1 kilo rice', 'budget' => 250,
            'lat' => $c->map_center_lat + 0.01, 'lng' => $c->map_center_lng + 0.005, 'address' => 'Purok 3', 'extra_stores' => [$store],
        ])->assertCreated()->json('order');
        $this->assertEquals(15, $o['extra_store_fee']);

        $this->actingAs($this->staff('super_admin'))->putJson('/api/v1/admin/delivery-pricing', $this->body(['pabakal' => ['extra_store_fee' => 25]]))->assertOk();
        // The customer only changes an item: the store they already agreed to stays ₱15.
        $v = $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$o['id']}/list/lock")->assertOk()->json('order.list.version');
        $keep = ['key' => $o['extra_stores'][0]['key'], 'items' => 'Biogesic x2'];
        $after = $this->actingAs($p)->putJson("/api/v1/passenger/food/orders/{$o['id']}/list", ['request_text' => '2 kilos rice', 'version' => $v, 'stores' => [$keep]])
            ->assertOk()->json('order');
        $this->assertEquals([15, $o['delivery_fee']], [$after['extra_store_fee'], $after['delivery_fee']]);
        // A store added now costs today's ₱25.
        $v = $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$o['id']}/list/lock")->assertOk()->json('order.list.version');
        $more = $this->actingAs($p)->putJson("/api/v1/passenger/food/orders/{$o['id']}/list", ['request_text' => '2 kilos rice', 'version' => $v,
            'stores' => [$keep, ['name' => 'Bakery', 'lat' => $c->map_center_lat + 0.002, 'lng' => $c->map_center_lng + 0.001, 'items' => 'Pandesal']]])->assertOk()->json('order');
        $this->assertEquals([40, $o['delivery_fee'] + 25], [$more['extra_store_fee'], $more['delivery_fee']]);
    }

    public function test_a_job_keeps_the_cut_it_was_taken_with(): void
    {
        $c = $this->city();
        $u = User::create(['phone' => '0921'.random_int(1000000, 9999999), 'name' => 'Rider '.Str::random(4), 'role' => 'rider', 'city_id' => $c->id]);
        $r = Rider::create(['city_id' => $c->id, 'user_id' => $u->id, 'status' => 'active', 'rider_code' => 'T-R'.random_int(10000, 99999),
            'vehicle_type' => 'motorcycle', 'id_type' => 'Postal ID', 'id_number' => 'X-1', 'is_online' => true])->load('user');
        $o = PasugoOrder::create(['reference' => 'T-'.Str::random(8), 'type' => 'pabakal', 'city_id' => $c->id, 'customer_id' => $this->passenger()->id, 'status' => 'placed',
            'store_name' => 'Stall', 'store_lat' => $c->map_center_lat, 'store_lng' => $c->map_center_lng, 'subtotal' => 0, 'delivery_fee' => 100, 'total' => 100, 'items_count' => 1,
            'deliver_lat' => $c->map_center_lat, 'deliver_lng' => $c->map_center_lng, 'idempotency_key' => Str::random(20)]);
        $this->actingAs($u)->getJson('/api/v1/rider/jobs')->assertOk();
        $this->actingAs($u)->postJson("/api/v1/rider/jobs/{$o->id}/claim")->assertOk()->assertJsonPath('order.lazeeph_fee', 10);

        // The super admin raises the cut while the job is on its way: this job keeps 10%.
        $this->actingAs($this->staff('super_admin'))->putJson('/api/v1/admin/delivery-pricing', $this->body())->assertOk();
        $o = PasugoOrder::find($o->id);
        $o->forceFill(['status' => 'picked_up'])->save();
        app(FoodService::class)->transition($o, 'delivered', $u, 'rider');
        $this->assertEquals([10, 10], [LedgerEntry::where('food_order_id', $o->id)->sole()->rate, LedgerEntry::where('food_order_id', $o->id)->sole()->amount]);
    }
}
