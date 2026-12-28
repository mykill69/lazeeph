<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\OtpService;
use Firebase\JWT\JWT;
use Illuminate\Support\Facades\Cache;
use Tests\TestCase;

/** Names in parts, the first-login redirect, and "Continue with Google" linked to a verified phone. */
class AccountTest extends TestCase
{
    private const CLIENT = 'test-client.apps.googleusercontent.com';
    private $key;

    private function registration(array $over = []): array
    {
        return array_merge(['first_name' => 'Ana', 'middle_initial' => 'm', 'last_name' => 'Reyes', 'birthdate' => '1995-04-02', 'terms' => true], $over);
    }

    public function test_names_are_kept_in_parts_and_a_half_finished_account_goes_back_to_registration(): void
    {
        $this->city();
        // An older account with only a name is sent to finish registration (birthdate and consent are missing).
        $old = User::create(['phone' => '09189990011', 'role' => 'passenger', 'name' => 'Liza Ramos', 'first_name' => 'Liza', 'last_name' => 'Ramos', 'city_id' => $this->city()->id]);
        $this->actingAs($old)->getJson('/api/v1/me')->assertJsonPath('profile_complete', false)->assertJsonPath('first_name', 'Liza');

        $this->actingAs($old)->postJson('/api/v1/me/register', $this->registration(['middle_initial' => 'MM']))->assertStatus(422)->assertJsonValidationErrors('middle_initial');
        $this->actingAs($old)->postJson('/api/v1/me/register', $this->registration(['middle_initial' => '7']))->assertStatus(422)->assertJsonValidationErrors('middle_initial');
        $this->actingAs($old)->postJson('/api/v1/me/register', $this->registration(['first_name' => 'Liza', 'last_name' => 'Ramos', 'middle_initial' => 'd.']))->assertOk()
            ->assertJsonPath('name', 'Liza D. Ramos')->assertJsonPath('middle_initial', 'D')->assertJsonPath('profile_complete', true);

        // Editing later: first and last name go together; the middle initial can be removed.
        $this->actingAs($old)->patchJson('/api/v1/me', ['first_name' => 'Eliza'])->assertStatus(422)->assertJsonValidationErrors('last_name');
        $this->actingAs($old)->patchJson('/api/v1/me', ['first_name' => 'Eliza', 'middle_initial' => null, 'last_name' => 'Ramos'])->assertOk()->assertJsonPath('name', 'Eliza Ramos');
        $this->actingAs($old)->patchJson('/api/v1/me', ['first_name' => '<b>', 'last_name' => 'Ramos'])->assertStatus(422);
    }

    private function googleToken(array $claims): string
    {
        if (! $this->key) {
            // On Windows PHP, OpenSSL needs its config file to make a key.
            $cnf = collect([getenv('OPENSSL_CONF'), 'C:/xampp/php/extras/ssl/openssl.cnf', 'C:/xampp/apache/conf/openssl.cnf'])->first(fn ($p) => $p && is_file($p));
            $this->key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA] + ($cnf ? ['config' => $cnf] : []));
            $d = openssl_pkey_get_details($this->key)['rsa'];
            $b64 = fn ($s) => rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
            Cache::put('google:jwks', ['keys' => [['kty' => 'RSA', 'alg' => 'RS256', 'use' => 'sig', 'kid' => 'k1', 'n' => $b64($d['n']), 'e' => $b64($d['e'])]]], 600);
        }
        $cnf = collect([getenv('OPENSSL_CONF'), 'C:/xampp/php/extras/ssl/openssl.cnf', 'C:/xampp/apache/conf/openssl.cnf'])->first(fn ($p) => $p && is_file($p));
        openssl_pkey_export($this->key, $pem, null, $cnf ? ['config' => $cnf] : []);
        return JWT::encode($claims + ['iss' => 'https://accounts.google.com', 'aud' => self::CLIENT, 'sub' => '1001', 'email' => 'ana@gmail.com',
            'email_verified' => true, 'given_name' => 'Ana', 'family_name' => 'Reyes', 'iat' => time(), 'exp' => time() + 600], $pem, 'RS256', 'k1');
    }

    public function test_google_sign_in_links_to_a_verified_phone_then_signs_in_directly(): void
    {
        $this->city('kabankalan');
        config(['services.google.client_id' => self::CLIENT]);

        // Forged or wrong tokens are refused.
        $this->postJson('/api/v1/auth/google', ['credential' => 'not.a.jwt'])->assertStatus(422);
        $this->postJson('/api/v1/auth/google', ['credential' => $this->googleToken(['aud' => 'someone-else'])])->assertStatus(422);
        $this->postJson('/api/v1/auth/google', ['credential' => $this->googleToken(['email_verified' => false])])->assertStatus(422);
        $this->postJson('/api/v1/auth/google', ['credential' => $this->googleToken(['exp' => time() - 3600])])->assertStatus(422);

        // First time: no account yet, so the app must verify a phone. Nothing is created until then.
        $first = $this->postJson('/api/v1/auth/google', ['credential' => $this->googleToken([])])->assertStatus(202)->assertJsonPath('needs_phone', true)->json();
        $this->assertSame(0, User::where('google_sub', '1001')->count());
        $this->postJson('/api/v1/auth/otp/verify', ['phone' => '09171234567', 'code' => '123456', 'role' => 'passenger', 'google_link' => 'tampered'])->assertStatus(422);
        $code = app(OtpService::class)->issue('09171234567');
        $res = $this->postJson('/api/v1/auth/otp/verify', ['phone' => '09171234567', 'code' => $code, 'role' => 'passenger', 'google_link' => $first['link']])
            ->assertOk()->assertJsonPath('user.google_linked', true)->assertJsonPath('user.email', 'ana@gmail.com')
            ->assertJsonPath('user.first_name', 'Ana')->assertJsonPath('user.profile_complete', false)->json();
        $this->assertArrayNotHasKey('google_sub', $res['user']);

        // Next time Google alone signs in, to the same account.
        $this->postJson('/api/v1/auth/google', ['credential' => $this->googleToken([])])->assertOk()->assertJsonPath('user.phone', $res['user']['phone']);

        // The same Google account can't be linked to a second number, and drivers can't use Google.
        $again = $this->postJson('/api/v1/auth/google', ['credential' => $this->googleToken(['sub' => '2002', 'email' => 'b@gmail.com'])])->json('link');
        $code = app(OtpService::class)->issue('09171234567');
        $this->postJson('/api/v1/auth/otp/verify', ['phone' => '09171234567', 'code' => $code, 'role' => 'passenger', 'google_link' => $again])
            ->assertStatus(422)->assertJsonValidationErrors('phone'); // this number already has a different Google account
        $code = app(OtpService::class)->issue('09170000001');
        $this->postJson('/api/v1/auth/otp/verify', ['phone' => '09170000001', 'code' => $code, 'role' => 'driver', 'google_link' => $again])->assertStatus(422);

        // A link ticket expires after 10 minutes.
        $late = $this->postJson('/api/v1/auth/google', ['credential' => $this->googleToken(['sub' => '3003', 'email' => 'c@gmail.com'])])->json('link');
        $this->travel(11)->minutes();
        $code = app(OtpService::class)->issue('09175550000');
        $this->postJson('/api/v1/auth/otp/verify', ['phone' => '09175550000', 'code' => $code, 'role' => 'passenger', 'google_link' => $late])->assertStatus(422);

        // No client ID configured: the button is hidden and the endpoint refuses.
        config(['services.google.client_id' => null]);
        $this->getJson('/api/v1/config?city=kabankalan')->assertJsonPath('platform.google_client_id', null);
        $this->postJson('/api/v1/auth/google', ['credential' => $this->googleToken([])])->assertStatus(422);
    }

    public function test_an_account_is_verified_only_after_confirming_the_email_with_google(): void
    {
        $this->city();
        config(['services.google.client_id' => self::CLIENT]);
        $u = User::create(['phone' => '09189990022', 'role' => 'passenger', 'name' => 'Ana Reyes', 'city_id' => $this->city()->id]);
        // A verified phone plus a typed email is not "Verified".
        $this->actingAs($u)->postJson('/api/v1/me/register', $this->registration(['email' => 'ana@gmail.com']))->assertOk()
            ->assertJsonPath('email_verified', false);
        // Someone else typed the same email first, without proving it.
        $squat = User::create(['phone' => '09189990033', 'role' => 'passenger', 'name' => 'X Y', 'email' => 'other@gmail.com', 'city_id' => $this->city()->id]);

        $this->actingAs($u)->postJson('/api/v1/me/google', ['credential' => 'bad'])->assertStatus(422);
        $this->actingAs($u)->postJson('/api/v1/me/google', ['credential' => $this->googleToken(['sub' => '4004', 'email' => 'Other@gmail.com'])])->assertOk()
            ->assertJsonPath('email_verified', true)->assertJsonPath('email', 'other@gmail.com')->assertJsonPath('google_linked', true);
        $this->assertNull($squat->fresh()->email); // the unproven claim lost the email

        // A second account can't verify an email that is already verified elsewhere.
        $b = User::create(['phone' => '09189990044', 'role' => 'passenger', 'name' => 'B C', 'city_id' => $this->city()->id]);
        $this->actingAs($b)->postJson('/api/v1/me/google', ['credential' => $this->googleToken(['sub' => '5005', 'email' => 'other@gmail.com'])])
            ->assertStatus(422)->assertJsonValidationErrors('credential');

        // Changing the email later drops the verification.
        $this->actingAs($u)->postJson('/api/v1/me/register', $this->registration(['email' => 'new@example.com']))->assertOk()->assertJsonPath('email_verified', false);
        $this->actingAs($u)->postJson('/api/v1/me/register', $this->registration())->assertOk()->assertJsonPath('email_verified', false);
    }

    public function test_sign_in_with_apple_links_to_a_verified_phone(): void
    {
        $this->city('kabankalan');
        config(['services.apple.client_ids' => 'ph.klik.app']);
        $this->googleToken([]); // makes the test key
        Cache::put('apple:jwks', Cache::get('google:jwks'), 600);
        $apple = fn (array $c) => $this->googleToken($c + ['iss' => 'https://appleid.apple.com', 'aud' => 'ph.klik.app', 'sub' => 'apple-7', 'email' => 'x@privaterelay.appleid.com', 'email_verified' => 'true']);

        $this->postJson('/api/v1/auth/apple', ['credential' => $apple(['aud' => 'ph.other.app'])])->assertStatus(422);
        $this->postJson('/api/v1/auth/apple', ['credential' => $apple(['iss' => 'https://accounts.google.com'])])->assertStatus(422); // a Google token is not an Apple token
        $link = $this->postJson('/api/v1/auth/apple', ['credential' => $apple([])])->assertStatus(202)->json('link');
        $code = app(OtpService::class)->issue('09171112222');
        $this->postJson('/api/v1/auth/otp/verify', ['phone' => '09171112222', 'code' => $code, 'role' => 'passenger', 'social_link' => $link])
            ->assertOk()->assertJsonPath('user.apple_linked', true)->assertJsonPath('user.email_verified', true);
        $this->postJson('/api/v1/auth/apple', ['credential' => $apple([])])->assertOk()->assertJsonPath('user.phone', '09171112222');
    }

    public function test_continue_with_facebook_needs_the_phone_once_and_the_email_is_confirmed_by_link(): void
    {
        $this->city('kabankalan');
        \Illuminate\Support\Facades\Mail::fake();
        $this->postJson('/api/v1/auth/facebook', ['credential' => 'fb-token'])->assertStatus(422);   // not set up: off
        config(['services.facebook.app_id' => '111', 'services.facebook.app_secret' => 'shh']);
        \Illuminate\Support\Facades\Http::swap(new \Illuminate\Http\Client\Factory);
        $fb = function (string $app, string $user = '900') {
            \Illuminate\Support\Facades\Http::fake([
                'graph.facebook.com/*/debug_token*' => \Illuminate\Support\Facades\Http::response(['data' => ['is_valid' => true, 'app_id' => $app, 'user_id' => $user]]),
                'graph.facebook.com/*/me*' => \Illuminate\Support\Facades\Http::response(['id' => '900', 'first_name' => 'Ana', 'last_name' => 'Reyes', 'email' => 'ana@example.com']),
            ]);
        };
        $fb('999');   // a token made for someone else's app
        $this->postJson('/api/v1/auth/facebook', ['credential' => 'fb-token'])->assertStatus(422);
        \Illuminate\Support\Facades\Http::swap(new \Illuminate\Http\Client\Factory);
        $fb('111');
        $link = $this->postJson('/api/v1/auth/facebook', ['credential' => 'fb-token'])->assertStatus(202)->json('link');
        $code = app(OtpService::class)->issue('09171113333');
        $this->postJson('/api/v1/auth/otp/verify', ['phone' => '09171113333', 'code' => $code, 'role' => 'passenger', 'social_link' => $link])
            ->assertOk()->assertJsonPath('user.facebook_linked', true)->assertJsonPath('user.email_verified', false);
        $this->postJson('/api/v1/auth/facebook', ['credential' => 'fb-token'])->assertOk()->assertJsonPath('user.phone', '09171113333');

        // The email from Facebook is confirmed only by our link.
        $u = User::where('phone', '09171113333')->first();
        $this->assertSame('ana@example.com', $u->email);
        \Illuminate\Support\Facades\Mail::assertSent(\Illuminate\Mail\Mailable::class, 0);   // raw mails are not Mailables
        $url = \App\Services\EmailVerification::link($u);
        $this->get($url.'x')->assertForbidden();   // tampered link
        $this->get($url)->assertOk()->assertSee('Email confirmed');
        $this->assertNotNull($u->fresh()->email_verified_at);
        // A link for an older email stops working once the email changes.
        $u->forceFill(['email' => 'new@example.com', 'email_verified_at' => null])->save();
        $this->get($url)->assertStatus(410);
    }

    public function test_a_passenger_adds_an_email_in_the_app_and_confirms_it_from_any_address(): void
    {
        \Illuminate\Support\Facades\Mail::fake();
        $u = $this->passenger();
        User::create(['phone' => '09189990077', 'role' => 'passenger', 'name' => 'X Y', 'email' => 'taken@example.com', 'city_id' => $u->city_id]);
        $this->actingAs($u)->postJson('/api/v1/me/email/verify')->assertStatus(422);   // no email yet
        $this->actingAs($u)->postJson('/api/v1/me/email/verify', ['email' => 'not-an-email'])->assertStatus(422);
        $this->actingAs($u)->postJson('/api/v1/me/email/verify', ['email' => 'Taken@example.com'])->assertStatus(422)->assertJsonValidationErrors('email');
        // Outside test mode the link is never handed to the app: only the mailbox gets it.
        $this->actingAs($u)->postJson('/api/v1/me/email/verify', ['email' => ' Ana@Example.com '])->assertOk()
            ->assertJsonPath('sent', true)->assertJsonPath('email', 'ana@example.com')->assertJsonMissingPath('dev_link');
        $u->refresh();
        $this->assertSame('ana@example.com', $u->email);
        $this->assertNull($u->email_verified_at);

        // The signature covers the path, so the link also works on the laptop's Wi-Fi address (and later the live domain).
        $url = \App\Services\EmailVerification::link($u, 'http://192.168.1.5/klik');
        $this->assertStringStartsWith('http://192.168.1.5/klik/api/v1/email/verify/', $url);
        $path = substr($url, strlen('http://192.168.1.5/klik'));
        $this->get($path.'x')->assertForbidden();
        $this->get($path)->assertOk()->assertSee('Email confirmed');
        $this->actingAs($u->fresh())->getJson('/api/v1/me')->assertJsonPath('email_verified', true);
        // Changing it again drops the verification.
        $this->actingAs($u->fresh())->postJson('/api/v1/me/email/verify', ['email' => 'ana2@example.com'])->assertOk();
        $this->assertNull($u->fresh()->email_verified_at);
    }

    public function test_people_can_delete_their_account_and_its_personal_details_are_erased(): void
    {
        $u = $this->passenger();
        $u->forceFill(['email' => 'ana@example.com', 'birthdate' => '1990-01-01'])->save();
        $token = $u->createToken('t', ['passenger'])->plainTextToken;
        $this->withToken($token)->deleteJson('/api/v1/me', ['confirm' => 'yes'])->assertStatus(422);
        // Not while a trip is going on.
        $this->driver();
        $this->book($u)->assertCreated();
        $this->withToken($token)->deleteJson('/api/v1/me', ['confirm' => 'DELETE'])->assertStatus(422);
        \App\Models\Booking::where('passenger_id', $u->id)->update(['status' => 'cancelled', 'active_driver_id' => null]);

        $this->withToken($token)->deleteJson('/api/v1/me', ['confirm' => 'DELETE'])->assertNoContent();
        $u->refresh();
        $this->assertSame('deleted', $u->status);
        $this->assertNull($u->phone);
        $this->assertNull($u->email);
        $this->assertNull($u->birthdate);
        $this->assertSame(0, $u->tokens()->count());
        $this->app['auth']->forgetGuards();
        $this->withToken($token)->getJson('/api/v1/me')->assertUnauthorized();
    }

    public function test_the_store_review_number_gets_a_fixed_code_without_an_sms(): void
    {
        $this->city('kabankalan');
        config(['trike.otp.review' => ['phone' => '0917 000 0000', 'code' => '246810'], 'trike.otp.driver' => 'semaphore']);
        // Any other number still goes to the SMS provider (not set up here, so it fails).
        $this->assertSame('246810', app(OtpService::class)->issue('09170000000'));
        $this->postJson('/api/v1/auth/otp/verify', ['phone' => '09170000000', 'code' => '246810', 'role' => 'passenger'])->assertOk();
        $this->expectException(\RuntimeException::class);
        app(OtpService::class)->issue('09170000001');
    }
}
