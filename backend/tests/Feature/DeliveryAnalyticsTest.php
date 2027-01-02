<?php

namespace Tests\Feature;

use App\Models\FoodOrder;
use App\Models\Rider;
use App\Models\User;
use Illuminate\Support\Str;
use Tests\TestCase;

class DeliveryAnalyticsTest extends TestCase
{
    private function rider(): Rider
    {
        $c = $this->city();
        $u = User::create(['phone' => '0921'.random_int(1000000, 9999999), 'name' => 'Rider '.Str::random(4), 'role' => 'rider', 'city_id' => $c->id]);
        return Rider::create(['city_id' => $c->id, 'user_id' => $u->id, 'status' => 'active', 'rider_code' => 'T-R'.random_int(10000, 99999),
            'vehicle_type' => 'motorcycle', 'id_type' => 'Postal ID', 'id_number' => 'X-1']);
    }

    private function job(Rider $r, float $fee, float $goods, string $status = 'delivered', int $daysAgo = 1): FoodOrder
    {
        $c = $this->city();
        $at = now()->subDays($daysAgo);
        return \App\Models\PasugoOrder::create(['reference' => 'T-'.Str::random(8), 'type' => 'pabakal', 'city_id' => $c->id, 'customer_id' => $this->passenger()->id,
            'rider_id' => $r->id, 'status' => $status, 'store_name' => 'Stall', 'store_lat' => $c->map_center_lat, 'store_lng' => $c->map_center_lng,
            'subtotal' => $goods, 'items_total' => $goods, 'delivery_fee' => $fee, 'total' => $goods + $fee, 'items_count' => 1,
            'deliver_lat' => $c->map_center_lat, 'deliver_lng' => $c->map_center_lng, 'idempotency_key' => Str::random(20),
            'driver_assigned_at' => $at->copy()->subMinutes(30), 'delivered_at' => $status === 'delivered' ? $at : null,
            'cancelled_at' => $status === 'cancelled' ? $at : null]);
    }

    public function test_lazee_staff_sees_every_rider_and_their_jobs_but_business_admin_does_not(): void
    {
        [$a, $b] = [$this->rider(), $this->rider()];
        $this->job($a, 50, 200);
        $this->job($a, 70, 300, 'delivered', 3);
        $this->job($a, 40, 100, 'cancelled');
        $this->job($b, 90, 500);
        $this->job($a, 60, 100, 'delivered', 90); // outside the default 30 days

        $this->actingAs($this->staff('commerce_admin'))->getJson('/api/v1/admin/delivery/riders')->assertForbidden();   // riders are LazeePH's, not the business admin's
        $biz = $this->staff('lazee_staff');
        $all = $this->actingAs($biz)->getJson('/api/v1/admin/delivery/summary')->assertOk()->assertJsonMissingPath('groups')->json();
        $this->assertSame(3, $all['totals']['jobs']);
        $this->assertEquals(210, $all['totals']['fees']);
        $this->assertEquals(1000, $all['totals']['goods']);
        $this->assertSame(1, $all['totals']['cancelled']);
        $this->assertEquals(210, collect($all['series'])->sum('fees'));
        $this->actingAs($biz)->getJson('/api/v1/admin/delivery/summary?from=2020-01-01&by=month')->assertOk()->assertJsonPath('range.by', 'month');

        $riders = $this->actingAs($biz)->getJson('/api/v1/admin/delivery/riders')->assertOk()->assertJsonCount(2, 'riders')->json('riders');
        $this->assertSame($a->id, $riders[0]['id']);   // ranked by fees: 120 vs 90
        $this->assertArrayNotHasKey('group', $riders[0]);
        $t = $this->actingAs($biz)->getJson("/api/v1/admin/delivery/riders/{$a->id}")->assertOk()->assertJsonCount(3, 'transactions.data')->json();
        $this->assertStringNotContainsString('customer', json_encode($t['transactions']['data']));
        $this->actingAs($biz)->get("/api/v1/admin/delivery/riders/{$a->id}?format=csv")->assertOk()->assertHeader('content-type', 'text/csv; charset=UTF-8');

        // CTRAMO has no access to delivery money.
        $this->actingAs($this->staff('ctramo_admin'))->getJson('/api/v1/admin/delivery/summary')->assertForbidden();
    }

    public function test_universal_dashboard_is_super_admin_only_and_counts_every_service(): void
    {
        $r = $this->rider();
        $this->job($r, 60, 300);
        $this->job($r, 40, 100, 'delivered', 3);

        $super = $this->staff('super_admin');
        $res = $this->actingAs($super)->getJson('/api/v1/admin/platform?city_id='.$this->city()->id)->assertOk();
        $res->assertJsonPath('period.orders_delivered', 2)->assertJsonPath('period.courier_fees', 100)->assertJsonPath('period.gmv', 400)
            ->assertJsonMissingPath('top_groups')->assertJsonPath('people.riders', 1);
        $this->actingAs($super)->getJson('/api/v1/admin/platform?by=month')->assertOk()->assertJsonStructure(['series' => [['key', 'label', 'trips', 'orders']], 'cities']);

        foreach (['commerce_admin', 'city_admin', 'ctramo_admin'] as $role) {
            $this->actingAs($this->staff($role))->getJson('/api/v1/admin/platform')->assertForbidden();
        }
    }
}
