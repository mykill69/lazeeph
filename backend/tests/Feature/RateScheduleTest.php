<?php

namespace Tests\Feature;

use App\Models\FoodOrder;
use App\Models\LedgerEntry;
use App\Models\Rider;
use App\Models\User;
use App\Services\FoodService;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Rate changes take effect on their date; a job is charged the rate in force when it was taken. */
class RateScheduleTest extends TestCase
{
    private function rider(): Rider
    {
        $c = $this->city();
        $u = User::create(['phone' => '0921'.random_int(1000000, 9999999), 'name' => 'Rider', 'role' => 'rider', 'city_id' => $c->id]);
        return Rider::create(['city_id' => $c->id, 'user_id' => $u->id, 'status' => 'active', 'rider_code' => 'T-R'.random_int(10000, 99999),
            'vehicle_type' => 'motorcycle', 'plate_no' => 'ABC 123', 'id_type' => 'Postal ID', 'id_number' => 'X-1'])->load('user');
    }

    /** A Pabakal job the rider took now, still on the way. */
    private function job(Rider $r): FoodOrder
    {
        $c = $this->city();
        return FoodOrder::classFor('pabakal')::create(['reference' => 'T-'.Str::random(8), 'type' => 'pabakal', 'city_id' => $c->id, 'customer_id' => $this->passenger()->id,
            'rider_id' => $r->id, 'active_rider_id' => $r->id, 'status' => 'picked_up', 'driver_assigned_at' => now(), 'store_name' => 'Stall',
            'store_lat' => $c->map_center_lat, 'store_lng' => $c->map_center_lng, 'subtotal' => 100, 'delivery_fee' => 40, 'discount' => 0, 'total' => 140,
            'items_count' => 1, 'deliver_lat' => $c->map_center_lat, 'deliver_lng' => $c->map_center_lng, 'idempotency_key' => Str::random(20)]);
    }

    private function deliver(FoodOrder $o, Rider $r): float
    {
        app(FoodService::class)->transition($o, 'delivered', $r->user, 'rider');
        return LedgerEntry::where('food_order_id', $o->id)->sole()->amount;
    }

    public function test_a_new_rate_applies_only_to_jobs_taken_from_its_date(): void
    {
        $c = $this->city();
        $admin = $this->staff('super_admin');
        $r = $this->rider();
        $rates = ['city_id' => $c->id, 'store_commission_pct' => 10, 'job_fee' => 5, 'job_fee_pabakal' => 7, 'job_fee_padala' => 5, 'note' => 'Fuel prices went up'];

        $this->actingAs($this->staff('commerce_admin'))->postJson('/api/v1/admin/billing/rate-changes', $rates + ['effective_at' => now()->addDay()->toDateTimeString()])->assertForbidden();
        $this->actingAs($admin)->postJson('/api/v1/admin/billing/rate-changes', $rates + ['effective_at' => now()->addDay()->toDateTimeString()])
            ->assertCreated()->assertJsonPath('change.status', 'scheduled');

        $r2 = $this->rider();
        $before = $this->job($r2);                                 // taken before the change, still on the way
        $this->assertEquals(2.5, $this->deliver($this->job($r), $r), 'today: the old rate');
        $this->actingAs($admin)->getJson("/api/v1/admin/billing/rate-changes?city_id={$c->id}")->assertOk()
            ->assertJsonPath('rates.job_fee_pabakal', 2.5)->assertJsonPath('next.rates.job_fee_pabakal', 7);

        $this->travel(2)->days();
        $this->assertEquals(2.5, $this->deliver($before, $r2), 'taken before the change, delivered after: still the old rate');
        $this->assertEquals(7, $this->deliver($this->job($r), $r), 'taken after the change: the new rate');
        $this->actingAs($admin)->getJson("/api/v1/admin/billing/rate-changes?city_id={$c->id}")->assertOk()
            ->assertJsonPath('rates.job_fee_pabakal', 7)->assertJsonPath('changes.0.status', 'in_effect')->assertJsonPath('changes.0.previous.job_fee_pabakal', 2.5);
    }

    public function test_only_a_change_not_yet_started_can_be_cancelled_and_past_dates_start_now(): void
    {
        $c = $this->city();
        $admin = $this->staff('super_admin');
        $rates = ['city_id' => $c->id, 'store_commission_pct' => 10, 'job_fee' => 5, 'job_fee_pabakal' => 6, 'job_fee_padala' => 5, 'note' => 'Test'];

        $later = $this->actingAs($admin)->postJson('/api/v1/admin/billing/rate-changes', $rates + ['effective_at' => now()->addWeek()->toDateTimeString()])->json('change.id');
        $this->actingAs($admin)->postJson("/api/v1/admin/billing/rate-changes/{$later}/cancel")->assertOk()->assertJsonPath('change.status', 'cancelled');

        // A date in the past can't re-price jobs already taken: it starts now.
        $past = $this->actingAs($admin)->postJson('/api/v1/admin/billing/rate-changes', $rates + ['effective_at' => now()->subMonth()->toDateTimeString()])->assertCreated();
        $this->assertTrue(now()->subMinute()->lt($past->json('change.effective_at')));
        $this->actingAs($admin)->postJson('/api/v1/admin/billing/rate-changes/'.$past->json('change.id').'/cancel')->assertStatus(409);
        $this->actingAs($admin)->getJson("/api/v1/admin/billing/rate-changes?city_id={$c->id}")->assertJsonPath('rates.job_fee_pabakal', 6);
    }
}
