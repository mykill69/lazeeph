<?php

namespace Tests\Feature;

use App\Models\QuickLogin;
use App\Services\OtpService;
use Tests\TestCase;

/** Fingerprint / face-unlock sign-in: one OTP on a phone, then the phone's keystore secret signs in. */
class QuickLoginTest extends TestCase
{
    private const PHONE = ['X-Klik-Device' => 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'];
    private const OTHER = ['X-Klik-Device' => 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'];

    private function signUp(): array
    {
        $this->city('kabankalan');
        $code = app(OtpService::class)->issue('09171234567');
        $token = $this->postJson('/api/v1/auth/otp/verify', ['phone' => '09171234567', 'code' => $code, 'role' => 'passenger', 'name' => 'Ana'])->assertOk()->json('token');
        $on = $this->withToken($token)->postJson('/api/v1/auth/quick/enable', [], self::PHONE)->assertOk();
        $this->app['auth']->forgetGuards();
        return [$token, $on->json('id'), $on->json('secret')];
    }

    private function quick(int $id, string $secret, array $headers = self::PHONE, string $role = 'passenger')
    {
        $this->app['auth']->forgetGuards();
        return $this->withHeaders([])->withToken('')->postJson('/api/v1/auth/quick', ['id' => $id, 'secret' => $secret, 'role' => $role], $headers);
    }

    public function test_signs_in_on_the_same_phone_without_an_sms(): void
    {
        [, $id, $secret] = $this->signUp();
        $this->assertSame(64, strlen($secret));
        $this->assertNotSame($secret, QuickLogin::find($id)->secret_hash, 'only a hash is stored');
        $res = $this->quick($id, $secret)->assertOk();
        $this->assertNotEmpty($res->json('token'));
        $this->assertSame('Ana', $res->json('user.name'));
    }

    public function test_refused_with_a_wrong_secret_another_phone_or_another_app(): void
    {
        [, $id, $secret] = $this->signUp();
        $this->quick($id, str_repeat('x', 64))->assertStatus(401);
        $this->quick($id, $secret, self::OTHER)->assertStatus(401);
        $this->quick($id, $secret, [])->assertStatus(401);
        $this->quick($id, $secret, self::PHONE, 'rider')->assertStatus(401);
        $this->quick($id + 999, $secret)->assertStatus(401);
    }

    public function test_suspended_account_and_turned_off_phone_are_refused(): void
    {
        [$token, $id, $secret] = $this->signUp();
        $this->withToken($token)->deleteJson('/api/v1/auth/quick', [], self::PHONE)->assertNoContent();
        $this->quick($id, $secret)->assertStatus(401);

        [$token, $id, $secret] = $this->signUp();
        QuickLogin::find($id)->user->update(['status' => 'suspended']);
        $this->quick($id, $secret)->assertStatus(403);
    }

    public function test_failed_sign_ins_by_one_person_do_not_block_everyone_else(): void
    {
        [, $id, $secret] = $this->signUp();
        // Someone hammers the social and fingerprint sign-in from their own address...
        for ($i = 0; $i < 12; $i++) $this->withServerVariables(['REMOTE_ADDR' => '10.0.0.66'])->postJson('/api/v1/auth/google', ['credential' => 'x']);
        $this->withServerVariables(['REMOTE_ADDR' => '10.0.0.66'])->postJson('/api/v1/auth/google', ['credential' => 'x'])->assertStatus(429);
        // ...and a real user elsewhere still signs in with their fingerprint.
        $this->withServerVariables(['REMOTE_ADDR' => '10.0.0.7']);
        $this->quick($id, $secret)->assertOk();
    }

    public function test_deleting_the_account_removes_it_and_web_cannot_turn_it_on(): void
    {
        [$token, $id, $secret] = $this->signUp();
        $this->withToken($token)->postJson('/api/v1/auth/quick/enable', [])->assertStatus(422);
        $this->withToken($token)->deleteJson('/api/v1/me', ['confirm' => 'DELETE'])->assertSuccessful();
        $this->assertSame(0, QuickLogin::count());
        $this->quick($id, $secret)->assertStatus(401);
    }
}
