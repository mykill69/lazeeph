<?php

namespace App\Support;

use Illuminate\Support\Facades\Cache;

/**
 * Time-based one-time codes (RFC 6238, the standard every authenticator app uses): 6 digits, a new one every 30 s.
 * Small and dependency-free on purpose.
 */
class Totp
{
    private const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

    /** A new random secret, base32 (what the app's QR code carries). */
    public static function secret(): string
    {
        $bytes = random_bytes(20);
        $bits = '';
        foreach (str_split($bytes) as $c) $bits .= str_pad(decbin(ord($c)), 8, '0', STR_PAD_LEFT);
        $out = '';
        foreach (str_split($bits, 5) as $chunk) $out .= self::ALPHABET[bindec(str_pad($chunk, 5, '0'))];
        return $out;
    }

    public static function uri(string $secret, string $account, string $issuer): string
    {
        return 'otpauth://totp/'.rawurlencode($issuer.':'.$account).'?secret='.$secret.'&issuer='.rawurlencode($issuer).'&digits=6&period=30';
    }

    /**
     * Checks the code for now, 30 s before and 30 s after (phone clocks drift). A code works only once:
     * the step it matched is remembered per user, so a code seen over someone's shoulder can't be reused.
     */
    public static function verify(string $secret, string $code, int|string $userKey): bool
    {
        $code = preg_replace('/\D/', '', $code);
        if (strlen($code) !== 6) return false;
        $now = intdiv(time(), 30);
        $last = (int) Cache::get("totp-step:{$userKey}", 0);
        foreach ([0, -1, 1] as $d) {
            $step = $now + $d;
            if ($step <= $last) continue;
            if (hash_equals(self::at($secret, $step), $code)) {
                Cache::put("totp-step:{$userKey}", $step, now()->addMinutes(3));
                return true;
            }
        }
        return false;
    }

    public static function at(string $secret, int $step): string
    {
        $key = self::decode($secret);
        $hash = hash_hmac('sha1', pack('N*', 0, $step), $key, true);
        $o = ord($hash[19]) & 0xF;
        $n = ((ord($hash[$o]) & 0x7F) << 24) | (ord($hash[$o + 1]) << 16) | (ord($hash[$o + 2]) << 8) | ord($hash[$o + 3]);
        return str_pad((string) ($n % 1000000), 6, '0', STR_PAD_LEFT);
    }

    private static function decode(string $b32): string
    {
        $bits = '';
        foreach (str_split(strtoupper($b32)) as $c) {
            $i = strpos(self::ALPHABET, $c);
            if ($i !== false) $bits .= str_pad(decbin($i), 5, '0', STR_PAD_LEFT);
        }
        $out = '';
        foreach (str_split($bits, 8) as $byte) if (strlen($byte) === 8) $out .= chr(bindec($byte));
        return $out;
    }
}
