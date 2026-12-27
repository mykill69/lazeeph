<?php

namespace Tests\Feature;

use App\Support\Totp;
use Illuminate\Support\Facades\Cache;
use Tests\TestCase;

/** Staff two-step sign-in: set-up, sign-in with a code, wrong codes, reuse, and roles that must have it. */
class StaffTwoFactorTest extends TestCase
{
    private function code(string $secret, int $d = 0): string
    {
        return Totp::at($secret, intdiv(time(), 30) + $d);
    }

    public function test_set_up_then_sign_in_needs_the_code(): void
    {
        $admin = $this->staff('city_admin');
        $secret = $this->actingAs($admin)->postJson('/api/v1/admin/me/two-factor/setup')->assertOk()->json('secret');
        $this->actingAs($admin)->postJson('/api/v1/admin/me/two-factor/confirm', ['code' => '000000'])->assertStatus(422);
        $this->actingAs($admin)->postJson('/api/v1/admin/me/two-factor/confirm', ['code' => $this->code($secret)])->assertOk();
        $this->assertNotNull($admin->fresh()->two_factor_confirmed_at);
        $this->assertArrayNotHasKey('two_factor_secret', $admin->fresh()->toArray());
        Cache::flush(); // the next sign-in happens in a later 30-second step in real life

        $this->app['auth']->forgetGuards();
        $r = $this->postJson('/api/v1/auth/staff/login', ['email' => $admin->email, 'password' => 'Secret!Pass123'])->assertStatus(202);
        $this->assertNull($r->json('token'));
        $ticket = $r->json('ticket');
        $this->postJson('/api/v1/auth/staff/two-factor', ['ticket' => $ticket, 'code' => '123456'])->assertStatus(422);
        $ok = $this->postJson('/api/v1/auth/staff/two-factor', ['ticket' => $ticket, 'code' => $this->code($secret)])->assertOk();
        $this->assertNotEmpty($ok->json('token'));
        // The same code can't be used twice.
        $this->postJson('/api/v1/auth/staff/two-factor', ['ticket' => $ticket, 'code' => $this->code($secret)])->assertStatus(422);
        // A forged ticket is refused.
        $this->postJson('/api/v1/auth/staff/two-factor', ['ticket' => 'x', 'code' => $this->code($secret, 1)])->assertStatus(422);
    }

    public function test_required_roles_must_set_it_up_before_using_the_console(): void
    {
        config(['trike.security.staff_2fa_roles' => ['super_admin']]);
        $boss = $this->staff('super_admin');
        $this->actingAs($boss)->getJson('/api/v1/admin/platform')->assertStatus(403)->assertJsonPath('code', 'two_factor_setup_required');
        $this->actingAs($boss)->getJson('/api/v1/admin/me/two-factor')->assertOk()->assertJsonPath('required', true);
        $secret = $this->actingAs($boss)->postJson('/api/v1/admin/me/two-factor/setup')->json('secret');
        $this->actingAs($boss)->postJson('/api/v1/admin/me/two-factor/confirm', ['code' => $this->code($secret)])->assertOk();
        $this->actingAs($boss->fresh())->getJson('/api/v1/admin/platform')->assertOk();
        // Required roles can't turn it off.
        $this->actingAs($boss->fresh())->postJson('/api/v1/admin/me/two-factor/disable', ['password' => 'Secret!Pass123', 'code' => $this->code($secret, 1)])->assertStatus(403);
    }

    public function test_totp_matches_the_rfc_test_vector(): void
    {
        $this->assertSame('287082', Totp::at('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1)); // RFC 6238, T=59 s
    }
}
