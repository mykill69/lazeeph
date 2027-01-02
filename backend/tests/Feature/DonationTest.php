<?php

namespace Tests\Feature;

use App\Models\Donation;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** Support LazeePH donations: who sees and records them, the day/week/month totals, duplicates and voiding. */
class DonationTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Donation::query()->delete();
    }

    public function test_only_the_super_admin_records_partners_see_totals_but_not_who_gave(): void
    {
        $sa = $this->staff('super_admin');
        $gift = ['received_on' => now()->toDateString(), 'amount' => 250, 'channel' => 'gcash', 'reference' => 'GC-1001', 'donor_name' => 'A supporter'];

        $this->actingAs($this->staff('city_admin'))->getJson('/api/v1/admin/donations')->assertForbidden();
        $this->actingAs($this->staff('partner'))->postJson('/api/v1/admin/donations', $gift)->assertForbidden();
        $this->actingAs($this->staff('lazee_staff'))->postJson('/api/v1/admin/donations', $gift)->assertForbidden();

        $this->actingAs($sa)->postJson('/api/v1/admin/donations', $gift)->assertCreated();
        // The same GCash reference twice is one gift, not two.
        $this->actingAs($sa)->postJson('/api/v1/admin/donations', $gift)->assertStatus(422)->assertJsonPath('code', 'duplicate_reference');
        $this->actingAs($sa)->postJson('/api/v1/admin/donations', ['received_on' => now()->addDay()->toDateString()] + $gift)->assertStatus(422);

        $row = $this->actingAs($this->staff('partner'))->getJson('/api/v1/admin/donations')->assertOk()
            ->assertJsonPath('totals.today', 250)->assertJsonPath('can_record', false)->json('donations.data.0');
        $this->assertArrayNotHasKey('donor_name', $row);
        $this->assertArrayNotHasKey('reference', $row);
        $this->actingAs($sa)->getJson('/api/v1/admin/donations')->assertOk()->assertJsonPath('donations.data.0.donor_name', 'A supporter');
    }

    public function test_totals_by_day_week_and_month_and_voided_gifts_never_count(): void
    {
        Carbon::setTestNow('2027-01-14 10:00:00');   // a Thursday
        $sa = $this->staff('super_admin');
        $add = fn (string $on, float $amt, string $ch = 'gcash') => Donation::create(['received_on' => $on, 'amount' => $amt, 'channel' => $ch, 'recorded_by' => $sa->id]);
        $add('2027-01-14', 100);                    // today
        $add('2027-01-12', 50, 'bank');             // this week (from Monday the 11th)
        $add('2027-01-03', 20);                     // this month, last week
        $add('2026-12-20', 500);                    // last year
        $wrong = $add('2027-01-14', 1000);

        $this->actingAs($sa)->postJson("/api/v1/admin/donations/{$wrong->id}/void", ['reason' => 'Recorded twice'])->assertOk();
        $this->actingAs($sa)->postJson("/api/v1/admin/donations/{$wrong->id}/void", ['reason' => 'Again'])->assertStatus(409);

        $j = $this->actingAs($sa)->getJson('/api/v1/admin/donations?from=2027-01-01&to=2027-01-14&by=week')->assertOk()->json();
        $this->assertEquals([100, 150, 170, 170, 670], array_values(array_map(fn ($k) => $j['totals'][$k], ['today', 'week', 'month', 'year', 'all_time'])));
        $this->assertEquals([170, 3], [$j['range']['total'], $j['range']['count']]);
        $this->assertSame(['2026-12-28', '2027-01-04', '2027-01-11'], array_column($j['series'], 'key'));
        $this->assertEquals([20, 0, 150], array_column($j['series'], 'amount'));
        $this->assertSame(4, $j['donations']['total'], 'the voided entry stays in the list');

        $f = $this->actingAs($sa)->getJson('/api/v1/admin/donations?from=2027-01-01&to=2027-01-14&channel=bank&status=counted')->assertOk()->json();
        $this->assertEquals([50, 1], [$f['range']['total'], $f['donations']['total']]);
        $this->assertSame(1, $this->actingAs($sa)->getJson('/api/v1/admin/donations?from=2027-01-01&to=2027-01-14&status=voided')->json('donations.total'));
        Carbon::setTestNow();
    }
}
