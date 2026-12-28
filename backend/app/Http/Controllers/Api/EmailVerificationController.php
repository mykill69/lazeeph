<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\EmailVerification;
use App\Support\Audit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;

class EmailVerificationController extends Controller
{
    /**
     * Send (or resend) the link to the signed-in passenger's email. At most 3 an hour.
     * An "email" in the request sets or changes the email first (a changed email is no longer verified).
     */
    public function send(Request $request)
    {
        $user = $request->user();
        abort_unless($user->role === 'passenger', 403);
        $d = $request->validate(['email' => 'sometimes|required|email:rfc|max:120|unique:users,email,'.$user->id], [
            // Generic on purpose: don't confirm which emails (staff included) have accounts.
            'email.unique' => 'This email can\'t be used. Use another email.',
        ]);
        if (isset($d['email'])) {
            $email = mb_strtolower(trim($d['email']));
            if ($email !== $user->email) {
                $old = $user->email_verified_at ? $user->email : null;
                $user->forceFill(['email' => $email, 'email_verified_at' => null])->save();
                Audit::log('account.email_changed', $user, [], $user);
                if ($old) EmailVerification::changedNotice($user, $old);   // if it wasn't them, the old address hears about it
            }
        }
        if (! $user->email) return response()->json(['message' => 'Enter your email first.'], 422);
        if ($user->email_verified_at) return ['sent' => false, 'verified' => true, 'email' => $user->email];
        if (RateLimiter::tooManyAttempts('email-link:'.$user->id, 3)) return response()->json(['message' => 'We already sent a few links. Check your inbox and spam folder, or try again in an hour.'], 429);
        $sent = EmailVerification::send($user);
        // Test mode only (same rule as the on-screen OTP, and email not set up yet): hand the link to the app,
        // on the address the phone used, so testers can confirm without a mailbox.
        $dev = $sent && \App\Services\OtpService::devMode() && config('mail.default') === 'log'
            ? ['dev_link' => EmailVerification::link($user, $request->getSchemeAndHttpHost().(string) parse_url((string) config('app.url'), PHP_URL_PATH))] : [];
        return ['sent' => $sent, 'email' => $user->email] + $dev;
    }

    /** The link from the email (opened in a browser). Signed and time-limited by the route's "signed" middleware. */
    public function verify(Request $request, int $user, string $hash)
    {
        $u = User::find($user);
        $ok = $u && $u->email && hash_equals(EmailVerification::hash($u->email), $hash);
        if ($ok && ! $u->email_verified_at) {
            $u->forceFill(['email_verified_at' => now()])->save();
            Audit::log('account.email_verified', $u, ['method' => 'link'], $u);
        }
        $app = e(config('trike.platform_name', 'LazeePH'));
        [$title, $body] = $ok
            ? ['Email confirmed', "Your email is confirmed. You can go back to the {$app} app."]
            : ['This link no longer works', 'The email on the account changed since this link was sent. Ask for a new link in the app.'];
        return response("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>{$title}</title>"
            ."<body style=\"font-family:system-ui,sans-serif;max-width:28rem;margin:4rem auto;padding:0 1.5rem;color:#2B170C;background:#FFF8EF\"><h1 style=\"font-size:1.5rem\">{$title}</h1><p>{$body}</p></body></html>", $ok ? 200 : 410)
            ->header('Content-Type', 'text/html; charset=utf-8')->header('Referrer-Policy', 'no-referrer');
    }
}
