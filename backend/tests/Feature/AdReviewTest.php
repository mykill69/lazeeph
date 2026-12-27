<?php

namespace Tests\Feature;

use App\Models\Ad;
use App\Models\AdRate;
use Tests\TestCase;

class AdReviewTest extends TestCase
{
    private function feed(): array
    {
        return collect($this->getJson('/api/v1/ads?city=testcity&placement=home')->assertOk()->json('ads'))->pluck('id')->all();
    }

    public function test_business_admin_ads_need_super_admin_approval_and_are_priced_from_the_rate_card(): void
    {
        $city = $this->city();
        AdRate::create(['city_id' => $city->id, 'advertiser_type' => 'brand', 'placement' => 'home', 'per_day' => 200, 'per_week' => 1200, 'per_month' => 4400]);
        $biz = $this->staff('commerce_admin');
        $super = $this->staff('super_admin');

        // Quote: 30 + 7 + 2 days = month + week + 2 days.
        $this->actingAs($biz)->getJson('/api/v1/admin/ads-quote?advertiser_type=brand&placement=home&starts_on=2027-01-01&ends_on=2027-02-08')
            ->assertOk()->assertJsonPath('amount', 6000)->assertJsonPath('days', 39);

        // Business admin's ad: pending, billed from the rate card, not shown to customers.
        $id = $this->actingAs($biz)->postJson('/api/v1/admin/ads', ['advertiser' => 'Big Burger', 'advertiser_type' => 'brand', 'headline' => 'New meal',
            'placement' => 'home', 'starts_on' => today()->toDateString(), 'ends_on' => today()->addDays(6)->toDateString()])
            ->assertCreated()->assertJsonPath('ad.review_status', 'pending')->json('ad.id');
        $this->assertSame(1200.0, Ad::find($id)->contract_amount);
        $this->assertNotContains($id, $this->feed());

        // Only the super admin approves and sets prices.
        $this->actingAs($biz)->postJson("/api/v1/admin/ads/$id/review", ['decision' => 'approve'])->assertForbidden();
        $this->actingAs($biz)->putJson('/api/v1/admin/ad-rates', ['rates' => []])->assertForbidden();
        $this->actingAs($super)->postJson("/api/v1/admin/ads/$id/review", ['decision' => 'reject'])->assertStatus(422); // reason required
        $this->actingAs($super)->postJson("/api/v1/admin/ads/$id/review", ['decision' => 'approve', 'city_id' => $city->id])->assertOk();
        $this->assertContains($id, $this->feed());

        // Business admin edits the text: back to review, off the feed. Marking paid is not a content change.
        $this->actingAs($biz)->postJson("/api/v1/admin/ads/$id", ['paid' => true])->assertOk();
        $this->assertSame('approved', Ad::find($id)->review_status);
        $this->assertNotNull(Ad::find($id)->paid_at);
        $this->actingAs($biz)->postJson("/api/v1/admin/ads/$id", ['headline' => 'Cheaper meal'])->assertOk();
        $this->assertSame('pending', Ad::find($id)->review_status);
        $this->assertNotContains($id, $this->feed());

        // Super admin's own ads go live straight away; the rate card saves.
        $this->actingAs($super)->postJson('/api/v1/admin/ads', ['city_id' => $city->id, 'advertiser' => 'City Hall', 'advertiser_type' => 'government', 'headline' => 'Road works', 'placement' => 'home'])
            ->assertCreated()->assertJsonPath('ad.review_status', 'approved');
        $this->actingAs($super)->putJson('/api/v1/admin/ad-rates', ['city_id' => $city->id, 'rates' => [['advertiser_type' => 'brand', 'placement' => 'home', 'per_day' => 250, 'per_week' => 1500, 'per_month' => 5000]]])
            ->assertOk()->assertJsonPath('rates.0.per_day', 250);
        $this->actingAs($super)->getJson('/api/v1/admin/platform?city_id='.$city->id)->assertOk()
            ->assertJsonPath('ads.in_review', 1)->assertJsonPath('attention.ads_in_review', 1);
    }
}
