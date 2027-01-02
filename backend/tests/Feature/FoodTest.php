<?php

namespace Tests\Feature;

use App\Models\FoodOrder;
use App\Models\Merchant;
use App\Models\User;
use Illuminate\Support\Str;
use Tests\TestCase;

class FoodTest extends TestCase
{
    private function store(array $over = []): Merchant
    {
        $c = $this->city();
        $owner = User::create(['phone' => '0920'.random_int(1000000, 9999999), 'name' => 'Owner', 'role' => 'merchant', 'city_id' => $c->id]);
        $m = Merchant::create(array_merge(['city_id' => $c->id, 'owner_id' => $owner->id, 'name' => 'Test Eatery', 'slug' => 'test-'.Str::random(6),
            'category' => 'Filipino', 'address' => 'Plaza', 'lat' => $c->map_center_lat + 0.003, 'lng' => $c->map_center_lng, 'prep_minutes' => 15], $over));
        $m->items()->create(['name' => 'Adobo', 'price' => 75]);
        $m->items()->create(['name' => 'Rice', 'price' => 15]);
        return $m->fresh(['owner', 'items']);
    }

    private function order(User $p, Merchant $m, array $items, array $extra = [])
    {
        $c = $this->city();
        return $this->actingAs($p)->withHeader('Idempotency-Key', Str::uuid()->toString())->postJson('/api/v1/passenger/food/orders', array_merge([
            'merchant_id' => $m->id, 'lat' => $c->map_center_lat, 'lng' => $c->map_center_lng, 'address' => 'Home', 'items' => $items,
        ], $extra));
    }

    public function test_full_order_flow_with_server_side_prices_and_rider_exclusivity(): void
    {
        $m = $this->store();
        [$adobo, $rice] = [$m->items[0], $m->items[1]];
        $p = $this->passenger();

        // Prices come from the menu, never from the app; same item twice is merged.
        $r = $this->order($p, $m, [['id' => $adobo->id, 'qty' => 2, 'price' => 1], ['id' => $rice->id, 'qty' => 1], ['id' => $rice->id, 'qty' => 1]])->assertCreated();
        $r->assertJsonPath('order.subtotal', 180)->assertJsonPath('order.status', 'placed')->assertJsonPath('order.items_count', 4);
        $id = $r->json('order.id');
        $fee = $r->json('order.delivery_fee');
        $this->assertGreaterThanOrEqual(30, $fee);
        $r->assertJsonPath('order.total', 180 + $fee);

        // Another store cannot touch it; the owner accepts.
        $other = $this->store();
        $this->actingAs($other->owner)->postJson("/api/v1/merchant/orders/{$id}/accept")->assertNotFound();
        $this->actingAs($m->owner)->postJson("/api/v1/merchant/orders/{$id}/accept", ['prep_minutes' => 12])->assertOk()->assertJsonPath('order.status', 'accepted');

        // Customer can no longer cancel once the kitchen has started.
        $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/cancel")->assertStatus(409);

        // Two riders race for the job: only the first gets it.
        $d1 = $this->driver();
        $d2 = $this->driver();
        $this->actingAs($d1->user)->getJson('/api/v1/driver/deliveries')->assertOk()->assertJsonPath('jobs.0.id', $id);
        $this->actingAs($d1->user)->postJson("/api/v1/driver/deliveries/{$id}/claim")->assertOk();
        $this->actingAs($d2->user)->postJson("/api/v1/driver/deliveries/{$id}/claim")->assertStatus(409)->assertJsonPath('code', 'job_taken');

        // While carrying it, rider 1 gets no ride requests and cannot go offline.
        $this->actingAs($p)->getJson('/api/v1/passenger/drivers/nearby?lat='.$this->city()->map_center_lat.'&lng='.$this->city()->map_center_lng)->assertOk()
            ->assertJsonMissing(['driver_code' => $d1->driver_code]);
        $this->actingAs($d1->user)->postJson('/api/v1/driver/availability', ['online' => false])->assertStatus(409);

        // Pickup only after the kitchen marks it ready.
        $this->actingAs($d1->user)->postJson("/api/v1/driver/deliveries/{$id}/pickup")->assertStatus(409);
        $this->actingAs($m->owner)->postJson("/api/v1/merchant/orders/{$id}/ready")->assertOk();
        $this->actingAs($d1->user)->postJson("/api/v1/driver/deliveries/{$id}/pickup")->assertOk()->assertJsonPath('order.status', 'picked_up');
        $this->actingAs($p)->getJson("/api/v1/passenger/food/orders/{$id}")->assertOk()->assertJsonPath('order.driver.name', $d1->user->name);
        $this->actingAs($d1->user)->postJson("/api/v1/driver/deliveries/{$id}/deliver")->assertOk()->assertJsonPath('order.status', 'delivered');

        // Rider is free again; customer rates once.
        $this->assertNull(FoodOrder::locate($id)->active_driver_id);
        $this->actingAs($d1->user)->postJson('/api/v1/driver/availability', ['online' => false])->assertOk();
        $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/rating", ['stars' => 5])->assertOk();
        $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/rating", ['stars' => 1])->assertStatus(409);
        $this->assertEquals(1, $m->fresh()->rating_count);
    }

    public function test_orders_are_refused_when_store_closed_item_foreign_or_sold_out(): void
    {
        $m = $this->store();
        $p = $this->passenger();
        $foreign = $this->store()->items[0];

        $this->order($p, $m, [['id' => $foreign->id, 'qty' => 1]])->assertStatus(409)->assertJsonPath('code', 'item_unavailable');
        $m->items[0]->update(['available' => false]);
        $this->order($p, $m, [['id' => $m->items[0]->id, 'qty' => 1]])->assertStatus(409)->assertJsonPath('code', 'item_unavailable');
        $m->update(['is_open' => false]);
        $this->order($p, $m, [['id' => $m->items[1]->id, 'qty' => 1]])->assertStatus(409)->assertJsonPath('code', 'merchant_closed');

        // Same Idempotency-Key never creates two orders.
        $m->update(['is_open' => true]);
        $key = Str::uuid()->toString();
        $body = ['merchant_id' => $m->id, 'lat' => $this->city()->map_center_lat, 'lng' => $this->city()->map_center_lng, 'items' => [['id' => $m->items[1]->id, 'qty' => 1]]];
        $this->actingAs($p)->withHeader('Idempotency-Key', $key)->postJson('/api/v1/passenger/food/orders', $body)->assertCreated();
        $this->actingAs($p)->withHeader('Idempotency-Key', $key)->postJson('/api/v1/passenger/food/orders', $body)->assertOk()->assertJsonPath('created', false);
        $this->assertEquals(1, FoodOrder::where('customer_id', $p->id)->count());

        // A customer may cancel while the store has not answered; nobody else's order is visible.
        $id = FoodOrder::where('customer_id', $p->id)->value('id');
        $this->actingAs($this->passenger())->getJson("/api/v1/passenger/food/orders/{$id}")->assertNotFound();
        $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/cancel")->assertOk()->assertJsonPath('order.status', 'cancelled');
    }

    public function test_rider_on_a_ride_cannot_claim_and_released_job_returns_to_board(): void
    {
        $m = $this->store();
        $p = $this->passenger();
        $id = $this->order($p, $m, [['id' => $m->items[0]->id, 'qty' => 1]])->json('order.id');
        $this->actingAs($m->owner)->postJson("/api/v1/merchant/orders/{$id}/accept")->assertOk();

        $busy = $this->driver();
        $this->book($this->passenger(), null, ['driver_code' => $busy->driver_code])->assertCreated();
        $this->actingAs($busy->user)->postJson("/api/v1/driver/deliveries/{$id}/claim")->assertStatus(409)->assertJsonPath('code', 'driver_busy');

        $free = $this->driver();
        $this->actingAs($free->user)->postJson("/api/v1/driver/deliveries/{$id}/claim")->assertOk();
        $this->actingAs($free->user)->postJson("/api/v1/driver/deliveries/{$id}/release")->assertOk();
        $this->assertNull(FoodOrder::locate($id)->driver_id);
        $this->actingAs($this->driver()->user)->postJson("/api/v1/driver/deliveries/{$id}/claim")->assertOk();
    }

    public function test_store_owner_signs_in_with_otp_and_manages_menu(): void
    {
        $m = $this->store();
        $this->postJson('/api/v1/auth/otp/request', ['phone' => $m->owner->phone, 'role' => 'merchant'])->assertOk();
        // A passenger number cannot open the Store app.
        $this->postJson('/api/v1/auth/otp/verify', ['phone' => $this->passenger()->phone, 'code' => '000000', 'role' => 'merchant'])->assertStatus(422);

        $this->actingAs($m->owner)->postJson('/api/v1/merchant/menu/items', ['name' => 'Halo-halo', 'price' => 85])->assertOk()->assertJsonPath('item.price', 85);
        $item = $m->items[0];
        $this->actingAs($m->owner)->patchJson("/api/v1/merchant/menu/items/{$item->id}", ['available' => false])->assertOk()->assertJsonPath('item.available', false);
        $this->actingAs($this->store()->owner)->patchJson("/api/v1/merchant/menu/items/{$item->id}", ['price' => 1])->assertNotFound();
        // Passengers and drivers cannot reach the Store API.
        $this->actingAs($this->passenger())->getJson('/api/v1/merchant/orders')->assertForbidden();
    }

    public function test_business_admin_is_separate_from_ctramo_and_city_admin(): void
    {
        $biz = $this->staff('commerce_admin');
        $c = $this->city();
        $this->actingAs($biz)->postJson('/api/v1/admin/merchants', ['name' => 'New Carinderia', 'category' => 'Filipino', 'address' => 'Market',
            'lat' => $c->map_center_lat, 'lng' => $c->map_center_lng, 'owner_name' => 'Ana Reyes', 'owner_phone' => '09201234567'])->assertCreated();
        $this->assertDatabaseHas('users', ['phone' => '09201234567', 'role' => 'merchant']);

        $ad = $this->actingAs($biz)->postJson('/api/v1/admin/ads', ['advertiser' => 'Shop', 'headline' => 'Sale today', 'placement' => 'all',
            'contract_amount' => 2500, 'paid' => true, 'link_url' => 'javascript:alert(1)'])->assertStatus(422);
        $id = $this->actingAs($biz)->postJson('/api/v1/admin/ads', ['advertiser' => 'Shop', 'headline' => 'Sale today', 'placement' => 'all',
            'contract_amount' => 2500, 'paid' => true, 'link_url' => 'https://example.com'])->assertCreated()->json('ad.id');

        // Not shown until the super admin approves the content.
        $this->getJson('/api/v1/ads?city='.$c->slug.'&placement=home')->assertOk()->assertJsonCount(0, 'ads');
        $this->actingAs($this->staff('super_admin'))->postJson("/api/v1/admin/ads/{$id}/review", ['decision' => 'approve'])->assertOk();

        // Public feed + counting.
        $this->getJson('/api/v1/ads?city='.$c->slug.'&placement=home')->assertOk()->assertJsonPath('ads.0.headline', 'Sale today');
        $this->postJson("/api/v1/ads/{$id}/event", ['type' => 'impression'])->assertNoContent();
        $this->postJson("/api/v1/ads/{$id}/event", ['type' => 'impression'])->assertNoContent();
        $this->postJson("/api/v1/ads/{$id}/event", ['type' => 'click'])->assertNoContent();
        $this->actingAs($biz)->getJson('/api/v1/admin/ads')->assertOk()->assertJsonPath('ads.0.impressions', 2)->assertJsonPath('ads.0.clicks', 1);
        // The price is the rate card's (only the super admin agrees another), so the business admin's 2500 was not taken.
        $this->assertNotEquals(2500, \App\Models\Ad::find($id)->contract_amount);
        $this->actingAs($this->staff('super_admin'))->postJson("/api/v1/admin/ads/{$id}", ['contract_amount' => 2500])->assertOk();
        $this->actingAs($biz)->getJson('/api/v1/admin/commerce/overview')->assertOk()->assertJsonPath('ads.revenue_paid', 2500);

        // The business admin sees no SOS or drivers; CTRAMO and the City Admin see no commerce.
        $this->actingAs($biz)->getJson('/api/v1/admin/sos')->assertForbidden();
        $this->actingAs($biz)->getJson('/api/v1/admin/drivers')->assertForbidden();
        foreach (['ctramo_admin', 'city_admin'] as $role) {
            $u = $this->staff($role);
            $this->actingAs($u)->getJson('/api/v1/admin/ads')->assertForbidden();
            $this->actingAs($u)->getJson('/api/v1/admin/merchants')->assertForbidden();
        }
    }

    public function test_far_stores_are_listed_but_flagged_and_search_matches_each_word(): void
    {
        $m = $this->store(['name' => 'Kan-anan ni Inday']);
        $p = $this->passenger();
        $c = $this->city();
        // ~33 km south of town (beyond the 25 km area): nothing delivers, but the store is still listed and searchable.
        $far = 'lat='.($c->map_center_lat - 0.3).'&lng='.$c->map_center_lng;
        $this->actingAs($p)->getJson("/api/v1/passenger/food/merchants?{$far}")->assertOk()
            ->assertJsonPath('merchants.0.id', $m->id)->assertJsonPath('merchants.0.deliverable', false);
        $this->actingAs($p)->getJson("/api/v1/passenger/food/merchants?{$far}&q=".urlencode('kan-an ni inday'))->assertOk()->assertJsonPath('merchants.0.id', $m->id);
        $this->actingAs($p)->getJson('/api/v1/passenger/food/merchants?q='.urlencode('adobo inday'))->assertOk()->assertJsonPath('merchants.0.id', $m->id);
        $this->actingAs($p)->getJson('/api/v1/passenger/food/merchants?q=pizza')->assertOk()->assertJsonCount(0, 'merchants');
        // Ordering from that far is refused with a clear reason.
        $this->order($p, $m, [['id' => $m->items[0]->id, 'qty' => 1]], ['lat' => $c->map_center_lat - 0.3])->assertStatus(422)->assertJsonPath('code', 'too_far');
    }

    public function test_owner_sets_servings_that_sell_out_and_come_back_and_adds_stall_photos(): void
    {
        \Illuminate\Support\Facades\Storage::fake('local');
        $m = $this->store();
        $adobo = $m->items->firstWhere('name', 'Adobo');
        $owner = $m->owner;
        $p = $this->passenger();

        // 3 servings today, refilled to 3 each morning.
        $this->actingAs($owner)->patchJson("/api/v1/merchant/menu/items/{$adobo->id}", ['daily_stock' => 3])->assertOk()->assertJsonPath('item.stock', 3);
        $this->order($p, $m, [['id' => $adobo->id, 'qty' => 4]])->assertStatus(409)->assertJsonPath('code', 'not_enough_stock');
        $id = $this->order($p, $m, [['id' => $adobo->id, 'qty' => 2]])->assertCreated()->json('order.id');
        $this->assertSame(1, $adobo->fresh()->stock);
        $this->actingAs($p)->getJson("/api/v1/passenger/food/merchants/{$m->id}")->assertOk()
            ->assertJsonPath('items.0.left', 1)->assertJsonMissingPath('items.0.daily_stock');
        $this->order($this->passenger(), $m, [['id' => $adobo->id, 'qty' => 1]])->assertCreated();
        $this->assertSame(0, $adobo->fresh()->stock);
        $this->actingAs($p)->getJson("/api/v1/passenger/food/merchants/{$m->id}")->assertJsonPath('items.0.available', false);
        $this->order($this->passenger(), $m, [['id' => $adobo->id, 'qty' => 1]])->assertStatus(409);

        // The store declines the first order: its 2 servings come back.
        $this->actingAs($owner)->postJson("/api/v1/merchant/orders/{$id}/reject", ['reason' => 'Out of gas'])->assertOk();
        $this->assertSame(2, $adobo->fresh()->stock);

        // Next day it refills to the daily amount.
        $adobo->forceFill(['stock_date' => today()->subDay()])->save();
        $this->assertSame(3, $adobo->fresh()->stockLeft());

        // Switched off by the owner = not orderable even with stock.
        $this->actingAs($owner)->patchJson("/api/v1/merchant/menu/items/{$adobo->id}", ['available' => false])->assertOk()->assertJsonPath('item.available', false);
        $this->order($p, $m, [['id' => $adobo->id, 'qty' => 1]])->assertStatus(409);

        // Stall photos: shown on the store page, removable, capped.
        $this->actingAs($owner)->post('/api/v1/merchant/photos', ['photo' => \Illuminate\Http\UploadedFile::fake()->image('stall.jpg'), 'caption' => 'Our counter'], ['Accept' => 'application/json'])
            ->assertOk()->assertJsonPath('merchant.photos.0.caption', 'Our counter');
        $photo = $m->photos()->first();
        $this->actingAs($p)->getJson("/api/v1/passenger/food/merchants/{$m->id}")->assertJsonPath('merchant.photos.0.id', $photo->id);
        $this->get('/api/v1/media/'.basename($photo->path))->assertOk();
        $this->actingAs($owner)->deleteJson("/api/v1/merchant/photos/{$photo->id}")->assertOk()->assertJsonCount(0, 'merchant.photos');
    }

    public function test_only_ctramo_registers_tricycle_drivers(): void
    {
        $this->actingAs($this->staff('ctramo_admin'))->getJson('/api/v1/admin/applications')->assertOk();
        $this->actingAs($this->staff('city_admin'))->getJson('/api/v1/admin/applications')->assertForbidden();
        $this->actingAs($this->staff('super_admin'))->getJson('/api/v1/admin/applications')->assertForbidden();
        $this->assertNotContains('applications.review', $this->staff('super_admin')->permissions());
    }
}
