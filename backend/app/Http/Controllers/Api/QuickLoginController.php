<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DomainException;
use App\Http\Controllers\Controller;
use App\Models\QuickLogin;
use App\Models\User;
use App\Support\Audit;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * Sign in with the phone's fingerprint or face unlock instead of a paid SMS code. The first sign-in on a phone is
 * always by OTP; then the app may turn this on. The secret lives in the phone's keystore behind the biometric
 * prompt, so it only works on that phone and only after the owner's fingerprint or face.
 */
class QuickLoginController extends Controller
{
    public function enable(Request $request)
    {
        $user = $request->user();
        abort_if($user->isStaff(), 403);
        $device = QuickLogin::deviceHash($request) ?? throw new DomainException('Fingerprint sign-in works only in the LazeePH app.', 'device_needed', 422);
        $secret = Str::random(64);
        $row = QuickLogin::updateOrCreate(['user_id' => $user->id, 'device_hash' => $device], ['secret_hash' => hash('sha256', $secret), 'last_used_at' => null]);
        // At most a few phones per account; the oldest is dropped.
        QuickLogin::where('user_id', $user->id)->latest('updated_at')->latest('id')->skip(QuickLogin::MAX_PER_USER)->take(100)->get()->each->delete();
        Audit::log('auth.quick_login_on', $user);
        return ['id' => $row->id, 'secret' => $secret, 'user_id' => $user->id];
    }

    public function disable(Request $request)
    {
        if ($device = QuickLogin::deviceHash($request)) QuickLogin::where('user_id', $request->user()->id)->where('device_hash', $device)->delete();
        Audit::log('auth.quick_login_off', $request->user());
        return response()->noContent();
    }

    public function login(Request $request)
    {
        $d = $request->validate([
            'id' => 'required|integer', 'secret' => 'required|string|size:64',
            'role' => 'required|in:passenger,driver,merchant,rider', 'device_name' => 'nullable|string|max:60',
        ]);
        $row = QuickLogin::with('user')->find($d['id']);
        $device = QuickLogin::deviceHash($request);
        $user = $row?->user;
        // One answer for every failure, so nothing is learned about other accounts.
        if (! $row || ! $device || ! $user || ! hash_equals($row->device_hash, $device) || ! hash_equals($row->secret_hash, hash('sha256', $d['secret'])) || $user->role !== $d['role']) {
            Audit::login($user, (string) ($user?->phone ?? ''), 'biometric', false, 'invalid');
            throw new DomainException('Fingerprint sign-in is not set up on this phone any more. Sign in with your mobile number.', 'quick_login_invalid', 401);
        }
        if ($user->status !== 'active') {
            Audit::login($user, $user->phone, 'biometric', false, 'suspended');
            throw new DomainException('This account is suspended. Contact the city office.', 'suspended', 403);
        }
        $row->update(['last_used_at' => now()]);
        $user->update(['last_login_at' => now()]);
        Audit::login($user, $user->phone, 'biometric', true);
        $token = $user->createToken($d['device_name'] ?? $d['role'], [$user->role], now()->addDays(30));
        return ['token' => $token->plainTextToken, 'user' => app(AuthController::class)->userPayload($user)];
    }
}
