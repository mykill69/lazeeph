<?php

namespace Tests\Feature;

use App\Models\Ad;
use App\Models\FoodOrder;
use App\Models\Rider;
use App\Models\RiderGroup;
use App\Models\User;
use App\Services\FoodService;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Universal dashboard → LazeePH income per service, the income records table, CSV, and who may see it. */
class IncomeTest extends TestCase
{
    private function deliver(Rider $r, string $type): FoodOrder
    {
        $c = $this->city();
        $order = FoodOrder::classFor($type)::create(['reference' => 'T-'.Str::random(8), 'type' => $type, 'city_id' => $c->id, 'customer_id' => $this->passenger()->id,
            'rider_id' => $r->id, 'active_rider_id' => $r->id, 'status' => 'picked_up', 'store_name' => 'Stall', 'store_lat' => $c->map_center_lat, 'store_lng' => $c->map_center_lng,
            'subtotal' => 0, 'delivery_fee' => 40, 'total' => 40, 'items_count' => 1, 'deliver_lat' => $c->map_center_lat, 'deliver_lng' => $c->map_center_lng,
            'idempotency_key' => Str::random(20)]);
        return app(FoodService::class)->transition($order, 'delivered', $r->user, 'rider');
    }

    private function seedIncome(): void
    {
        $c = $this->city();
        $g = RiderGroup::create(['city_id' => $c->id, 'name' => 'Pasugo Uno']);
        $u = User::create(['phone' => '0921'.random_int(1000000, 9999999), 'name' => 'Rider Uno', 'role' => 'rider', 'city_id' => $c->id]);
        $r = Rider::create(['city_id' => $c->id, 'user_id' => $u->id, 'rider_group_id' => $g->id, 'status' => 'active', 'rider_code' => 'T-R'.random_int(10000, 99999),
            'vehicle_type' => 'motorcycle', 'id_type' => 'Postal ID', 'id_number' => 'X-1', 'is_online' => true])->load('user');
        $this->deliver($r, 'pabakal');
        $this->deliver($r, 'pabakal');
        $this->deliver($r, 'padala');
        Ad::create(['city_id' => $c->id, 'advertiser' => 'Plaza Bakery', 'headline' => 'Fresh pandesal', 'contract_amount' => 1500, 'paid' => true, 'paid_at' => now()]);
        Ad::create(['city_id' => $c->id, 'advertiser' => 'Unpaid Shop', 'headline' => 'Soon', 'contract_amount' => 800, 'paid' => false, 'review_status' => 'approved']);
    }

    public function test_income_by_service_with_ads_and_ranking_data(): void
    {
        $this->seedIncome();
        $res = $this->actingAs($this->staff('super_admin'))->getJson('/api/v1/admin/income?by=month')->assertOk();
        $s = collect($res->json('services'))->keyBy('key');
        $this->assertEquals(0, $s['sakay']['amount']);
        $this->assertEquals(5, $s['pabakal']['amount']);    // two jobs × ₱2.50
        $this->assertEquals(2, $s['pabakal']['count']);
        $this->assertEquals(5, $s['padala']['amount']);
        $this->assertEquals(1500, $s['ads']['amount']);
        $this->assertEquals(1510, $res->json('total'));
        $this->assertEquals(800, $res->json('owed.ads'));
        $this->assertEquals(1510, collect($res->json('series'))->sum('total'));

        // A year view groups by year.
        $y = $this->actingAs($this->staff('super_admin'))->getJson('/api/v1/admin/income?by=year&from='.now()->subYears(2)->toDateString())->assertOk();
        $this->assertCount(3, $y->json('series'));
    }

    public function test_records_filter_search_sort_and_csv(): void
    {
        $this->seedIncome();
        $admin = $this->staff('super_admin');
        $all = $this->actingAs($admin)->getJson('/api/v1/admin/income/records')->assertOk();
        $this->assertSame(4, $all->json('total'));

        $ads = $this->actingAs($admin)->getJson('/api/v1/admin/income/records?service=ads')->assertOk();
        $this->assertSame(['Plaza Bakery'], collect($ads->json('data'))->pluck('payer')->all());

        $this->assertSame(1, $this->actingAs($admin)->getJson('/api/v1/admin/income/records?service=padala')->json('total'));
        $this->assertSame(1, $this->actingAs($admin)->getJson('/api/v1/admin/income/records?q=bakery')->json('total'));
        $top = $this->actingAs($admin)->getJson('/api/v1/admin/income/records?sort=amount&dir=desc')->json('data.0');
        $this->assertSame('ads', $top['service']);

        $csv = $this->actingAs($admin)->get('/api/v1/admin/income/records?format=csv')->assertOk();
        $this->assertStringContainsString('Plaza Bakery', $csv->streamedContent());
    }

    public function test_only_the_super_admin_sees_income(): void
    {
        $this->getJson('/api/v1/admin/income')->assertUnauthorized();
        foreach (['city_admin', 'commerce_admin', 'ctramo_admin'] as $role) {
            $this->actingAs($this->staff($role))->getJson('/api/v1/admin/income')->assertForbidden();
            $this->actingAs($this->staff($role))->getJson('/api/v1/admin/income/records')->assertForbidden();
        }
        $this->actingAs($this->staff('super_admin'))->getJson('/api/v1/admin/income/records?sort=id;drop')->assertStatus(422);
    }
}
