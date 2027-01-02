<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;
use Laravel\Sanctum\Sanctum;

class AppServiceProvider extends ServiceProvider
{
    public function register()
    {
        // Our own migration creates personal_access_tokens alongside the other core tables.
        Sanctum::ignoreMigrations();
    }

    public function boot()
    {
        // Write a token's last_used_at at most every few minutes instead of on every request (see the model).
        Sanctum::usePersonalAccessTokenModel(\App\Models\PersonalAccessToken::class);

        // `migrate:fresh` only wipes the default connection. Outside production, also wipe the
        // transaction and audit databases so their migrations can be re-run (used by tests too).
        \Illuminate\Support\Facades\Event::listen(\Illuminate\Console\Events\CommandStarting::class, function ($e) {
            if ($e->command === 'migrate:fresh' && ! $this->app->environment('production')) {
                foreach (['transactions', 'audit'] as $conn) {
                    \Illuminate\Support\Facades\Schema::connection($conn)->dropAllTables();
                }
            }
        });

        $byUserOrIp = fn (Request $r) => $r->user()?->id ?: $r->ip();

        // Every API call: per signed-in user, plus a per-IP ceiling. The IP ceiling is high because
        // Philippine mobile carriers put many phones behind one shared IP (CGNAT).
        RateLimiter::for('api', fn (Request $r) => array_filter([
            $r->user() ? Limit::perMinute(300)->by('api-user:'.$r->user()->id) : null,
            Limit::perMinute(config('trike.security.api_per_ip_per_minute'))->by('api-ip:'.$r->ip()),
        ]));
        // One bucket per real number: 0917…, 63917… and 917… are the same phone.
        $phone = fn (Request $r) => \App\Services\OtpService::normalizePhone((string) $r->input('phone')) ?? preg_replace('/\D/', '', (string) $r->input('phone'));
        // Sending a code costs SMS money: short-term and daily caps per number and per IP (stops SMS pumping).
        RateLimiter::for('otp', fn (Request $r) => [
            Limit::perMinutes(10, 5)->by('otp-phone:'.$phone($r)),
            // Daily: 10 per number from one address, 30 per number in all, so a stranger can't use up someone's
            // codes for the day (they would need many addresses) while SMS pumping stays capped.
            Limit::perDay(10)->by('otp-phone-day:'.$phone($r).'|'.$r->ip()),
            Limit::perDay(30)->by('otp-phone-day-all:'.$phone($r)),
            Limit::perMinutes(10, 30)->by('otp-ip:'.$r->ip()),
            Limit::perDay(200)->by('otp-ip-day:'.$r->ip()),
        ]);
        // Guessing codes: each code also dies after 5 wrong tries (OtpService), this caps the rate.
        // Also used by sign-in and account routes without a phone number (fingerprint, Google, Facebook, delete account,
        // staff 2FA): those count per signed-in user or per address, never in one bucket shared by everyone.
        RateLimiter::for('otp-verify', fn (Request $r) => [
            Limit::perMinutes(10, 10)->by($r->filled('phone') ? 'otpv-phone:'.$phone($r) : 'otpv-u:'.$byUserOrIp($r)),
            Limit::perMinutes(10, 60)->by('otpv-ip:'.$r->ip()),
        ]);
        // Staff password sign-in. LoginGuard adds per-account lockouts that survive IP changes.
        RateLimiter::for('login', fn (Request $r) => [
            Limit::perMinute(5)->by('login:'.strtolower((string) $r->input('email')).'|'.$r->ip()),
            Limit::perMinute(20)->by('login-ip:'.$r->ip()),
        ]);
        // Promo codes: a few checks a minute per person, so codes and referral codes can't be guessed.
        RateLimiter::for('promo', fn (Request $r) => [Limit::perMinute(12)->by('promo:'.$byUserOrIp($r)), Limit::perHour(120)->by('promo-h:'.$byUserOrIp($r))]);
        // The automatic LazeePH promo is looked up each time the cart or address changes; no code is guessed, so more room.
        RateLimiter::for('promo-auto', fn (Request $r) => Limit::perMinute(40)->by('promo-auto:'.$byUserOrIp($r)));
        RateLimiter::for('booking', fn (Request $r) => Limit::perMinute(10)->by($byUserOrIp($r)));
        // Driver / rider job buttons (accept, arrived, deliver, hand-over code...): plenty for real use, too few to guess codes.
        RateLimiter::for('courier-act', fn (Request $r) => Limit::perMinute(20)->by('ca:'.$byUserOrIp($r)));
        // Adding a trusted contact by phone: few per hour, so it can't be used to look up who has an account.
        RateLimiter::for('contacts', fn (Request $r) => [Limit::perMinute(5)->by('tc:'.$byUserOrIp($r)), Limit::perDay(20)->by('tc-d:'.$byUserOrIp($r))]);
        RateLimiter::for('location', fn (Request $r) => Limit::perMinute(60)->by($byUserOrIp($r)));
        RateLimiter::for('public', fn (Request $r) => Limit::perMinute(60)->by($r->ip()));
        // A group owner registering riders makes accounts for phone numbers: capped so numbers can't be grabbed in bulk.
        RateLimiter::for('rider-register', fn (Request $r) => [Limit::perHour(10)->by('rr-h:'.$byUserOrIp($r)), Limit::perDay(20)->by('rr-d:'.$byUserOrIp($r))]);
        // Driver applications carry up to 12 MB of photos and alert staff: a few per address per hour and day.
        RateLimiter::for('apply', fn (Request $r) => [Limit::perHour(3)->by('apply-h:'.$r->ip()), Limit::perDay(10)->by('apply-d:'.$r->ip())]);
        // Place search and routes go to shared map services that ban heavy users: per app user when signed in, else per address.
        RateLimiter::for('geo', function (Request $r) {
            $u = auth('sanctum')->user();
            return $u ? [Limit::perMinute(30)->by('geo-u:'.$u->id), Limit::perDay(1500)->by('geo-ud:'.$u->id)]
                : [Limit::perMinute(20)->by('geo-ip:'.$r->ip()), Limit::perDay(1000)->by('geo-ipd:'.$r->ip())];
        });
        RateLimiter::for('ads', fn (Request $r) => Limit::perMinute(120)->by($r->ip()));
        RateLimiter::for('media', fn (Request $r) => Limit::perMinute(600)->by($r->ip()));
        // SOS is generous on purpose: never block a real emergency, but stop floods.
        // Safety reports alert every staff member who handles them: a few an hour per person is plenty.
        RateLimiter::for('reports', fn (Request $r) => [Limit::perHour(5)->by('rep-h:'.$byUserOrIp($r)), Limit::perDay(20)->by('rep-d:'.$byUserOrIp($r))]);
        // iLista: everyday writes are generous; the assistant (a shared local model) is not.
        RateLimiter::for('ilista', fn (Request $r) => Limit::perMinute(90)->by('il:'.$byUserOrIp($r)));
        RateLimiter::for('ilista-ai', fn (Request $r) => [Limit::perMinute(6)->by('ila:'.$byUserOrIp($r)), Limit::perDay(80)->by('ila-d:'.$byUserOrIp($r))]);
        RateLimiter::for('sos', fn (Request $r) => Limit::perMinute(30)->by($byUserOrIp($r)));
    }
}
