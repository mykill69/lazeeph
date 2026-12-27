<?php

namespace App\Services;

use App\Models\User;
use App\Support\Audit;
use App\Support\CircuitBreaker;
use Firebase\JWT\JWK;
use Firebase\JWT\JWT;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Http;
use Illuminate\Validation\ValidationException;

/**
 * "Continue with Google" and "Sign in with Apple" for passengers.
 *
 * The app gets an ID token from Google or Apple (in the browser, or the phone's own sign-in sheet in the
 * store apps). We check it here, on the server: signed by Google/Apple (their public keys, cached), issued
 * for one of our app ids (aud), from the right issuer, not expired. Neither ever replaces the mobile number:
 * the first time, the passenger also verifies their phone by OTP and the account is linked to that phone.
 * After that, Google/Apple alone signs them in. One account per phone (promo and referral limits rely on it).
 *
 * Apple requires "Sign in with Apple" in an iPhone app that offers Google sign-in (App Store guideline 4.8).
 *
 * Facebook gives an access token instead of an ID token: we ask Facebook's Graph API whether it is valid and was
 * issued to OUR app (debug_token with the app secret), then read the id and name. A Facebook email is not trusted
 * as verified: LazeePH sends its own link to confirm it (EmailVerification).
 */
class SocialIdToken
{
    private const LINK_MINUTES = 10;
    private const PROVIDERS = [
        'google' => ['certs' => 'https://www.googleapis.com/oauth2/v3/certs', 'iss' => ['accounts.google.com', 'https://accounts.google.com']],
        'apple' => ['certs' => 'https://appleid.apple.com/auth/keys', 'iss' => ['https://appleid.apple.com']],
    ];
    /** Account columns per provider. */
    public const COLUMNS = ['google' => ['google_sub', 'google_linked_at'], 'apple' => ['apple_sub', 'apple_linked_at'], 'facebook' => ['facebook_sub', 'facebook_linked_at']];
    public const NAMES = ['google' => 'Google account', 'apple' => 'Apple ID', 'facebook' => 'Facebook account'];

    /** The ids our apps use with this provider (web client, Android, iOS bundle...). Empty = switched off. */
    public static function audiences(string $provider): array
    {
        if ($provider === 'facebook') return config('services.facebook.app_id') && config('services.facebook.app_secret') ? [(string) config('services.facebook.app_id')] : [];
        $ids = explode(',', (string) config("services.{$provider}.client_ids"));
        if ($provider === 'google') array_unshift($ids, (string) config('services.google.client_id'));
        return array_values(array_unique(array_filter(array_map('trim', $ids))));
    }

    /** The web client id for Google's browser button (public by design). */
    public static function googleWebClientId(): ?string
    {
        return config('services.google.client_id') ?: (self::audiences('google')[0] ?? null);
    }

    /** @return array{provider: string, sub: string, email: ?string, given_name: ?string, family_name: ?string} */
    public function verify(string $provider, string $credential): array
    {
        if ($provider === 'facebook') return $this->verifyFacebook($credential);
        $p = self::PROVIDERS[$provider] ?? null;
        $aud = self::audiences($provider);
        if (! $p || ! $aud) throw ValidationException::withMessages(['credential' => ucfirst($provider).' sign-in is not set up.']);
        try {
            JWT::$leeway = 60;
            $claims = (array) JWT::decode($credential, JWK::parseKeySet($this->keys($provider), 'RS256'));
        } catch (\Throwable $e) {
            throw ValidationException::withMessages(['credential' => ucfirst($provider).' sign-in failed. Try again, or use your mobile number.']);
        }
        $verified = in_array($claims['email_verified'] ?? false, [true, 'true'], true); // Apple sends "true" as text
        $ok = in_array($claims['aud'] ?? null, $aud, true) && in_array($claims['iss'] ?? null, $p['iss'], true) && ! empty($claims['sub'])
            // Google always gives a verified email; Apple may leave it out after the first sign-in.
            && ($provider === 'apple' || (! empty($claims['email']) && $verified));
        if (! $ok) throw ValidationException::withMessages(['credential' => ucfirst($provider).' sign-in failed. Try again, or use your mobile number.']);
        return ['provider' => $provider, 'sub' => (string) $claims['sub'],
            'email' => ! empty($claims['email']) && $verified ? mb_strtolower((string) $claims['email']) : null,
            'given_name' => $claims['given_name'] ?? null, 'family_name' => $claims['family_name'] ?? null];
    }

    /** A Facebook access token from the app: valid, issued to our app, then the person's id and name. */
    private function verifyFacebook(string $token): array
    {
        $fail = fn () => ValidationException::withMessages(['credential' => 'Facebook sign-in failed. Try again, or use your mobile number.']);
        if (! self::audiences('facebook')) throw ValidationException::withMessages(['credential' => 'Facebook sign-in is not set up.']);
        $appId = (string) config('services.facebook.app_id');
        $secret = (string) config('services.facebook.app_secret');
        $graph = 'https://graph.facebook.com/v21.0';
        try {
            [$check, $me] = CircuitBreaker::call('facebook', function () use ($graph, $token, $appId, $secret) {
                $check = Http::timeout(5)->get("{$graph}/debug_token", ['input_token' => $token, 'access_token' => "{$appId}|{$secret}"])->throw()->json('data');
                // appsecret_proof: the token can only be used together with our secret (a stolen token alone is not enough).
                $me = Http::timeout(5)->get("{$graph}/me", ['fields' => 'id,first_name,last_name,email', 'access_token' => $token,
                    'appsecret_proof' => hash_hmac('sha256', $token, $secret)])->throw()->json();
                return [$check, $me];
            }, fn () => throw new \RuntimeException('facebook unavailable'));
        } catch (\Throwable $e) {
            throw $fail();
        }
        if (! (($check['is_valid'] ?? false) === true && (string) ($check['app_id'] ?? '') === $appId && ! empty($me['id']) && (string) ($check['user_id'] ?? '') === (string) $me['id'])) throw $fail();
        return ['provider' => 'facebook', 'sub' => (string) $me['id'],
            // Not proof of ownership for LazeePH: kept as an unverified email and confirmed by our own link.
            'email' => null, 'unverified_email' => ! empty($me['email']) ? mb_strtolower((string) $me['email']) : null,
            'given_name' => $me['first_name'] ?? null, 'family_name' => $me['last_name'] ?? null];
    }

    /** The provider's public signing keys, cached 6 hours, fetched through the circuit breaker. */
    private function keys(string $provider): array
    {
        if ($keys = Cache::get("{$provider}:jwks")) return $keys;
        return CircuitBreaker::call($provider, function () use ($provider) {
            $keys = Http::timeout(5)->get(self::PROVIDERS[$provider]['certs'])->throw()->json();
            Cache::put("{$provider}:jwks", $keys, now()->addHours(6));
            return $keys;
        }, fn () => throw new \RuntimeException("{$provider} keys unavailable"));
    }

    /** A short-lived, encrypted ticket the app sends back with the phone OTP, so the link can't be forged or replayed later. */
    public function linkTicket(array $g): string
    {
        return Crypt::encryptString(json_encode($g + ['exp' => now()->addMinutes(self::LINK_MINUTES)->timestamp]));
    }

    public function openLink(string $ticket): array
    {
        try {
            $g = json_decode(Crypt::decryptString($ticket), true, 4, JSON_THROW_ON_ERROR);
        } catch (\Throwable $e) {
            throw ValidationException::withMessages(['phone' => 'Your sign-in expired. Tap Continue with Google or Apple again.']);
        }
        if (($g['exp'] ?? 0) < now()->timestamp || empty($g['sub']) || ! isset(self::COLUMNS[$g['provider'] ?? ''])) {
            throw ValidationException::withMessages(['phone' => 'Your sign-in expired. Tap Continue with Google or Apple again.']);
        }
        return $g;
    }

    /** The account linked to this Google/Apple id, if any. */
    public function userFor(array $g): ?User
    {
        return User::where(self::COLUMNS[$g['provider']][0], $g['sub'])->first();
    }

    /**
     * Link a Google/Apple account to the passenger (who just verified their phone, or is signed in).
     * Its verified email becomes the account email: that is what makes the account "Verified".
     */
    public function attach(User $user, array $g): void
    {
        [$subCol, $atCol] = self::COLUMNS[$g['provider']];
        $name = self::NAMES[$g['provider']] ?? 'account';
        if (User::where($subCol, $g['sub'])->where('id', '!=', $user->id)->exists()) {
            throw ValidationException::withMessages(['phone' => "This {$name} is already linked to another mobile number."]);
        }
        if ($user->{$subCol} && $user->{$subCol} !== $g['sub']) {
            throw ValidationException::withMessages(['phone' => "This number is already linked to a different {$name}."]);
        }
        $fill = [$subCol => $g['sub'], $atCol => $user->{$atCol} ?? now()];
        if ($g['email']) {
            // Someone else verified this email already: refuse, never move a verified email.
            $owner = User::where('email', $g['email'])->where('id', '!=', $user->id)->first();
            // Staff sign in with their email: a passenger's Google or Apple account never takes it from them.
            if ($owner && ($owner->email_verified_at || $owner->isStaff())) {
                throw ValidationException::withMessages(['phone' => 'This email is already verified on another LazeePH account.']);
            }
            // An unverified claim on the email loses to the person who proves they own it.
            if ($owner) {
                $owner->forceFill(['email' => null])->save();
                Audit::log('account.email_released', $owner, ['reason' => 'verified_by_other_account'], $user);
            }
            $fill += ['email' => $g['email'], 'email_verified_at' => now()];
        } elseif (! empty($g['unverified_email']) && ! $user->email && ! User::where('email', $g['unverified_email'])->exists()) {
            // Facebook: keep the email unverified; LazeePH's own link confirms it (sent below).
            $fill += ['email' => $g['unverified_email'], 'email_verified_at' => null];
        }
        // Pre-fill the name the passenger hasn't entered yet; they still confirm it on the registration screen.
        if (! $user->first_name && ! empty($g['given_name'])) $fill['first_name'] = mb_substr($g['given_name'], 0, 40);
        if (! $user->last_name && ! empty($g['family_name'])) $fill['last_name'] = mb_substr($g['family_name'], 0, 40);
        $user->forceFill($fill)->save();
        Audit::log("account.{$g['provider']}_linked", $user, [], $user);
        if (isset($fill['email']) && ! isset($fill['email_verified_at'])) EmailVerification::send($user);
    }
}
