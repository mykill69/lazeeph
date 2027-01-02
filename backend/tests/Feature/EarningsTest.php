<?php

namespace Tests\Feature;

use App\Models\FoodOrder;
use App\Models\LedgerEntry;
use App\Models\Merchant;
use App\Models\Promo;
use App\Models\Rider;
use App\Models\Statement;
use App\Models\User;
use App\Services\EarningsService;
use App\Services\FoodService;
use Carbon\CarbonImmutable;
use Illuminate\Support\Str;
use Tests\TestCase;

/** LazeePH's earnings: fees recorded at delivery, weekly statements, pausing unpaid accounts, and who can see what. */
class EarningsTest extends TestCase
{
    private function store(): Merchant
    {
        $c = $this->city();
        $owner = User::create(['phone' => '0920'.random_int(1000000, 9999999), 'name' => 'Owner', 'role' => 'merchant', 'city_id' => $c->id]);
        return Merchant::create(['city_id' => $c->id, 'owner_id' => $owner->id, 'name' => 'Test Eatery', 'slug' => 'test-'.Str::random(6), 'is_open' => true,
            'category' => 'Filipino', 'address' => 'Plaza', 'lat' => $c->map_center_lat, 'lng' => $c->map_center_lng, 'prep_minutes' => 15]);
    }

    private function rider(): Rider
    {
        $c = $this->city();
        $u = User::create(['phone' => '0921'.random_int(1000000, 9999999), 'name' => 'Rider '.Str::random(4), 'role' => 'rider', 'city_id' => $c->id]);
        return Rider::create(['city_id' => $c->id, 'user_id' => $u->id, 'status' => 'active', 'rider_code' => 'T-R'.random_int(10000, 99999),
            'vehicle_type' => 'motorcycle', 'id_type' => 'Postal ID', 'id_number' => 'X-1', 'is_online' => true])->load('user');
    }

    /** An order on its way, then delivered through the real status change. */
    private function deliver(Rider $r, array $o): FoodOrder
    {
        $c = $this->city();
        $order = FoodOrder::classFor($o['type'] ?? 'pabakal')::create($o + ['reference' => 'T-'.Str::random(8), 'type' => 'pabakal', 'city_id' => $c->id, 'customer_id' => $this->passenger()->id,
            'rider_id' => $r->id, 'active_rider_id' => $r->id, 'status' => 'picked_up', 'store_name' => 'Stall', 'store_lat' => $c->map_center_lat, 'store_lng' => $c->map_center_lng,
            'subtotal' => 0, 'delivery_fee' => 40, 'total' => 40, 'items_count' => 1, 'deliver_lat' => $c->map_center_lat, 'deliver_lng' => $c->map_center_lng,
            'idempotency_key' => Str::random(20)]);
        return app(FoodService::class)->transition($order, 'delivered', $r->user, 'rider');
    }

    public function test_delivery_records_commission_and_job_fee_with_promos_taken_off_first(): void
    {
        $c = $this->city();
        $r = $this->rider();
        $m = $this->store();
        $promo = Promo::create(['city_id' => $c->id, 'kind' => 'code', 'merchant_id' => $m->id, 'code' => 'KAON20', 'title' => 'Less 20',
            'discount_type' => 'fixed', 'value' => 20, 'min_order' => 0, 'per_user' => 1]);

        // Store order: ₱300 of food, the store's own ₱20 promo, ₱40 delivery.
        $o = $this->deliver($r, ['type' => 'store', 'merchant_id' => $m->id, 'store_name' => null, 'subtotal' => 300, 'discount' => 20, 'promo_id' => $promo->id, 'total' => 320]);
        $com = LedgerEntry::where('food_order_id', $o->id)->where('kind', 'store_commission')->firstOrFail();
        $this->assertSame(['merchant', $m->id, 280.0, 28.0], [$com->payer_type, $com->payer_id, $com->base, $com->amount]);
        $job = LedgerEntry::where('food_order_id', $o->id)->where('kind', 'job_fee')->firstOrFail();
        $this->assertSame(['rider', $r->id, 40.0, 5.0], [$job->payer_type, $job->payer_id, $job->base, $job->amount]);

        // A Kaon job with a tiny fee: LazeePH never takes more than the rider earned.
        $solo = $this->rider();
        $p = $this->deliver($solo, ['type' => 'store', 'delivery_fee' => 2, 'total' => 2]);
        $e = LedgerEntry::where('food_order_id', $p->id)->sole();
        $this->assertSame(['rider', $solo->id, 2.0], [$e->payer_type, $e->payer_id, $e->amount]);

        // Pabakal and Padala pay a share of the fee (Kaon above: flat ₱5).
        $cut = fn ($o) => [LedgerEntry::where('food_order_id', $o->id)->sole()->rate, LedgerEntry::where('food_order_id', $o->id)->sole()->amount];
        $this->assertSame([10.0, 5.0], $cut($this->deliver($r, ['delivery_fee' => 45, 'total' => 45])), 'one store in town: a flat ₱5, not 10% = ₱4.50');
        $this->assertSame([10.0, 6.5], $cut($this->deliver($r, ['delivery_fee' => 65, 'total' => 65])), 'farther: 10% once that is over ₱5');
        $this->assertSame([10.0, 3.0], $cut($this->deliver($r, ['delivery_fee' => 3, 'total' => 3])), 'never more than the fee itself');
        // More stores: 15% of the fare plus ONE ₱15 store fee, however many stores (₱45 + ₱15 = ₱60 → ₱9).
        $stores = fn (int $n) => array_map(fn ($i) => ['key' => "s{$i}", 'name' => "Store {$i}", 'lat' => 0, 'lng' => 0, 'status' => 'ok'], range(1, $n));
        $this->assertSame([15.0, 9.0], $cut($this->deliver($r, ['delivery_fee' => 60, 'extra_store_fee' => 15, 'extra_stores' => $stores(1)])));
        $this->assertSame([15.0, 9.0], $cut($this->deliver($r, ['delivery_fee' => 90, 'extra_store_fee' => 45, 'extra_stores' => $stores(3)])));
        // Far away (CPSU Main, Camingawan: about ₱205): never more than ₱20.
        $this->assertSame([10.0, 20.0], $cut($this->deliver($r, ['delivery_fee' => 205, 'total' => 205])));
        // Padala: 10% of the fee, capped by size (₱10 / ₱15 / ₱20).
        $this->assertSame([10.0, 4.5], $cut($this->deliver($r, ['type' => 'padala', 'parcel_size' => 'small', 'delivery_fee' => 45])));
        $this->assertSame([10.0, 10.0], $cut($this->deliver($r, ['type' => 'padala', 'parcel_size' => 'small', 'delivery_fee' => 205])));
        $this->assertSame([10.0, 15.0], $cut($this->deliver($r, ['type' => 'padala', 'parcel_size' => 'medium', 'delivery_fee' => 220])));
        $this->assertSame([10.0, 20.0], $cut($this->deliver($r, ['type' => 'padala', 'parcel_size' => 'large', 'delivery_fee' => 235])));

        // Recording twice never double-charges.
        app(EarningsService::class)->record($o->fresh());
        $this->assertSame(2, LedgerEntry::where('food_order_id', $o->id)->count());

        // A rate change applies from now on; old entries keep their rate.
        $c->update(['settings' => ['earnings' => ['store_commission_pct' => 5]]]);
        $this->assertEquals(28.0, $com->fresh()->amount);
    }

    public function test_weekly_statement_reminder_pause_and_payment(): void
    {
        $c = $this->city();
        $r = $this->rider();
        $m = $this->store();
        $this->travelTo(CarbonImmutable::parse('2026-12-02 10:00')); // a Wednesday
        $this->deliver($r, ['type' => 'store', 'merchant_id' => $m->id, 'store_name' => null, 'subtotal' => 200, 'total' => 240]);
        $this->deliver($r, ['delivery_fee' => 50, 'total' => 50]);

        $svc = app(EarningsService::class);
        $this->assertSame(0, $svc->bill(), 'the week is not over yet');
        $this->travelTo(CarbonImmutable::parse('2026-12-07 00:30')); // Monday
        $this->assertSame(2, $svc->bill());
        $this->assertSame(0, $svc->bill(), 'billing twice makes nothing new');
        $this->assertSame('2026-12-02', LedgerEntry::first()->earned_at->toDateString(), 'billing keeps the delivery date');
        $gs = Statement::where('payer_type', 'rider')->sole();
        $this->assertSame([2, 10.0, 90.0, '2026-12-13'], [$gs->jobs, $gs->amount_due, $gs->gross, $gs->due_on->toDateString()]);
        $this->assertSame(20.0, Statement::where('payer_type', 'merchant')->sole()->amount_due);
        $this->assertDatabaseHas('app_notifications', ['user_id' => $r->user_id, 'type' => 'billing.statement']);
        $this->assertDatabaseHas('app_notifications', ['user_id' => $m->owner_id, 'type' => 'billing.statement']);

        // Reminder two days before the due date, then paused once overdue.
        $this->travelTo(CarbonImmutable::parse('2026-12-11 09:00'));
        $this->assertSame(2, $svc->enforce()['reminded']);
        $this->travelTo(CarbonImmutable::parse('2026-12-14 00:30'));
        $this->assertSame(2, $svc->enforce()['paused']);
        $this->assertFalse($m->fresh()->accepting(), 'a paused store takes no orders');
        $this->assertTrue(EarningsService::riderOnHold($r->fresh()));
        $c2 = $this->city();
        $order = \App\Models\PasugoOrder::create(['reference' => 'T-'.Str::random(8), 'type' => 'pabakal', 'city_id' => $c2->id, 'customer_id' => $this->passenger()->id, 'status' => 'placed',
            'store_name' => 'Stall', 'store_lat' => $c2->map_center_lat, 'store_lng' => $c2->map_center_lng, 'subtotal' => 0, 'delivery_fee' => 30, 'total' => 30, 'items_count' => 1,
            'deliver_lat' => $c2->map_center_lat, 'deliver_lng' => $c2->map_center_lng, 'idempotency_key' => Str::random(20)]);
        $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$order->id}/claim")->assertForbidden()->assertJsonPath('code', 'billing_hold');

        // The rider sees the bill as overdue; the Business admin records the payment and the rider is released.
        $this->actingAs($r->user)->getJson('/api/v1/rider/earnings')->assertOk()
            ->assertJsonPath('on_hold', true)->assertJsonPath('owing', 10)->assertJsonPath('statements.0.status', 'overdue');
        $biz = $this->staff('commerce_admin');
        $this->actingAs($biz)->postJson("/api/v1/admin/billing/statements/{$gs->id}/settle", ['action' => 'paid'])->assertStatus(422); // needs a receipt number
        $this->actingAs($biz)->postJson("/api/v1/admin/billing/statements/{$gs->id}/settle", ['action' => 'paid', 'payment_ref' => 'OR-1001'])
            ->assertOk()->assertJsonPath('statement.status', 'paid')->assertJsonPath('statement.settled_by', $biz->name);
        $this->actingAs($biz)->postJson("/api/v1/admin/billing/statements/{$gs->id}/settle", ['action' => 'paid', 'payment_ref' => 'OR-1001'])->assertStatus(409);
        $this->assertNull($r->fresh()->billing_hold_at);
        $this->assertFalse(EarningsService::riderOnHold($r->fresh()));
        $this->assertNotNull($m->fresh()->billing_hold_at, 'the store has not paid yet');
        $this->actingAs($biz)->getJson('/api/v1/admin/billing/summary')->assertOk()->assertJsonPath('overdue', 20)->assertJsonPath('paused.stores', 1)->assertJsonPath('paused.riders', 0);
        $this->actingAs($biz)->getJson('/api/v1/admin/billing/statements?status=overdue')->assertOk()->assertJsonCount(1, 'data');
    }

    public function test_each_party_sees_only_its_own_ledger_and_only_super_admin_sets_rates(): void
    {
        $c = $this->city();
        [$a, $b] = [$this->rider(), $this->rider()];
        $m = $this->store();
        $this->deliver($a, ['type' => 'store', 'merchant_id' => $m->id, 'store_name' => null, 'subtotal' => 100, 'total' => 140]);
        $this->deliver($b, ['delivery_fee' => 60, 'total' => 60]);

        $g = $this->actingAs($a->user)->getJson('/api/v1/rider/earnings')->assertOk()
            ->assertJsonPath('this_week.jobs', 1)->assertJsonPath('this_week.earned', 40)->assertJsonPath('this_week.fees', 5)->assertJsonPath('this_week.kept', 35)
            ->assertJsonPath('entries.data.0.rider.id', $a->id)->assertJsonPath('rates.job_fee', 5)->assertJsonMissingPath('group')->json();
        $this->assertStringNotContainsString('customer', json_encode($g['entries']));
        $this->actingAs($a->user)->get('/api/v1/rider/earnings?format=csv')->assertOk()->assertHeader('content-type', 'text/csv; charset=UTF-8');
        $this->actingAs($a->user)->getJson('/api/v1/admin/billing/statements')->assertForbidden();

        $this->actingAs($m->owner)->getJson('/api/v1/merchant/billing')->assertOk()->assertJsonPath('totals.earned', 100)->assertJsonPath('totals.fees', 10)->assertJsonCount(1, 'entries.data');
        $this->actingAs($b->user)->getJson('/api/v1/rider/earnings')->assertOk()->assertJsonPath('totals.earned', 60)->assertJsonPath('totals.fees', 6)
            ->assertJsonPath('on_hold', false)->assertJsonCount(1, 'entries.data');

        // Rates: the Business admin reads them, only the super admin changes them, and the City Administrator can't sneak them in through city settings.
        $rates = ['city_id' => $c->id, 'enabled' => true, 'store_commission_pct' => 8, 'job_fee' => 4, 'job_fee_pabakal' => 2, 'job_fee_padala' => 6, 'due_days' => 5, 'pause_when_overdue' => true, 'pay_note' => 'Pay at the office.'];
        $this->actingAs($this->staff('commerce_admin'))->getJson('/api/v1/admin/billing/rates')->assertOk()->assertJsonPath('can_edit', false);
        $this->actingAs($this->staff('commerce_admin'))->putJson('/api/v1/admin/billing/rates', $rates)->assertForbidden();
        $this->actingAs($this->staff('super_admin'))->putJson('/api/v1/admin/billing/rates', $rates)->assertOk()->assertJsonPath('rates.store_commission_pct', 8)->assertJsonPath('rates.job_fee', 4);
        $this->actingAs($this->staff('super_admin'))->putJson('/api/v1/admin/billing/rates', ['store_commission_pct' => 90] + $rates)->assertStatus(422);
        $this->actingAs($this->staff('city_admin'))->patchJson("/api/v1/admin/cities/{$c->id}", ['settings' => ['earnings' => ['job_fee' => 0], 'food' => ['store_types' => ['pharmacy']]]])->assertOk();
        $this->assertEquals(4, \App\Services\Rates::at($c->fresh())['job_fee']);
        $this->assertEquals(5, $c->fresh()->setting('earnings.job_fee'), 'the starting rate in city settings is never written over');
        $this->assertSame(['food'], $c->fresh()->storeTypes());
    }

    public function test_grocery_and_pharmacy_are_paused_for_customers(): void
    {
        $c = $this->city();
        $pharm = $this->store();
        $pharm->update(['store_type' => 'pharmacy']);
        $p = $this->passenger();
        $this->getJson('/api/v1/config?city='.$c->slug)->assertJsonPath('city.store_types', ['food']);
        $list = $this->actingAs($p)->getJson('/api/v1/passenger/food/merchants?type=pharmacy')->assertOk()->assertJsonPath('type', 'food')->json();
        $this->assertNotContains($pharm->id, collect($list['merchants'])->pluck('id'));
        $this->actingAs($p)->getJson("/api/v1/passenger/food/merchants/{$pharm->id}")->assertNotFound();

        $c->update(['settings' => ['food' => ['store_types' => ['food', 'pharmacy']]]]);
        $p = $p->fresh();
        $this->actingAs($p)->getJson("/api/v1/passenger/food/merchants/{$pharm->id}")->assertOk();
    }
}
