<?php

namespace App\Support;

use App\Exceptions\DomainException;
use App\Models\User;
use App\Services\Notifier;
use Illuminate\Support\Facades\Cache;

/**
 * Brute-force protection for staff (email + password) sign-in, on top of the per-minute throttle.
 *
 * - Per account: every 5 wrong passwords lock that email for longer (1, 5, 15, then 60 minutes),
 *   no matter how many IP addresses the attacker uses. The owner and super admins are alerted.
 * - Per IP: 20 wrong passwords in an hour, across any emails (credential stuffing), block that IP for an hour.
 * - While locked, the password is not even checked, so a locked account cannot be probed.
 * A correct sign-in clears the account's counter.
 */
class LoginGuard
{
    private const STEPS = [5 => 1, 10 => 5, 15 => 15];  // failures => minutes locked; 20+ => 60
    private const IP_LIMIT = 20;

    public static function ensureAllowed(string $email, string $ip): void
    {
        foreach ([self::key('lock:acct', $email), self::key('lock:ip', $ip)] as $key) {
            $until = Cache::get($key);
            if ($until && $until > now()->getTimestamp()) {
                Audit::login(null, $email, 'password', false, 'locked_out');
                $mins = (int) ceil(($until - now()->getTimestamp()) / 60);
                throw new DomainException(
                    "Too many failed sign-ins. Try again in {$mins} minute".($mins === 1 ? '' : 's').'.',
                    'locked_out', 429, ['retry_after' => $until - now()->getTimestamp()]
                );
            }
        }
    }

    public static function failed(string $email, string $ip, ?User $user): void
    {
        $fails = self::bump(self::key('fail:acct', $email));
        if ($fails % 5 === 0) {
            $minutes = self::STEPS[$fails] ?? 60;
            Cache::put(self::key('lock:acct', $email), now()->getTimestamp() + $minutes * 60, now()->addMinutes($minutes));
            Audit::log('security.login_locked', $user, ['email' => $email, 'failures' => $fails, 'minutes' => $minutes]);
            if ($user) {
                $n = app(Notifier::class);
                $msg = "{$fails} wrong passwords for {$email}. Sign-in is paused for {$minutes} min. If this wasn't you, change the password.";
                $n->notify($user, 'security', 'Too many sign-in attempts', $msg, ['url' => '/admin']);
                if ($user->city_id) $n->notifyStaff($user->city_id, 'users.manage', 'security', 'Possible password attack', $msg, ['url' => '/admin/team']);
            }
        }

        if (self::bump(self::key('fail:ip', $ip)) >= self::IP_LIMIT) {
            Cache::put(self::key('lock:ip', $ip), now()->getTimestamp() + 3600, now()->addHour());
            Audit::log('security.ip_blocked', null, ['ip' => $ip, 'reason' => 'staff_login_failures']);
        }
    }

    public static function succeeded(string $email): void
    {
        Cache::forget(self::key('fail:acct', $email));
    }

    private static function bump(string $key): int
    {
        Cache::add($key, 0, now()->addHour());
        return (int) Cache::increment($key);
    }

    private static function key(string $kind, string $value): string
    {
        return 'loginguard:'.$kind.':'.sha1(strtolower(trim($value)));
    }
}
