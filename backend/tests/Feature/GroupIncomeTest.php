<?php

namespace Tests\Feature;

use App\Models\FoodOrder;
use App\Models\GroupShare;
use App\Models\Rider;
use App\Models\RiderGroup;
use App\Models\User;
use App\Services\FoodService;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Rider group income, cash only: the group's share of each job, cash handed over by riders, and balances. */
class GroupIncomeTest extends TestCase
{
    private function rider(?RiderGroup $g): Rider
    {
        $c = $this->city();
        $u = User::create(['phone' => '0921'.random_int(1000000, 9999999), 'name' => 'Rider '.Str::random(4), 'role' => 'rider', 'city_id' => $c->id]);
        return Rider::create(['city_id' => $c->id, 'user_id' => $u->id, 'rider_group_id' => $g?->id, 'status' => 'active', 'rider_code' => 'T-R'.random_int(10000, 99999),
            'vehicle_type' => 'motorcycle', 'id_type' => 'Postal ID', 'id_number' => 'X-1', 'is_online' => true])->load('user');
    }

    private function deliver(Rider $r, float $fee, array $extra = []): FoodOrder
    {
        $c = $this->city();
        $o = FoodOrder::classFor('pabakal')::create(['reference' => 'T-'.Str::random(8), 'type' => 'pabakal', 'city_id' => $c->id, 'customer_id' => $this->passenger()->id,
            'rider_id' => $r->id, 'active_rider_id' => $r->id, 'status' => 'picked_up', 'store_name' => 'Stall', 'store_lat' => $c->map_center_lat, 'store_lng' => $c->map_center_lng,
            'subtotal' => 0, 'delivery_fee' => $fee, 'total' => $fee, 'items_count' => 1, 'deliver_lat' => $c->map_center_lat, 'deliver_lng' => $c->map_center_lng,
            'idempotency_key' => Str::random(20)] + $extra);
        return app(FoodService::class)->transition($o, 'delivered', $r->user, 'rider');
    }

    public function test_group_share_is_recorded_and_riders_hand_over_cash(): void
    {
        $c = $this->city();
        $g = RiderGroup::create(['city_id' => $c->id, 'name' => 'Pasugo']);
        $owner = $this->staff('group_admin');
        $owner->update(['rider_group_id' => $g->id]);
        $a = $this->rider($g);

        // No share set yet: the group takes nothing.
        $this->deliver($a, 40);
        $this->assertSame(0, GroupShare::count());

        // ₱10 per job; never more than the rider earned.
        $this->actingAs($owner)->putJson('/api/v1/admin/my-group/share', ['share_type' => 'fixed', 'share_value' => 10])->assertOk();
        $this->deliver($a, 40);
        $this->deliver($a, 6);
        // 20% of the fee.
        $this->actingAs($owner)->putJson('/api/v1/admin/my-group/share', ['share_type' => 'percent', 'share_value' => 20])->assertOk();
        $o = $this->deliver($a, 50);
        $this->assertEquals([10, 6, 10], GroupShare::orderBy('id')->pluck('amount')->map(fn ($x) => (float) $x)->all());
        // Recording the same job again never counts twice.
        app(\App\Services\EarningsService::class)->record($o->fresh());
        $this->assertSame(3, GroupShare::count());

        // Limits on the share.
        $this->actingAs($owner)->putJson('/api/v1/admin/my-group/share', ['share_type' => 'percent', 'share_value' => 80])->assertStatus(422);

        // The owner's page: 3 jobs with a share (₱26); LazeePH charged ₱2.50 on all 4 delivered Pabakal jobs, so the group nets ₱16.
        $d = $this->actingAs($owner)->getJson('/api/v1/admin/my-group/income')->assertOk()->json();
        $this->assertSame([3, 26.0], [$d['totals']['jobs'], (float) $d['totals']['share']]);
        $this->assertEquals([10.0, 16.0], [$d['totals']['klik_fees'], $d['totals']['net']]);
        $this->assertSame([$a->id, 26.0], [$d['riders'][0]['id'], (float) $d['riders'][0]['balance']]);

        // Cash received: not more than owed, then the balance goes down; a mistake is voided.
        $this->actingAs($owner)->postJson('/api/v1/admin/my-group/remittances', ['rider_id' => $a->id, 'amount' => 30])->assertStatus(422);
        $rem = $this->actingAs($owner)->postJson('/api/v1/admin/my-group/remittances', ['rider_id' => $a->id, 'amount' => 20, 'receipt_no' => 'OR-001'])
            ->assertCreated()->assertJsonPath('balance', 6)->json('remittance');
        $this->actingAs($a->user)->getJson('/api/v1/rider/earnings')->assertOk()
            ->assertJsonPath('group_share.owed', 6)->assertJsonPath('group_share.share_type', 'percent')->assertJsonPath('group_share.remittances.0.receipt_no', 'OR-001');
        $this->actingAs($owner)->postJson("/api/v1/admin/my-group/remittances/{$rem['id']}/void", ['reason' => 'Wrong rider'])->assertOk()->assertJsonPath('remittance.voided', true);
        $this->actingAs($owner)->getJson('/api/v1/admin/my-group/income')->assertJsonPath('riders.0.balance', 26);
    }

    public function test_income_by_day_week_month_year_with_extra_store_fees(): void
    {
        $c = $this->city();
        $g = RiderGroup::create(['city_id' => $c->id, 'name' => 'Pasugo']);
        $owner = $this->staff('group_admin');
        $owner->update(['rider_group_id' => $g->id]);
        $a = $this->rider($g);
        // ₱10 per job plus ₱5 for each extra store.
        $this->actingAs($owner)->putJson('/api/v1/admin/my-group/share', ['share_type' => 'fixed', 'share_value' => 10, 'share_extra' => 5])
            ->assertOk()->assertJsonPath('share_extra', 5);
        $this->actingAs($owner)->putJson('/api/v1/admin/my-group/share', ['share_type' => 'fixed', 'share_value' => 10, 'share_extra' => 50])->assertStatus(422);

        // Two jobs today: a plain ₱45 one, and a ₱85 one with two extra stores (₱40 of it from the stores).
        $this->deliver($a, 45);
        $two = [['key' => 's1', 'name' => 'McDo', 'lat' => 1, 'lng' => 1], ['key' => 's2', 'name' => 'Drug', 'lat' => 1, 'lng' => 1]];
        $this->deliver($a, 85, ['extra_stores' => $two, 'extra_store_fee' => 40]);
        // One job last month.
        $this->travel(-40)->days();
        $this->deliver($a, 50);
        $this->travelBack();

        $day = $this->actingAs($owner)->getJson('/api/v1/admin/my-group/income/report?by=day')->assertOk()->json('rows');
        $this->assertCount(14, $day);
        $this->assertSame(now()->toDateString(), $day[0]['start']);
        $this->assertEquals([2, 130, 40, 30], [$day[0]['jobs'], $day[0]['fees'], $day[0]['extra_fees'], $day[0]['share']]);   // 10 + (10 + 5 × 2)
        $this->assertEquals(0, $day[1]['jobs']);

        $month = $this->actingAs($owner)->getJson('/api/v1/admin/my-group/income/report?by=month')->assertOk()->json('rows');
        $this->assertEquals([2, 30], [$month[0]['jobs'], $month[0]['share']]);
        $this->assertEquals(1, collect($month)->firstWhere('start', now()->subDays(40)->startOfMonth()->toDateString())['jobs']);
        $year = $this->actingAs($owner)->getJson('/api/v1/admin/my-group/income/report?by=year')->assertOk()->json('rows');
        $this->assertCount(5, $year);
        $this->assertEquals(3, $year[0]['jobs'] + (now()->subDays(40)->year < now()->year ? $year[1]['jobs'] : 0));
        $this->actingAs($owner)->getJson('/api/v1/admin/my-group/income/report?by=week')->assertOk()->assertJsonCount(12, 'rows');
        $this->actingAs($owner)->getJson('/api/v1/admin/my-group/income/report?by=hour')->assertStatus(422);
        $this->actingAs($owner)->getJson('/api/v1/admin/my-group/income')->assertOk()->assertJsonPath('today.jobs', 2)->assertJsonPath('today.extra_fees', 40);
    }

    public function test_owners_only_touch_their_own_group(): void
    {
        $c = $this->city();
        [$mine, $other] = [RiderGroup::create(['city_id' => $c->id, 'name' => 'Pasugo', 'share_value' => 10]), RiderGroup::create(['city_id' => $c->id, 'name' => 'KFD', 'share_value' => 10])];
        $owner = $this->staff('group_admin');
        $owner->update(['rider_group_id' => $mine->id]);
        $theirs = $this->rider($other);
        $this->deliver($theirs, 40);

        $this->actingAs($owner)->postJson('/api/v1/admin/my-group/remittances', ['rider_id' => $theirs->id, 'amount' => 10])->assertNotFound();
        $this->actingAs($owner)->getJson('/api/v1/admin/my-group/income')->assertOk()->assertJsonCount(0, 'riders')->assertJsonPath('totals.jobs', 0);
        $this->actingAs($theirs->user)->putJson('/api/v1/admin/my-group/share', ['share_type' => 'fixed', 'share_value' => 0])->assertForbidden();
        $this->actingAs($this->staff('commerce_admin'))->postJson('/api/v1/admin/my-group/remittances', ['rider_id' => $theirs->id, 'amount' => 10])->assertForbidden();
    }
}
