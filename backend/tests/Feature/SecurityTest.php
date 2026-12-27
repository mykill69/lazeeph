<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class SecurityTest extends TestCase
{
    private function login(string $email, string $password, string $ip)
    {
        return $this->withServerVariables(['REMOTE_ADDR' => $ip])
            ->postJson('/api/v1/auth/staff/login', ['email' => $email, 'password' => $password]);
    }

    public function test_staff_account_locks_after_repeated_wrong_passwords_even_from_new_ips(): void
    {
        $admin = $this->staff('city_admin');

        foreach (range(1, 5) as $i) {
            $this->login($admin->email, 'wrong-'.$i, "10.0.0.$i")->assertStatus(422);
        }
        // The right password from a fresh IP is still refused while locked.
        $this->login($admin->email, 'Secret!Pass123', '10.0.1.1')
            ->assertStatus(429)->assertJsonPath('code', 'locked_out');

        // The owner is told.
        $this->assertTrue(DB::table('app_notifications')->where('user_id', $admin->id)->where('type', 'security')->exists());

        // After the lock runs out, the right password works and clears the counter.
        $this->travel(2)->minutes();
        $this->login($admin->email, 'Secret!Pass123', '10.0.1.2')->assertOk()->assertJsonStructure(['token']);
    }

    public function test_one_ip_guessing_many_accounts_gets_blocked(): void
    {
        $this->staff('city_admin');
        foreach (range(1, 20) as $i) {
            $this->travel(4)->seconds(); // stay under the per-minute throttle; LoginGuard counts per hour
            $this->login("nobody$i@test.local", 'guess', '10.9.9.9')->assertStatus(422);
        }
        $this->login('someone@test.local', 'guess', '10.9.9.9')->assertStatus(429)->assertJsonPath('code', 'locked_out');
        $this->login('someone@test.local', 'guess', '10.9.9.10')->assertStatus(422); // other IPs unaffected
    }

    public function test_otp_sends_are_capped_per_number(): void
    {
        foreach (range(1, 5) as $i) {
            $this->withServerVariables(['REMOTE_ADDR' => "10.1.0.$i"])
                ->postJson('/api/v1/auth/otp/request', ['phone' => '09171112222', 'role' => 'passenger'])->assertOk();
        }
        $this->withServerVariables(['REMOTE_ADDR' => '10.1.0.99'])
            ->postJson('/api/v1/auth/otp/request', ['phone' => '09171112222', 'role' => 'passenger'])->assertStatus(429);
    }

    public function test_security_headers_and_oversized_bodies(): void
    {
        $this->getJson('/api/v1/cities')
            ->assertHeader('X-Content-Type-Options', 'nosniff')
            ->assertHeader('X-Frame-Options', 'DENY')
            ->assertHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");

        $html = $this->get('/ride');
        $this->assertStringContainsString("script-src 'self'", $html->headers->get('Content-Security-Policy'));
        $this->assertStringContainsString("frame-ancestors 'none'", $html->headers->get('Content-Security-Policy'));

        $this->postJson('/api/v1/auth/otp/request', ['phone' => '09171112222', 'role' => 'passenger', 'junk' => str_repeat('x', 300 * 1024)])
            ->assertStatus(413)->assertJsonPath('code', 'payload_too_large');
    }

    public function test_token_last_used_is_written_only_every_few_minutes(): void
    {
        $p = $this->passenger();
        $plain = $p->createToken('passenger', ['passenger'])->plainTextToken;
        $token = \App\Models\PersonalAccessToken::findToken($plain);
        $this->assertInstanceOf(\App\Models\PersonalAccessToken::class, $token);

        $this->withHeader('Authorization', 'Bearer '.$plain)->getJson('/api/v1/me')->assertOk();
        $first = $token->fresh()->last_used_at;
        $this->assertNotNull($first);

        $this->travel(2)->minutes();
        $this->app['auth']->forgetGuards();
        $this->withHeader('Authorization', 'Bearer '.$plain)->getJson('/api/v1/me')->assertOk();
        $this->assertTrue($token->fresh()->last_used_at->equalTo($first), 'no write within the window');

        $this->travel(6)->minutes();
        $this->app['auth']->forgetGuards();
        $this->withHeader('Authorization', 'Bearer '.$plain)->getJson('/api/v1/me')->assertOk();
        $this->assertTrue($token->fresh()->last_used_at->gt($first), 'written again after the window');
    }
}
