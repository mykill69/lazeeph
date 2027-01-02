<?php

namespace App\Services;

use App\Exceptions\DomainException;
use App\Models\OtpCode;
use App\Support\CircuitBreaker;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;

/**
 * One-time codes for passenger/driver login. Codes are stored hashed and never logged to the audit DB.
 * Driver "log" writes the code to the Laravel log (development only). Add an SMS driver
 * (e.g. Semaphore, Twilio) in send() before production.
 */
class OtpService
{
    /**
     * Testing helpers (the code shown on screen) only on a developer's own computer: APP_ENV=local, codes not sent
     * by SMS, and the app address is localhost or a private network (laptop, hotspot). A server copied with the
     * wrong .env still never hands out codes.
     */
    public static function devMode(): bool
    {
        if (! app()->environment('local') || config('trike.otp.driver') !== 'log') return false;
        $host = (string) parse_url((string) config('app.url'), PHP_URL_HOST);
        if ($host === 'localhost' || $host === '127.0.0.1') return true;
        return filter_var($host, FILTER_VALIDATE_IP) !== false
            && filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false;
    }

    public static function normalizePhone(string $phone): ?string
    {
        $digits = preg_replace('/\D/', '', $phone);
        if (str_starts_with($digits, '63') && strlen($digits) === 12) $digits = '0'.substr($digits, 2);
        if (str_starts_with($digits, '9') && strlen($digits) === 10) $digits = '0'.$digits;
        return preg_match('/^09\d{9}$/', $digits) ? $digits : null; // PH mobile format
    }

    /** @return string the plain code (only returned to the client in local env) */
    /** @param bool $later send the SMS after the response (driver/store sign-in: same timing whether or not the number is registered) */
    public function issue(string $phone, bool $later = false): string
    {
        $len = config('trike.otp.length');
        $review = $this->reviewCode($phone);
        $code = $review ?? str_pad((string) random_int(0, 10 ** $len - 1), $len, '0', STR_PAD_LEFT);

        // The newest earlier code stays valid until it expires (all older ones end now): someone who only knows the
        // number can't cancel the code the owner is typing by asking for another one. At most two codes are live.
        $keep = OtpCode::where('phone', $phone)->whereNull('consumed_at')->latest('id')->value('id');
        OtpCode::where('phone', $phone)->whereNull('consumed_at')->when($keep, fn ($q) => $q->where('id', '!=', $keep))->update(['consumed_at' => now()]);
        OtpCode::create([
            'phone' => $phone,
            'code_hash' => Hash::make($code),
            'expires_at' => now()->addSeconds(config('trike.otp.ttl_seconds')),
            'ip' => request()?->ip(),
        ]);

        // The store-review number gets its fixed code without an SMS; everything else (expiry, 5 tries, rate limits) is the same.
        if ($review === null) {
            if ($later && ! app()->runningUnitTests()) {
                app()->terminating(function () use ($phone, $code) {
                    try { $this->send($phone, $code); } catch (\Throwable $e) { \Illuminate\Support\Facades\Log::warning('OTP SMS not sent', ['error' => mb_substr($e->getMessage(), 0, 200)]); }
                });
            } else {
                $this->send($phone, $code);
            }
        }
        return $code;
    }

    /** The fixed code of the App Store / Play Store review number, or null for every other number. */
    private function reviewCode(string $phone): ?string
    {
        $r = config('trike.otp.review');
        $code = (string) ($r['code'] ?? '');
        if (empty($r['phone']) || ! preg_match('/^\d{'.config('trike.otp.length').'}$/', $code)) return null;
        return self::normalizePhone((string) $r['phone']) === $phone ? $code : null;
    }

    public function verify(string $phone, string $code): bool
    {
        // The two live codes (see issue()), newest first: the one the owner just got, or the one before it.
        foreach (OtpCode::where('phone', $phone)->whereNull('consumed_at')->where('expires_at', '>', now())->latest('id')->limit(2)->get() as $otp) {
            if ($this->tryCode($otp, $code)) {
                OtpCode::where('phone', $phone)->whereNull('consumed_at')->update(['consumed_at' => now()]);   // signed in: every other code ends
                return true;
            }
        }
        return false;
    }

    private function tryCode(OtpCode $otp, string $code): bool
    {
        // Count the try BEFORE checking, in one atomic step: many guesses sent at the same instant can't all slip
        // under the limit (each one has to win a try first). Guesses from another network than the one that asked
        // for the code have their own count, so a stranger who knows the number can't use up the owner's tries.
        // Worst case 2 x max_attempts guesses on each of the two live codes at a 6-digit code: about 1 in 50,000.
        $col = $otp->ip && $otp->ip === request()?->ip() ? 'attempts' : 'foreign_attempts';
        $won = OtpCode::whereKey($otp->id)->whereNull('consumed_at')->where($col, '<', config('trike.otp.max_attempts'))->increment($col);
        if (! $won || ! Hash::check($code, $otp->code_hash)) return false;
        // Used once: a second request with the same right code (sent in parallel) gets nothing.
        return OtpCode::whereKey($otp->id)->whereNull('consumed_at')->update(['consumed_at' => now()]) === 1;
    }

    private function send(string $phone, string $code): void
    {
        match (config('trike.otp.driver')) {
            // The log driver is for a developer's computer only: on a server the code would sit in a file instead of an SMS.
            'log' => app()->environment(['local', 'testing'])
                ? Log::info("[DEV OTP] {$phone}: {$code}")
                : throw new \RuntimeException('Sign-in codes are not being sent: set TRIKE_OTP_DRIVER=semaphore on this server.'),
            'semaphore' => $this->semaphore($phone, $code),
            default => throw new \RuntimeException('Configure an SMS OTP driver (TRIKE_OTP_DRIVER).'),
        };
    }

    /**
     * Semaphore (semaphore.co, Philippine SMS) priority OTP route. Behind the circuit breaker: while Semaphore
     * is down, people get a clear "try again" at once instead of a 10-second wait per attempt.
     */
    private function semaphore(string $phone, string $code): void
    {
        $key = config('trike.otp.semaphore.api_key');
        if (! $key) throw new \RuntimeException('Set SEMAPHORE_API_KEY to send codes by SMS.');
        CircuitBreaker::call('sms', function () use ($key, $phone, $code) {
            Http::asForm()->timeout(10)->post('https://api.semaphore.co/api/v4/otp', array_filter([
                'apikey' => $key, 'number' => $phone, 'code' => $code,
                'message' => config('trike.platform_name').' code: {otp}. Valid for 5 minutes. Never share this code, not even with LazeePH staff.',
                'sendername' => config('trike.otp.semaphore.sender'),
            ]))->throw();
        }, function (?\Throwable $e) {
            Log::warning('OTP SMS not sent', ['error' => $e ? mb_strimwidth($e->getMessage(), 0, 200) : 'circuit open']);
            throw new DomainException('We could not send the text message right now. Please try again in a minute.', 'sms_unavailable', 503);
        });
    }
}
