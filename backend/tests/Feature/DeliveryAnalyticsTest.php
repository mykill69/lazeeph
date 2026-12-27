<?php

namespace Tests\Feature;

use App\Models\FoodOrder;
use App\Models\Rider;
use App\Models\RiderGroup;
use App\Models\User;
use Illuminate\Support\Str;
use Tests\TestCase;

class DeliveryAnalyticsTest extends TestCase
{
    private function rider(RiderGroup $g): Rider
    {
        $c = $this->city();
        $u = User::create(['phone' => '0921'.random_int(1000000, 9999999), 'name' => 'Rider '.Str::random(4), 'role' => 'rider', 'city_id' => $c->id]);
        return Rider::create(['city_id' => $c->id, 'user_id' => $u->id, 'rider_group_id' => $g->id, 'status' => 'active', 'rider_code' => 'T-R'.random_int(10000, 99999),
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

    public function test_group_in_charge_sees_only_their_group_and_business_admin_sees_all(): void
    {
        $c = $this->city();
        [$pasugo, $kfd] = [RiderGroup::create(['city_id' => $c->id, 'name' => 'Pasugo']), RiderGroup::create(['city_id' => $c->id, 'name' => 'KFD'])];
        [$a, $b] = [$this->rider($pasugo), $this->rider($kfd)];
        $this->job($a, 50, 200);
        $this->job($a, 70, 300, 'delivered', 3);
        $this->job($a, 40, 100, 'cancelled');
        $this->job($b, 90, 500);
        $this->job($a, 60, 100, 'delivered', 90); // outside the default 30 days

        // The Business admin creates the Pasugo in-charge.
        $biz = $this->staff('commerce_admin');
        $this->actingAs($biz)->postJson("/api/v1/admin/rider-groups/{$pasugo->id}/admins", ['name' => 'Pasugo Head', 'email' => 'head@pasugo.test', 'password' => 'Weak'])->assertStatus(422);
        $id = $this->actingAs($biz)->postJson("/api/v1/admin/rider-groups/{$pasugo->id}/admins", ['name' => 'Pasugo Head', 'email' => 'head@pasugo.test', 'password' => 'Str0ng!Passw0rd'])
            ->assertCreated()->json('admin.id');
        $head = User::find($id);
        $this->assertSame('group_admin', $head->role);

        // In-charge: own group only, even when asking for another group.
        $s = $this->actingAs($head)->getJson("/api/v1/admin/delivery/summary?group={$kfd->id}")->assertOk()
            ->assertJsonPath('scope.locked', true)->assertJsonPath('scope.group.name', 'Pasugo')->json();
        $this->assertSame(2, $s['totals']['jobs']);
        $this->assertEquals(120, $s['totals']['fees']);
        $this->assertEquals(500, $s['totals']['goods']);
        $this->assertSame(1, $s['totals']['cancelled']);
        $this->assertSame([], $s['groups']);
        $this->assertEquals(120, collect($s['series'])->sum('fees'));
        $this->actingAs($head)->getJson('/api/v1/admin/delivery/riders')->assertOk()->assertJsonCount(1, 'riders')->assertJsonPath('riders.0.id', $a->id);
        $this->actingAs($head)->getJson("/api/v1/admin/delivery/riders/{$b->id}")->assertNotFound();
        $t = $this->actingAs($head)->getJson("/api/v1/admin/delivery/riders/{$a->id}")->assertOk()->assertJsonCount(3, 'transactions.data')->json();
        $this->assertStringNotContainsString('customer', json_encode($t['transactions']['data']));
        $this->actingAs($head)->get("/api/v1/admin/delivery/riders/{$a->id}?format=csv")->assertOk()->assertHeader('content-type', 'text/csv; charset=UTF-8');

        // In-charge cannot use the Business admin's tools or anything CTRAMO.
        $this->actingAs($head)->getJson('/api/v1/admin/riders')->assertForbidden();
        $this->actingAs($head)->getJson('/api/v1/admin/food-orders')->assertForbidden();
        $this->actingAs($head)->getJson('/api/v1/admin/drivers')->assertForbidden();

        // Business admin: everything, with a per-group breakdown and an optional group filter.
        $all = $this->actingAs($biz)->getJson('/api/v1/admin/delivery/summary')->assertOk()->json();
        $this->assertSame(3, $all['totals']['jobs']);
        $this->assertEquals(210, $all['totals']['fees']);
        $this->assertSame('Pasugo', $all['groups'][0]['name']); // ranked by fees: 120 vs 90
        $this->actingAs($biz)->getJson("/api/v1/admin/delivery/summary?group={$kfd->id}")->assertJsonPath('totals.jobs', 1);
        $this->actingAs($biz)->getJson('/api/v1/admin/delivery/summary?from=2020-01-01&by=month')->assertOk()->assertJsonPath('range.by', 'month');

        // CTRAMO has no access to delivery money.
        $this->actingAs($this->staff('ctramo_admin'))->getJson('/api/v1/admin/delivery/summary')->assertForbidden();

        // Suspending the in-charge locks them out.
        $this->actingAs($biz)->patchJson("/api/v1/admin/rider-groups/{$pasugo->id}/admins/{$head->id}", ['status' => 'suspended'])->assertOk();
        $this->actingAs($head->fresh())->getJson('/api/v1/admin/delivery/summary')->assertForbidden();
    }

    public function test_universal_dashboard_is_super_admin_only_and_counts_every_service(): void
    {
        $g = RiderGroup::create(['city_id' => $this->city()->id, 'name' => 'Pasugo', 'color' => '#DC2626', 'status' => 'active']);
        $r = $this->rider($g);
        $this->job($r, 60, 300);
        $this->job($r, 40, 100, 'delivered', 3);

        $super = $this->staff('super_admin');
        $res = $this->actingAs($super)->getJson('/api/v1/admin/platform?city_id='.$this->city()->id)->assertOk();
        $res->assertJsonPath('period.orders_delivered', 2)->assertJsonPath('period.courier_fees', 100)->assertJsonPath('period.gmv', 400)
            ->assertJsonPath('top_groups.0.name', 'Pasugo')->assertJsonPath('people.riders', 1);
        $this->actingAs($super)->getJson('/api/v1/admin/platform?by=month')->assertOk()->assertJsonStructure(['series' => [['key', 'label', 'trips', 'orders']], 'cities']);

        foreach (['commerce_admin', 'city_admin', 'ctramo_admin', 'group_admin'] as $role) {
            $this->actingAs($this->staff($role))->getJson('/api/v1/admin/platform')->assertForbidden();
        }
    }
}
