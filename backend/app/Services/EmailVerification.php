<?php

namespace App\Services;

use App\Models\User;
use App\Support\Audit;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\URL;

/**
 * Confirm an email by a link (for an email typed by the passenger or given by Facebook; Google and Apple emails are
 * already confirmed by them). The link is signed by the server, expires in 24 hours, and only works while the
 * account still has that same email.
 */
class EmailVerification
{
    public const HOURS = 24;

    /** The signature covers the path only, so the same link works on the live domain and, in testing, on the laptop's address. */
    public static function link(User $user, ?string $base = null): string
    {
        $path = URL::temporarySignedRoute('email.verify', now()->addHours(self::HOURS), ['user' => $user->id, 'hash' => self::hash($user->email)], false);
        return rtrim($base ?? (string) config('app.url'), '/').preg_replace('#^'.preg_quote((string) parse_url((string) config('app.url'), PHP_URL_PATH), '#').'#', '', $path);
    }

    public static function hash(?string $email): string
    {
        return hash_hmac('sha256', mb_strtolower((string) $email), (string) config('app.key'));
    }

    /** Tell the previous (confirmed) address that the account's email was changed. Never throws. */
    public static function changedNotice(User $user, string $oldEmail): void
    {
        $app = config('trike.platform_name', 'LazeePH');
        $first = $user->first_name ?: 'there';
        try {
            Mail::raw("Hi {$first},\n\nThe email on your {$app} account was just changed from this address to a new one.\n\n"
                ."If you did this, nothing else to do. If you didn't, open the {$app} app, go to Account, and change it back, "
                ."or contact LazeePH support.\n\n{$app}", function ($m) use ($oldEmail, $app) {
                $m->to($oldEmail)->subject("Your {$app} email was changed");
            });
        } catch (\Throwable $e) {
            Log::warning('Email change notice not sent', ['user_id' => $user->id, 'error' => $e->getMessage()]);
        }
    }

    /** Send the link. Never throws: a mail problem must not break sign-up. */
    public static function send(User $user): bool
    {
        if (! $user->email || $user->email_verified_at) return false;
        // At most 3 links an hour per account, whoever asks (registration, Facebook, the Resend button).
        $key = 'email-link:'.$user->id;
        if (\Illuminate\Support\Facades\RateLimiter::tooManyAttempts($key, 3)) return false;
        \Illuminate\Support\Facades\RateLimiter::hit($key, 3600);
        $app = config('trike.platform_name', 'LazeePH');
        $first = $user->first_name ?: 'there';
        $url = self::link($user);
        try {
            Mail::raw("Hi {$first},\n\nTap this link to confirm your email for your {$app} account:\n\n{$url}\n\nThe link works for "
                .self::HOURS." hours. If you didn't ask for this, ignore this email; nothing changes.\n\n{$app}", function ($m) use ($user, $app) {
                $m->to($user->email)->subject("Confirm your email for {$app}");
            });
            Audit::log('account.email_link_sent', $user, [], $user);
            return true;
        } catch (\Throwable $e) {
            Log::warning('Email verification not sent', ['user_id' => $user->id, 'error' => $e->getMessage()]);
            return false;
        }
    }
}
