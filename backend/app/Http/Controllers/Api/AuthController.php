<?php

namespace App\Http\Controllers\Api;

use App\Services\SocialIdToken;

use App\Models\City;
use App\Models\DeviceToken;
use App\Models\User;
use App\Services\OtpService;
use App\Support\Audit;
use App\Support\LoginGuard;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;

class AuthController extends Controller
{
    public function requestOtp(Request $request, OtpService $otp)
    {
        $request->validate(['phone' => 'required|string|max:20', 'role' => 'required|in:passenger,driver,merchant,rider']);
        $phone = OtpService::normalizePhone($request->phone);
        if (! $phone) throw ValidationException::withMessages(['phone' => 'Enter a valid PH mobile number, e.g. 09171234567.']);

        if (in_array($request->role, ['driver', 'merchant'], true)) {
            $user = User::where('phone', $phone)->where('role', $request->role)->first();
            if (! $user) {
                \Illuminate\Support\Facades\Hash::make($phone);   // same work as issuing a code, so the timing doesn't tell either
                // Same response shape either way to avoid confirming which numbers are drivers.
                // Only on a developer's own computer (APP_ENV=local) does it say so, to help testing; never live.
                return response()->json(['message' => 'If this number belongs to a registered '.($request->role === 'driver' ? 'verified driver' : 'store').', a code was sent.', 'sent' => true]
                    + (OtpService::devMode() ? ['dev_hint' => 'This number is not a registered '.($request->role === 'driver' ? 'tricycle driver' : 'store owner').', so no code was sent. See DEMO-ACCOUNTS.md for the demo numbers.'] : []));
            }
        }

        $code = $otp->issue($phone, in_array($request->role, ['driver', 'merchant'], true));
        return response()->json(['message' => in_array($request->role, ['driver', 'merchant'], true)
                ? 'If this number belongs to a registered '.($request->role === 'driver' ? 'verified driver' : 'store').', a code was sent.' : 'Verification code sent.', 'sent' => true]
            + (OtpService::devMode() ? ['dev_code' => $code] : []));
    }

    /** First and last name: letters (any language), spaces, dot, apostrophe, hyphen. Middle initial: one letter, optional. */
    private static function nameRules(string $req): array
    {
        $name = 'regex:/^[\pL\pM][\pL\pM\s.\'-]*$/u';
        return ['first_name' => [$req, 'string', 'min:2', 'max:40', $name], 'middle_initial' => ['nullable', 'string', 'max:2', 'regex:/^\pL\.?$/u'],
            'last_name' => [$req, 'string', 'min:2', 'max:40', $name]];
    }

    private const NAME_MESSAGES = ['first_name.regex' => 'Use letters only.', 'last_name.regex' => 'Use letters only.', 'middle_initial.regex' => 'One letter only, for example M.'];

    /** Name parts plus the display name built from them. */
    private static function nameFields(array $d): array
    {
        $mi = isset($d['middle_initial']) ? mb_substr(trim($d['middle_initial']), 0, 1) : null;
        $first = trim(preg_replace('/\s+/', ' ', $d['first_name']));
        $last = trim(preg_replace('/\s+/', ' ', $d['last_name']));
        return ['first_name' => $first, 'middle_initial' => $mi ? mb_strtoupper($mi) : null, 'last_name' => $last, 'name' => User::composeName($first, $mi, $last)];
    }

    public function verifyOtp(Request $request, OtpService $otp, SocialIdToken $social)
    {
        $data = $request->validate([
            'phone' => 'required|string|max:20', 'code' => 'required|digits:'.config('trike.otp.length'),
            'role' => 'required|in:passenger,driver,merchant,rider', 'name' => 'nullable|string|max:80',
            'city' => 'nullable|string|exists:cities,slug', 'device_name' => 'nullable|string|max:60',
            'social_link' => 'nullable|string|max:4000', 'google_link' => 'nullable|string|max:4000',
        ]);
        // First sign-in with Google or Apple: that account is linked to this verified phone (passengers only).
        $ticket = $data['social_link'] ?? $data['google_link'] ?? null;
        $link = $ticket ? $social->openLink($ticket) : null;
        if ($link && $data['role'] !== 'passenger') throw ValidationException::withMessages(['phone' => 'Google and Apple sign-in are for passenger accounts.']);
        $phone = OtpService::normalizePhone($data['phone']);
        if (! $phone || ! $otp->verify($phone, $data['code'])) {
            Audit::login(null, (string) $phone, 'otp', false, 'invalid_code');
            throw ValidationException::withMessages(['code' => 'Invalid or expired code.']);
        }

        $user = User::where('phone', $phone)->first();
        if ($data['role'] === 'driver') {
            if (! $user || $user->role !== 'driver') {
                Audit::login($user, $phone, 'otp', false, 'not_driver');
                throw ValidationException::withMessages(['phone' => 'This number is not linked to a verified driver. Apply as a driver first.']);
            }
        } elseif ($data['role'] === 'merchant') {
            if (! $user || $user->role !== 'merchant') {
                Audit::login($user, $phone, 'otp', false, 'not_merchant');
                throw ValidationException::withMessages(['phone' => 'This number is not linked to a store. Ask LazeePH to register your store.']);
            }
        } else {
            // Passengers and delivery riders sign themselves up. A rider still needs Business-admin approval before seeing any job.
            $self = $data['role'];
            if ($user && $user->role !== $self) {
                throw ValidationException::withMessages(['phone' => 'This number is registered as a '.str_replace('_', ' ', $user->role).' account.']);
            }
            $user ??= User::create([
                'phone' => $phone,
                'name' => $data['name'] ?? null,
                'role' => $self,
                'is_guest' => $self === 'passenger',   // becomes a registered passenger after completing a profile
                'city_id' => City::where('slug', $data['city'] ?? config('trike.default_city'))->value('id'),
            ]);
            if (! $user->name && ! empty($data['name'])) $user->update(['name' => $data['name']]);
        }

        if ($user->status !== 'active') {
            Audit::login($user, $phone, 'otp', false, 'suspended');
            throw ValidationException::withMessages(['phone' => 'This account is suspended. Contact LazeePH support.']);
        }

        if ($link) $social->attach($user, $link);
        $user->update(['last_login_at' => now()]);
        Audit::login($user, $phone, 'otp', true);
        $token = $user->createToken($data['device_name'] ?? $data['role'], [$user->role], now()->addDays(30));
        return ['token' => $token->plainTextToken, 'user' => $this->userPayload($user)];
    }

    public function staffLogin(Request $request)
    {
        $data = $request->validate(['email' => 'required|email|max:120', 'password' => 'required|string|max:200']);
        $email = strtolower($data['email']);
        LoginGuard::ensureAllowed($email, $request->ip());
        $user = User::where('email', $email)->first();

        // Always run one bcrypt check so response time does not reveal whether the email exists.
        $ok = Hash::check($data['password'], $user?->password ?: '$2y$10$usesomesillystringfore7hnbRJHxXVLeakoG8K30oukPsA.ztMG');
        if (! $user || ! $user->isStaff() || ! $user->password || ! $ok) {
            Audit::login($user, $email, 'password', false, 'bad_credentials');
            LoginGuard::failed($email, $request->ip(), $user?->isStaff() ? $user : null);
            throw ValidationException::withMessages(['email' => 'Invalid email or password.']);
        }
        if ($user->status !== 'active') {
            Audit::login($user, $user->email, 'password', false, 'suspended');
            throw ValidationException::withMessages(['email' => 'This account is suspended.']);
        }

        LoginGuard::succeeded($email);
        // Two-step sign-in: the password was right; a short-lived ticket now waits for the authenticator code.
        if ($user->two_factor_confirmed_at) {
            $ticket = \Illuminate\Support\Facades\Crypt::encryptString(json_encode(['id' => $user->id, 'exp' => now()->addMinutes(5)->timestamp]));
            return response()->json(['two_factor' => true, 'ticket' => $ticket], 202);
        }
        return $this->issueStaffToken($user, 'password');
    }

    /** Second step: the ticket from the password step plus a code from the authenticator app. 5 wrong codes end the ticket. */
    public function staffTwoFactor(Request $request)
    {
        $d = $request->validate(['ticket' => 'required|string|max:1000', 'code' => 'required|string|max:10']);
        try { $t = json_decode(\Illuminate\Support\Facades\Crypt::decryptString($d['ticket']), true); } catch (\Throwable $e) { $t = null; }
        $user = is_array($t) && ($t['exp'] ?? 0) > time() ? User::find($t['id'] ?? 0) : null;
        if (! $user || ! $user->isStaff() || $user->status !== 'active' || ! $user->two_factor_confirmed_at) {
            throw ValidationException::withMessages(['code' => 'Sign-in expired. Enter your email and password again.']);
        }
        // Wrong codes count per ticket AND per account: a new password sign-in doesn't give fresh guesses.
        $tries = 'totp-tries:'.$user->id.':'.md5($d['ticket']);
        $acct = 'totp-user:'.$user->id;
        if (\Illuminate\Support\Facades\RateLimiter::tooManyAttempts($tries, 5) || \Illuminate\Support\Facades\RateLimiter::tooManyAttempts($acct, 10)) {
            Audit::security('staff.two_factor_locked', ['user_id' => $user->id], 'warning');
            throw ValidationException::withMessages(['code' => 'Too many wrong codes. Enter your email and password again.']);
        }
        if (! \App\Support\Totp::verify((string) $user->two_factor_secret, $d['code'], $user->id)) {
            \Illuminate\Support\Facades\RateLimiter::hit($tries, 300);
            \Illuminate\Support\Facades\RateLimiter::hit($acct, 900);
            Audit::login($user, $user->email, 'two_factor', false, 'bad_code');
            throw ValidationException::withMessages(['code' => 'That code is not right. Use the newest code in your authenticator app.']);
        }
        return $this->issueStaffToken($user, 'two_factor');
    }

    private function issueStaffToken(User $user, string $method)
    {
        $user->update(['last_login_at' => now()]);
        Audit::login($user, $user->email, $method, true);
        $token = $user->createToken('admin-web', ['staff'], now()->addHours(12));
        return ['token' => $token->plainTextToken, 'user' => $this->userPayload($user)];
    }

    /**
     * Continue with Google / Sign in with Apple (passengers). A linked account signs in directly. An unknown one gets
     * a 10-minute ticket: the app then asks for the mobile number and OTP, and verifyOtp links the two (SocialIdToken).
     * Route: POST auth/{provider} with provider google|apple.
     */
    public function social(Request $request, SocialIdToken $social, string $provider)
    {
        $d = $request->validate(['credential' => 'required|string|max:4000', 'device_name' => 'nullable|string|max:60']);
        $g = $social->verify($provider, $d['credential']);
        $user = $social->userFor($g);
        if (! $user) {
            return response()->json(['needs_phone' => true, 'link' => $social->linkTicket($g), 'email' => $g['email']], 202);
        }
        if ($user->role !== 'passenger' || $user->status !== 'active') {
            Audit::login($user, "{$provider}:".$user->id, $provider, false, $user->status !== 'active' ? 'suspended' : 'not_passenger');
            throw ValidationException::withMessages(['credential' => $user->status !== 'active' ? 'This account is suspended. Contact LazeePH support.' : 'Sign in with your mobile number.']);
        }
        $user->update(['last_login_at' => now()]);
        Audit::login($user, "{$provider}:".$user->id, $provider, true);
        $token = $user->createToken($d['device_name'] ?? 'passenger', [$user->role], now()->addDays(30));
        return ['token' => $token->plainTextToken, 'user' => $this->userPayload($user)];
    }

    /**
     * A signed-in passenger verifies their email by signing in with Google (or Apple on iPhone) once.
     * Links that account, so it also signs them in from then on. Route: POST me/{provider}.
     */
    public function linkSocial(Request $request, SocialIdToken $social, string $provider)
    {
        $user = $request->user();
        abort_unless($user->role === 'passenger', 403);
        $d = $request->validate(['credential' => 'required|string|max:4000']);
        $g = $social->verify($provider, $d['credential']);
        if (! $g['email'] && $provider !== 'facebook') throw ValidationException::withMessages(['credential' => 'Share your email with LazeePH when asked, so we can verify it.']);
        try {
            $social->attach($user, $g);
        } catch (ValidationException $e) {
            throw ValidationException::withMessages(['credential' => collect($e->errors())->flatten()->first()]);
        }
        return $this->userPayload($user->fresh());
    }

    /**
     * Delete my account (App Store 5.1.1(v), Google Play account deletion, Data Privacy Act).
     * Personal details are erased and sign-in stops at once. Trip and order records stay, without the person's
     * name or number, because the city and LazeePH must keep transaction records.
     */
    public function deleteAccount(Request $request)
    {
        $user = $request->user();
        abort_if($user->isStaff(), 403, 'Staff accounts are closed by an administrator.');
        $request->validate(['confirm' => 'required|in:DELETE'], ['confirm.in' => 'Type DELETE to confirm.']);
        $busy = match ($user->role) {
            'passenger' => \App\Models\Booking::where('passenger_id', $user->id)->active()->exists()
                || \App\Models\FoodOrder::both(fn ($q) => $q->where('customer_id', $user->id)->whereIn('status', \App\Models\FoodOrder::OPEN))->exists(),
            'driver' => \App\Models\Booking::where('active_driver_id', $user->driver?->id ?? 0)->exists(),
            'rider' => \App\Models\FoodOrder::both(fn ($q) => $q->where('active_rider_id', \App\Models\Rider::where('user_id', $user->id)->value('id') ?? 0))->exists(),
            'merchant' => \App\Models\FoodOrder::where('merchant_id', \App\Models\Merchant::where('owner_id', $user->id)->value('id') ?? 0)->whereIn('status', \App\Models\FoodOrder::OPEN)->exists(),
            default => false,
        };
        if ($busy) throw ValidationException::withMessages(['confirm' => 'Finish or cancel your current trip or order first.']);

        \Illuminate\Support\Facades\DB::transaction(function () use ($user) {
            $user->tokens()->delete();
            \App\Models\QuickLogin::where('user_id', $user->id)->delete();
            // Trip-sharing links both ways (who they share with, and who shares with them).
            \App\Models\TrustedContact::where('user_id', $user->id)->orWhere('contact_id', $user->id)->delete();
            \App\Models\PushSubscription::where('user_id', $user->id)->delete();
            DeviceToken::where('user_id', $user->id)->delete();
            \App\Support\SecureFile::delete($user->avatar_path);   // their profile picture
            \App\Services\Ilista\Wipe::user($user->id);   // their organizer: tasks, lists, notes, money, reminders
            if ($user->role === 'driver' && $user->driver) {
                // The ID-card photo goes; the accreditation record (plate, franchise) stays with the city office.
                \App\Support\SecureFile::delete($user->driver->photo_path);
                $user->driver->update(['is_online' => false, 'photo_path' => null]);
            }
            if ($user->role === 'rider') \App\Models\Rider::where('user_id', $user->id)->first()?->forgetPersonalData();
            if ($user->role === 'merchant') \App\Models\Merchant::where('owner_id', $user->id)->update(['is_open' => false]);
            $user->forceFill([
                'name' => 'Deleted user', 'first_name' => null, 'middle_initial' => null, 'last_name' => null,
                'phone' => null, 'email' => null, 'email_verified_at' => null, 'password' => null,
                'google_sub' => null, 'google_linked_at' => null, 'apple_sub' => null, 'apple_linked_at' => null, 'facebook_sub' => null, 'facebook_linked_at' => null,
                'avatar_path' => null, 'avatar_at' => null, 'birthdate' => null, 'emergency_contact' => null, 'saved_places' => null, 'marketing_opt_in' => false,
                'status' => 'deleted',
            ])->save();
        });
        Audit::log('account.deleted', $user, ['role' => $user->role], $user);
        return response()->noContent();
    }

    public function unregisterDevice(Request $request)
    {
        $d = $request->validate(['token' => 'required|string|max:255']);
        DeviceToken::where('token', $d['token'])->where('user_id', $request->user()->id)->delete();
        return response()->noContent();
    }

    public function me(Request $request)
    {
        return $this->userPayload($request->user());
    }

    public function updateProfile(Request $request)
    {
        $user = $request->user();
        // Name in parts: send first_name and last_name together (middle_initial optional).
        $parts = self::nameRules('required_with:first_name,last_name,middle_initial');
        $data = $request->validate($parts + [
            'name' => 'sometimes|required|string|min:2|max:80',
            'emergency_contact' => 'sometimes|nullable|array',
            'emergency_contact.name' => 'required_with:emergency_contact|string|max:80',
            'emergency_contact.phone' => 'required_with:emergency_contact|string|max:20',
            'saved_places' => 'sometimes|nullable|array|max:10',
            'saved_places.*.label' => 'required|string|max:30',
            'saved_places.*.lat' => 'required|numeric|between:-90,90',
            'saved_places.*.lng' => 'required|numeric|between:-180,180',
            'saved_places.*.address' => 'nullable|string|max:200',
        ], self::NAME_MESSAGES);
        // Passengers edit their name in parts; the display name is built from them.
        if ($user->role === 'passenger') {
            unset($data['name']);
            if (isset($data['first_name']) || isset($data['last_name'])) {
                $data = array_merge($data, self::nameFields($data + ['middle_initial' => null]));
            }
        } else {
            unset($data['first_name'], $data['middle_initial'], $data['last_name']);
        }
        if (in_array($user->role, ['driver', 'rider'], true)) unset($data['name']); // verified identity (licence): changes go through the city office
        if (! empty($data['emergency_contact'])) $data['emergency_contact'] = \Illuminate\Support\Arr::only($data['emergency_contact'], ['name', 'phone']); // no extra keys
        if ($user->role === 'passenger' && ! empty($data['name'] ?? $user->name)) $data['is_guest'] = false;
        $user->update($data);
        Audit::log('profile.updated', $user, ['fields' => array_keys($data)]);
        return $this->userPayload($user->fresh());
    }

    /**
     * First sign-in of a passenger: after the phone is verified, they complete their account.
     * Needs a real name, a birthdate (13 or older), and consent to the Terms and Privacy Notice (Data Privacy Act of 2012).
     */
    public function register(Request $request, \App\Services\Notifier $notifier)
    {
        $user = $request->user();
        abort_unless($user->role === 'passenger', 403);
        $d = $request->validate(self::nameRules('required') + [
            'email' => 'nullable|email:rfc|max:120|unique:users,email,'.$user->id,
            'birthdate' => 'required|date|after:1900-01-01|before_or_equal:'.now()->subYears(13)->toDateString(),
            'emergency_contact' => 'nullable|array',
            'emergency_contact.name' => 'required_with:emergency_contact|string|max:80',
            'emergency_contact.phone' => ['required_with:emergency_contact', 'string', 'max:20', 'regex:/^[0-9+\s-]{7,20}$/'],
            'terms' => 'accepted',
            'marketing_opt_in' => 'boolean',
        ], self::NAME_MESSAGES + [
            'birthdate.before_or_equal' => 'You must be 13 or older to have a LazeePH account.',
            // Generic on purpose: don't confirm which emails (staff included) have accounts.
            'email.unique' => 'This email can\'t be used. Use another email, or leave it blank.',
            'terms.accepted' => 'Please agree to the Terms and Privacy Notice.',
        ]);
        $first = $user->terms_accepted_at === null;
        // Changing the email drops its verification; only a Google-confirmed email counts as verified.
        // After the first time, the email changes only through the change-email flow (it tells the old address).
        $email = $first && isset($d['email']) ? mb_strtolower(trim($d['email'])) : $user->email;
        $user->update(self::nameFields($d) + [
            'email' => $email, 'email_verified_at' => $email === $user->email ? $user->email_verified_at : null, 'birthdate' => $d['birthdate'],
            'emergency_contact' => isset($d['emergency_contact']) ? \Illuminate\Support\Arr::only($d['emergency_contact'], ['name', 'phone']) : $user->emergency_contact,
            'marketing_opt_in' => (bool) ($d['marketing_opt_in'] ?? false),
            'terms_accepted_at' => $user->terms_accepted_at ?? now(), 'is_guest' => false,
        ]);
        Audit::log('account.registered', $user, ['marketing_opt_in' => $user->marketing_opt_in]);
        if ($user->email && ! $user->email_verified_at && $user->wasChanged('email')) \App\Services\EmailVerification::send($user);
        if ($first) {
            $notifier->notify($user, 'account.welcome', 'Welcome to '.config('trike.platform_name').', '.trim($d['first_name']).'!',
                'Book a ride, order food, send a parcel, or ask a rider to buy things for you. Deals from stores near you and news from LazeePH will show up here.');
        }
        return $this->userPayload($user->fresh());
    }

    /** A short-lived ticket for the live updates relay (see App\Services\Realtime). */
    public function realtimeTicket(Request $request)
    {
        if (! \App\Services\Realtime::enabled()) return ['enabled' => false];
        $user = $request->user();
        $ch = ['user.'.$user->id];
        if ($user->role === 'rider' && ($r = \App\Models\Rider::where('user_id', $user->id)->first(['id', 'city_id', 'status']))) {
            $ch[] = 'rider.'.$r->id;
            if ($r->status === 'active') $ch[] = 'riders.city.'.$r->city_id;
        } elseif ($user->role === 'driver' && ($d = $user->driver)) {
            $ch[] = 'driver.'.$d->id;
            $ch[] = 'drivers.city.'.$d->city_id;
        } elseif ($user->role === 'merchant') {
            foreach (\App\Models\Merchant::where('owner_id', $user->id)->pluck('id') as $m) $ch[] = 'merchant.'.$m;
        }
        $url = config('trike.realtime.public_url')
            ?: preg_replace('#^http#', 'ws', $request->getSchemeAndHttpHost()).preg_replace('#/api/v1/realtime/ticket$#', '', (string) parse_url($request->getRequestUri(), PHP_URL_PATH)).'/ws';
        return ['enabled' => true, 'ticket' => \App\Services\Realtime::ticket($ch, $user->id), 'url' => $url];
    }

    public function logout(Request $request)
    {
        $t = $request->user()->currentAccessToken();
        if ($t instanceof \Laravel\Sanctum\PersonalAccessToken) $t->delete();
        Audit::log('auth.logout');
        return response()->noContent();
    }

    public function registerDevice(Request $request)
    {
        $d = $request->validate(['token' => 'required|string|max:255', 'platform' => 'required|in:android,ios,web']);
        // Keyed by token: a phone that signs in to another account stops getting the old account's notifications.
        DeviceToken::updateOrCreate(['token' => $d['token']], ['user_id' => $request->user()->id, 'platform' => $d['platform']])->touch();
        // Keep the newest 5 phones per account, so one account can't multiply every notification.
        DeviceToken::where('user_id', $request->user()->id)->orderByDesc('updated_at')->orderByDesc('id')->skip(5)->take(100)->get()->each->delete();
        return response()->noContent();
    }

    public function userPayload(User $user): array
    {
        $user->loadMissing('city');
        return [
            'id' => $user->id, 'name' => $user->name, 'phone' => $user->phone, 'email' => $user->email,
            'role' => $user->role, 'is_guest' => $user->is_guest,
            // Profile picture version (null = none): load it from GET /me/avatar?v=<this>.
            // Changes with every upload (each photo is a new random file), even two in the same second.
            'avatar' => $user->avatar_path ? crc32($user->avatar_path) : null,
            'city' => $user->city ? ['id' => $user->city->id, 'slug' => $user->city->slug, 'name' => $user->city->name] : null,
            'permissions' => $user->permissions(),
            'emergency_contact' => $user->emergency_contact,
            'birthdate' => $user->birthdate?->toDateString(), 'marketing_opt_in' => (bool) $user->marketing_opt_in,
            'saved_places' => $user->saved_places ?? [],
            // Passengers must register a name before they can book.
            'first_name' => $user->first_name, 'middle_initial' => $user->middle_initial, 'last_name' => $user->last_name,
            'google_linked' => (bool) $user->google_sub, 'apple_linked' => (bool) $user->apple_sub, 'facebook_linked' => (bool) $user->facebook_sub,
            // Verified = the email was confirmed by signing in with Google or Apple (the phone is confirmed by OTP at sign-in).
            'email_verified' => (bool) ($user->email && $user->email_verified_at),
            // Passengers finish their account once: name in parts, birthdate, and consent to the Terms and Privacy Notice.
            'profile_complete' => $user->role !== 'passenger' || (filled($user->first_name) && filled($user->last_name) && $user->birthdate && $user->terms_accepted_at),
        ] + ($user->isStaff() ? ['on_duty' => (bool) $user->on_duty, 'badge_no' => $user->badge_no, 'post_name' => $user->post_name] : []);
    }
}
