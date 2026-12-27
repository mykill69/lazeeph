<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\DomainException;
use App\Http\Controllers\Api\Controller;
use App\Support\Audit;
use App\Support\Totp;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;

/** A staff member turns on (or off) two-step sign-in with an authenticator app, from their own profile. */
class TwoFactorController extends Controller
{
    public function show(Request $request)
    {
        $u = $request->user();
        return ['enabled' => (bool) $u->two_factor_confirmed_at, 'required' => $u->twoFactorRequired()];
    }

    /** Step 1: a new secret and its QR link. Nothing changes until step 2 proves the phone has it. */
    public function setup(Request $request)
    {
        $u = $request->user();
        if ($u->two_factor_confirmed_at) throw new DomainException('Two-step sign-in is already on.', 'two_factor_on', 409);
        $secret = Totp::secret();
        $u->forceFill(['two_factor_secret' => $secret])->save();
        return ['secret' => $secret, 'uri' => Totp::uri($secret, $u->email, config('trike.platform_name', 'LazeePH').' Admin')];
    }

    /** Step 2: the first code from the app turns it on. */
    public function confirm(Request $request)
    {
        $u = $request->user();
        $code = $request->validate(['code' => 'required|string|max:10'])['code'];
        if ($u->two_factor_confirmed_at || ! $u->two_factor_secret) throw new DomainException('Start the set-up first.', 'two_factor_setup', 409);
        if (! Totp::verify($u->two_factor_secret, $code, $u->id)) throw new DomainException('That code is not right. Check the time on your phone and try the newest code.', 'bad_code', 422);
        $u->forceFill(['two_factor_confirmed_at' => now()])->save();
        Audit::log('staff.two_factor_on', $u);
        Audit::security('staff.two_factor_on', ['user_id' => $u->id]);
        return ['enabled' => true];
    }

    /** Change my own password: the current password, plus a two-step code when it is on. Signs out every other session. */
    public function password(Request $request)
    {
        $u = $request->user();
        $d = $request->validate(['current_password' => 'required|string|max:200', 'code' => 'nullable|string|max:10',
            'password' => ['required', 'confirmed', \Illuminate\Validation\Rules\Password::min(12)->mixedCase()->numbers()->symbols()]]);
        if (! Hash::check($d['current_password'], (string) $u->password)) throw new DomainException('Your current password is not right.', 'bad_password', 422);
        if ($u->two_factor_confirmed_at && ! Totp::verify((string) $u->two_factor_secret, (string) ($d['code'] ?? ''), $u->id)) {
            throw new DomainException('Enter the newest code from your authenticator app.', 'bad_code', 422);
        }
        $u->forceFill(['password' => bcrypt($d['password'])])->save();
        $u->tokens()->where('id', '!=', $u->currentAccessToken()?->id)->delete();
        Audit::security('staff.password_changed', ['user_id' => $u->id]);
        return ['ok' => true];
    }

    /** Turning it off needs the password and a current code. Not allowed where the city requires it. */
    public function disable(Request $request)
    {
        $u = $request->user();
        $d = $request->validate(['password' => 'required|string|max:200', 'code' => 'required|string|max:10']);
        if ($u->twoFactorRequired()) throw new DomainException('Two-step sign-in is required for your role.', 'two_factor_required', 403);
        if (! Hash::check($d['password'], (string) $u->password) || ! $u->two_factor_secret || ! Totp::verify($u->two_factor_secret, $d['code'], $u->id)) {
            throw new DomainException('Password or code is not right.', 'bad_code', 422);
        }
        $u->forceFill(['two_factor_secret' => null, 'two_factor_confirmed_at' => null])->save();
        Audit::security('staff.two_factor_off', ['user_id' => $u->id], 'warning');
        return ['enabled' => false];
    }
}
