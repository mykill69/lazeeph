<?php

namespace Tests\Feature;

use App\Models\Rider;
use App\Models\User;
use App\Models\WalletTransaction;
use Illuminate\Support\Str;
use Tests\TestCase;

/** The e-wallet is prepared but not live: riders see it, passengers don't, and cash-in never creates money. */
class WalletTest extends TestCase
{
    private function rider(): Rider
    {
        $c = $this->city();
        $u = User::create(['phone' => '0921'.random_int(1000000, 9999999), 'name' => 'Rider '.Str::random(4), 'role' => 'rider', 'city_id' => $c->id]);
        return Rider::create(['city_id' => $c->id, 'user_id' => $u->id, 'status' => 'active', 'rider_code' => 'T-R'.random_int(10000, 99999),
            'vehicle_type' => 'motorcycle', 'id_type' => 'Postal ID', 'id_number' => 'X-1'])->load('user');
    }

    public function test_rider_sees_the_wallet_but_cash_in_is_not_available_yet(): void
    {
        $r = $this->rider();
        $this->actingAs($r->user)->getJson('/api/v1/rider/wallet')->assertOk()
            ->assertJsonPath('enabled', false)->assertJsonPath('balance', 0)->assertJsonPath('promo_credit', 0);
        $this->actingAs($r->user)->postJson('/api/v1/rider/wallet/cash-in', ['amount' => 10, 'method' => 'gcash'])->assertStatus(422);
        $this->actingAs($r->user)->postJson('/api/v1/rider/wallet/cash-in', ['amount' => 200, 'method' => 'gcash'])
            ->assertStatus(503)->assertJsonPath('code', 'wallet_not_available');
        $this->assertSame(0, WalletTransaction::count(), 'nothing is recorded while no provider is connected');
    }

    public function test_passenger_wallet_is_hidden_and_only_lazee_sees_the_cash_in_page(): void
    {
        $p = $this->passenger();
        $this->actingAs($p)->getJson('/api/v1/passenger/wallet')->assertNotFound();
        $this->actingAs($p)->postJson('/api/v1/passenger/wallet/cash-in', ['amount' => 200, 'method' => 'gcash'])->assertNotFound();
        config(['trike.wallet.passengers_visible' => true]);
        $this->actingAs($p)->getJson('/api/v1/passenger/wallet')->assertOk()->assertJsonMissingPath('promo_credit');

        $this->actingAs($this->staff('commerce_admin'))->getJson('/api/v1/admin/wallet/transactions')->assertForbidden();
        $this->actingAs($this->staff('super_admin'))->getJson('/api/v1/admin/wallet/transactions')->assertOk()
            ->assertJsonPath('settings.enabled', false)->assertJsonPath('totals.held', 0);
        $this->actingAs($this->staff('lazee_staff'))->getJson('/api/v1/admin/wallet/transactions')->assertOk();
        $this->actingAs($this->staff('city_admin'))->getJson('/api/v1/admin/wallet/transactions')->assertForbidden();
    }

    private function pending(Rider $r, float $amount = 200): WalletTransaction
    {
        return WalletTransaction::create(['city_id' => $r->city_id, 'user_id' => $r->user_id, 'owner_type' => 'rider', 'type' => 'cash_in',
            'amount' => $amount, 'method' => 'gcash', 'status' => 'pending', 'reference' => 'W'.Str::upper(Str::random(10))]);
    }

    public function test_lazee_staff_confirm_a_top_up_once_with_its_payment_reference(): void
    {
        $r = $this->rider();
        $t = $this->pending($r);
        $url = "/api/v1/admin/wallet/transactions/{$t->id}/decide";
        $this->actingAs($this->staff('commerce_admin'))->postJson($url, ['decision' => 'confirm', 'provider_ref' => 'GC-1'])->assertForbidden();
        $staff = $this->staff('lazee_staff');
        $this->actingAs($staff)->postJson($url, ['decision' => 'confirm'])->assertStatus(422);   // no payment reference
        $this->actingAs($staff)->postJson($url, ['decision' => 'confirm', 'provider_ref' => 'GC-1'])->assertOk()
            ->assertJsonPath('transaction.status', 'completed');
        $this->assertSame(200.0, WalletTransaction::balanceOf($r->user_id));
        $this->actingAs($staff)->postJson($url, ['decision' => 'confirm', 'provider_ref' => 'GC-1'])->assertStatus(409);   // only once

        // One payment cannot confirm two top-ups; a rejection needs a reason and adds nothing.
        $t2 = $this->pending($r, 300);
        $url2 = "/api/v1/admin/wallet/transactions/{$t2->id}/decide";
        $this->actingAs($staff)->postJson($url2, ['decision' => 'confirm', 'provider_ref' => 'GC-1'])->assertStatus(422)->assertJsonPath('code', 'wallet_ref_used');
        $this->actingAs($staff)->postJson($url2, ['decision' => 'reject'])->assertStatus(422);
        $this->actingAs($staff)->postJson($url2, ['decision' => 'reject', 'note' => 'No payment found'])->assertOk()->assertJsonPath('transaction.status', 'failed');
        $this->assertSame(200.0, WalletTransaction::balanceOf($r->user_id));
    }
}
