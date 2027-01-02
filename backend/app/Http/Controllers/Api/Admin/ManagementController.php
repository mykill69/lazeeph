<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\DomainException;
use App\Http\Controllers\Api\Concerns\Tabular;
use App\Http\Controllers\Api\Controller;
use App\Http\Controllers\Api\TripInteractionController;
use App\Models\Audit\ActivityLog;
use App\Models\City;
use App\Models\Driver;
use App\Models\Rating;
use App\Models\SafetyReport;
use App\Models\User;
use App\Support\Audit;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

/** Staff accounts, city settings, moderation and the audit trail. */
class ManagementController extends Controller
{
    use Tabular;

    /** Roles an actor may give out. Nobody can create or edit an account above their own level. */
    public static function rolesAssignableBy(User $actor): array
    {
        // Never a role that can see or do more than the actor (e.g. a CTRAMO admin making a responder, who sees
        // sensitive SOS details CTRAMO admins don't): only roles whose permissions the actor already has.
        $mine = $actor->permissions();
        return array_values(array_filter(self::roleList($actor), fn ($r) => array_diff((array) config("trike.roles.$r"), $mine) === []));
    }

    /** The roles an actor may manage or deploy at all (their own chain of command). */
    public static function roleList(User $actor): array
    {
        return match ($actor->role) {
            'super_admin' => config('trike.staff_roles'),
            'city_admin' => ['ctramo_admin', 'responder', 'city_admin'],
            default => ['ctramo_admin', 'responder'],
        };
    }

    private function assignableRoles(User $actor): array
    {
        return self::rolesAssignableBy($actor);
    }

    // ----- Staff users (users.manage) -----
    public function users(Request $request)
    {
        return User::staff()->when(! $request->user()->isSuperAdmin(), fn ($q) => $q->where('city_id', $request->user()->city_id))
            ->with('city:id,name')->orderBy('name')->get(['id', 'name', 'email', 'phone', 'role', 'status', 'city_id', 'last_login_at']);
    }

    public function storeUser(Request $request)
    {
        $actor = $request->user();
        $d = $request->validate([
            'name' => 'required|string|max:80', 'email' => 'required|email|unique:users,email', 'badge_no' => 'nullable|string|max:30',
            'phone' => 'nullable|string|max:20|unique:users,phone', 'role' => ['required', Rule::in($this->assignableRoles($actor))],
            'city_id' => ['nullable', 'exists:cities,id', $actor->isSuperAdmin() ? 'required_unless:role,super_admin' : 'nullable'],
            'password' => ['required', Password::min(12)->mixedCase()->numbers()->symbols()],
        ]);
        $user = User::create([
            'name' => $d['name'], 'email' => strtolower($d['email']), 'phone' => $d['phone'] ?? null, 'role' => $d['role'], 'badge_no' => $d['badge_no'] ?? null,
            'password' => bcrypt($d['password']),
            'city_id' => $actor->isSuperAdmin() ? ($d['role'] === 'super_admin' ? null : $d['city_id']) : $actor->city_id,
        ]);
        Audit::log('staff.created', $user, ['role' => $user->role]);
        return response()->json($user->only(['id', 'name', 'email', 'role', 'status', 'city_id']), 201);
    }

    public function updateUser(Request $request, User $user)
    {
        $actor = $request->user();
        if (! $user->isStaff() || ($user->isSuperAdmin() && ! $actor->isSuperAdmin())) abort(404);
        if (! $actor->isSuperAdmin()) $this->ensureCity($actor, $user->city_id);
        if (! in_array($user->role, $this->assignableRoles($actor), true)) {
            throw new DomainException('You cannot change an account above your own access level.', 'forbidden_role', 403);
        }
        if ($user->id === $actor->id && $request->hasAny(['status', 'password', 'role', 'reset_two_factor'])) {
            // A stolen session must not be able to take over the account: your own password changes in your profile
            // (with the current password and, if on, a two-step code).
            throw new DomainException('Change your own password and sign-in security from your profile.', 'self_change');
        }
        // Same rank: one admin can't reset a colleague's password, role or status and then act as them. Only a higher rank
        // (or the super admin) can; your own password is changed from your profile.
        if (! $actor->isSuperAdmin() && $user->id !== $actor->id && $user->role === $actor->role
            && ($request->has('password') || $request->has('role') || $request->has('status') || $request->has('reset_two_factor'))) {
            throw new DomainException('Only a higher-level admin can change the password, role or status of an admin at your level.', 'peer_change', 403);
        }
        $d = $request->validate(['role' => ['sometimes', Rule::in($this->assignableRoles($actor))], 'status' => 'sometimes|in:active,suspended',
            'name' => 'sometimes|string|max:80', 'badge_no' => 'sometimes|nullable|string|max:30',
            'phone' => ['sometimes', 'nullable', 'string', 'max:20', Rule::unique('users', 'phone')->ignore($user->id)],
            'password' => ['sometimes', Password::min(12)->mixedCase()->numbers()->symbols()],
            'reset_two_factor' => 'sometimes|accepted',  // lost phone: they set it up again at their next sign-in
            'city_id' => 'sometimes|integer|exists:cities,id']);
        // Every role below the super admin works for one city: moving an account (e.g. a super admin, who has none) to
        // such a role needs its city. Only the super admin moves staff between cities.
        $newRole = $d['role'] ?? $user->role;
        if (isset($d['city_id']) && ! $actor->isSuperAdmin()) unset($d['city_id']);
        if ($newRole === 'super_admin') $d['city_id'] = null;
        elseif (! ($d['city_id'] ?? $user->city_id)) {
            throw new DomainException('Choose the city this account works for.', 'city_required', 422);
        }
        $log = array_keys($d);
        if (isset($d['reset_two_factor'])) {
            unset($d['reset_two_factor']);
            $user->forceFill(['two_factor_secret' => null, 'two_factor_confirmed_at' => null])->save();
            $user->tokens()->delete();
            Audit::security('staff.two_factor_reset', ['user_id' => $user->id], 'warning');
        }
        if (isset($d['password'])) $d['password'] = bcrypt($d['password']);
        $user->update($d);
        if (($d['status'] ?? null) === 'suspended' || isset($d['password'])) $user->tokens()->delete();
        Audit::log('staff.updated', $user, ['fields' => $log]);
        return $user->only(['id', 'name', 'email', 'role', 'status', 'city_id']);
    }

    // ----- City configuration -----
    public function cities(Request $request)
    {
        $user = $request->user();
        return City::when(! $user->isSuperAdmin(), fn ($q) => $q->whereKey($user->city_id))->withCount('barangays')->orderBy('name')->get();
    }

    public function updateCity(Request $request, City $city)
    {
        $this->ensureCity($request->user(), $city->id);
        $d = $request->validate([
            'name' => 'sometimes|string|max:80', 'app_name' => 'sometimes|nullable|string|max:40',
            'office_name' => 'sometimes|string|max:150', 'office_short_name' => 'sometimes|string|max:30',
            'office_phone' => 'sometimes|nullable|string|max:40', 'office_email' => 'sometimes|nullable|email',
            'office_address' => 'sometimes|nullable|string|max:255', 'logo_url' => 'sometimes|nullable|url',
            'primary_color' => ['sometimes', 'regex:/^#[0-9A-Fa-f]{6}$/'],
            'map_center_lat' => 'sometimes|numeric|between:-90,90', 'map_center_lng' => 'sometimes|numeric|between:-180,180',
            'map_zoom' => 'sometimes|integer|between:8,18',
            'emergency_contacts' => 'sometimes|array', 'emergency_contacts.*.label' => 'required|string|max:60',
            'emergency_contacts.*.number' => 'required|string|max:30',
            'driver_requirements' => 'sometimes|array', 'driver_requirements.*' => 'string|max:120',
            'settings' => 'sometimes|array',
            'settings.accept_timeout_seconds' => 'integer|between:15,300',
            'settings.location_stale_seconds' => 'integer|between:20,600',
            'settings.location_interval_seconds' => 'integer|between:3,60',
            'settings.sos_cancel_window_seconds' => 'integer|between:0,120',
            'settings.nearby_radius_km' => 'numeric|between:0.5,30',
            'settings.service_radius_km' => 'numeric|between:1,100',
            'settings.operating_hours' => 'nullable|array|size:2',
            'settings.share_phone_during_trip' => 'boolean',
            'settings.ads_enabled' => 'boolean',
            'settings.fare' => 'array',
            'settings.fare.discount_pct' => 'numeric|between:0,100',
            'settings.fare.max_passengers' => 'integer|between:1,10',
            'settings.fare.base' => 'numeric|between:0,500', 'settings.fare.base_km' => 'numeric|between:0,20', 'settings.fare.per_km' => 'numeric|between:0,200',
            'active' => 'sometimes|boolean',
        ]);
        $s = [];
        if (isset($d['settings'])) {
            // Only the keys this page manages. Earnings, store kinds and other platform settings are not the city's to change here.
            $s = \Illuminate\Support\Arr::only($d['settings'], ['accept_timeout_seconds', 'location_stale_seconds', 'location_interval_seconds', 'sos_cancel_window_seconds',
                'nearby_radius_km', 'service_radius_km', 'operating_hours', 'share_phone_during_trip', 'ads_enabled', 'fare']);
            if (isset($s['fare'])) $s['fare'] = \Illuminate\Support\Arr::only((array) $s['fare'], ['base', 'base_km', 'per_km', 'discount_pct', 'max_passengers']);
        }
        if (isset($d['active']) && ! $request->user()->isSuperAdmin()) unset($d['active']);
        // Settings are one JSON column: merge onto a locked, fresh copy so a save on another page at the same moment
        // (prices, billing) is never written over.
        \Illuminate\Support\Facades\DB::transaction(function () use ($city, &$d, $s) {
            $fresh = \App\Models\City::whereKey($city->id)->lockForUpdate()->firstOrFail();
            if (isset($d['settings'])) $d['settings'] = array_replace_recursive($fresh->settings ?? [], $s);
            $fresh->update($d);
        });
        $city->refresh();
        Audit::log('city.updated', $city, ['fields' => array_keys($d)], null, $city->id);
        \Cache::forget("public-config:{$city->slug}"); // apps see the new settings at once
        \Cache::forget('public-cities');
        return $city->fresh()->load('barangays')->publicConfig() + ['settings_raw' => $city->settings];
    }

    public function storeCity(Request $request)
    {
        $d = $request->validate([
            'slug' => 'required|alpha_dash|max:60|unique:cities,slug', 'name' => 'required|string|max:80', 'province' => 'nullable|string|max:80',
            'code' => 'required|alpha|max:6|unique:cities,code', 'office_name' => 'required|string|max:150', 'office_short_name' => 'required|string|max:30',
            'map_center_lat' => 'required|numeric|between:-90,90', 'map_center_lng' => 'required|numeric|between:-180,180',
            'barangays' => 'nullable|array', 'barangays.*' => 'string|max:80',
        ]);
        $city = City::create(collect($d)->except('barangays')->all() + ['code' => strtoupper($d['code'])]);
        foreach ($d['barangays'] ?? [] as $b) $city->barangays()->create(['name' => $b]);
        \Cache::forget('public-cities');
        Audit::log('city.created', $city, [], null, $city->id);
        return response()->json($city, 201);
    }

    // ----- Moderation -----
    public function ratings(Request $request)
    {
        $query = Rating::visibleTo($request->user())->with(['rater:id,name,role', 'ratee:id,name,role', 'booking:id,reference'])
            ->when($request->query('filter') === 'low', fn ($q) => $q->where('stars', '<=', 2))
            ->when($request->query('filter') === 'hidden', fn ($q) => $q->where('moderation_status', 'hidden'))
            ->latest();
        return $this->tablePage($request, $query, ['date' => 'created_at', 'stars' => 'stars', 'status' => 'moderation_status'],
            fn ($q, $s, $like) => $q->where(fn ($w) => $w->where('comment', 'like', $like)
                ->orWhereHas('booking', fn ($b) => $b->where('reference', 'like', $like))
                ->orWhereHas('rater', fn ($u) => $u->where('name', 'like', $like))
                ->orWhereHas('ratee', fn ($u) => $u->where('name', 'like', $like))));
    }

    public function moderateRating(Request $request, Rating $rating)
    {
        $this->ensureCity($request->user(), $rating->city_id);
        $d = $request->validate(['moderation_status' => 'required|in:visible,hidden', 'note' => 'required|string|max:255']);
        $rating->update(['moderation_status' => $d['moderation_status'], 'moderation_note' => $d['note'], 'moderated_by' => $request->user()->id]);
        if ($rating->rater_role === 'passenger' && ($driver = Driver::where('user_id', $rating->ratee_id)->first())) {
            TripInteractionController::refreshDriverRating($driver->id);
        }
        Audit::log('rating.moderated', $rating, $d);
        return $rating;
    }

    public function reports(Request $request)
    {
        $query = SafetyReport::visibleTo($request->user())->with(['reporter:id,name,role', 'booking:id,reference'])
            ->when($request->query('status'), fn ($q, $s) => $q->where('status', $s))->latest();
        return $this->tablePage($request, $query, ['date' => 'created_at', 'category' => 'category', 'status' => 'status'],
            fn ($q, $s, $like) => $q->where(fn ($w) => $w->where('details', 'like', $like)->orWhere('category', 'like', $like)
                ->orWhereHas('booking', fn ($b) => $b->where('reference', 'like', $like))));
    }

    public function updateReport(Request $request, SafetyReport $report)
    {
        $this->ensureCity($request->user(), $report->city_id);
        $d = $request->validate(['status' => 'required|in:open,reviewing,actioned,dismissed']);
        $report->update($d);
        Audit::log('safety_report.updated', $report, $d);
        return $report;
    }

    public function audit(Request $request)
    {
        $user = $request->user();
        $query = ActivityLog::when(! $user->isSuperAdmin(), fn ($q) => $q->where('city_id', $user->city_id))
            ->when($request->query('action'), fn ($q, $a) => $q->where('action', 'like', "{$a}%"))
            ->orderByDesc('id');
        return $this->tablePage($request, $query, ['date' => 'id', 'actor' => 'actor_id', 'action' => 'action', 'ip' => 'ip'],
            fn ($q, $s, $like) => $this->auditSearch($q, $s, $like));
    }

    /**
     * Search the audit trail the way it reads on screen:
     *   "Rider #5" / "User 49"  that subject (type and id);
     *   "#44" / "44"            anything done by or to record 44;
     *   other text              action, subject type, role, IP or the details.
     */
    private function auditSearch($q, string $s, string $like): void
    {
        if (preg_match('/^([a-z_ ]+?)\s*#?\s*(\d+)$/i', $s, $m)) {
            $type = str_replace(' ', '', ucwords(strtolower(trim($m[1]))));   // "rider" -> Rider, "safety report" -> SafetyReport
            $q->where('subject_type', $type)->where('subject_id', (int) $m[2]);
            return;
        }
        if (preg_match('/^#?\s*(\d+)$/', $s, $m)) {
            $q->where(fn ($w) => $w->where('actor_id', (int) $m[1])->orWhere('subject_id', (int) $m[1])->orWhere('ip', 'like', $like));
            return;
        }
        $q->where(fn ($w) => $w->where('action', 'like', $like)->orWhere('subject_type', 'like', $like)
            ->orWhere('actor_role', 'like', $like)->orWhere('ip', 'like', $like)->orWhere('meta', 'like', $like));
    }
}
