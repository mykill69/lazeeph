<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\DomainException;
use App\Http\Controllers\Api\Controller;
use App\Models\City;
use App\Models\FoodOrder;
use App\Models\Rider;
use App\Models\RiderGroup;
use App\Models\Promo;
use App\Services\PromoService;
use App\Models\User;
use Illuminate\Validation\Rules\Password;
use App\Services\Notifier;
use App\Services\OtpService;
use App\Support\Audit;
use Illuminate\Support\Str;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/** Rider groups and their owners (platform admins); riders themselves are registered and approved by their group owner. */
class RiderAdminController extends Controller
{
    private function cityId(Request $request): int
    {
        $u = $request->user();
        return $u->isSuperAdmin() ? (int) ($request->input('city_id') ?: City::where('slug', config('trike.default_city'))->value('id')) : $u->city_id;
    }

    private function guard(Request $request, int $cityId): void
    {
        if (! $request->user()->canAccessCity($cityId)) abort(404);
    }

    /** A group owner works only inside their own group; admins see the whole city. */
    private function ownGroup(Request $request): ?int
    {
        $u = $request->user();
        if ($u->role !== 'group_admin') return null;
        abort_unless($u->rider_group_id, 403, 'Your account is not linked to a rider group.');
        return (int) $u->rider_group_id;
    }

    // ---------- Group promos: the owner offers a discount on the delivery fee of jobs sent to the group ----------

    private function ownerGroup(Request $request): RiderGroup
    {
        $id = $this->ownGroup($request);
        abort_unless($id, 403, 'Only a rider group owner runs group promos.');
        return RiderGroup::with('city')->findOrFail($id);
    }

    public function promos(Request $request)
    {
        $g = $this->ownerGroup($request);
        return ['promos' => Promo::with('riderGroup')->where('rider_group_id', $g->id)->whereIn('kind', ['code', 'referral'])->latest()->get()->map->view(true),
            'limits' => $g->city->setting('promos'), 'group' => ['id' => $g->id, 'name' => $g->name]];
    }

    public function storePromo(Request $request, PromoService $promos)
    {
        $g = $this->ownerGroup($request);
        $d = $request->validate(PromoService::rules(true));
        return response()->json(['promo' => $promos->save($g->city, ['merchant_id' => null, 'rider_group_id' => $g->id], $d, null, $request->user())->view(true)], 201);
    }

    public function updatePromo(Request $request, Promo $promo, PromoService $promos)
    {
        $g = $this->ownerGroup($request);
        if ($promo->rider_group_id !== $g->id || $promo->kind === 'voucher') abort(404);
        $d = $request->validate(PromoService::rules(false));
        return ['promo' => $promos->save($g->city, ['merchant_id' => null, 'rider_group_id' => $g->id], $d, $promo, $request->user())->view(true)];
    }

    private function guardRider(Request $request, Rider $rider): void
    {
        $this->guard($request, $rider->city_id);
        $g = $this->ownGroup($request);
        if ($g !== null && $rider->rider_group_id !== $g) abort(404);
    }

    private function row(Rider $r): array
    {
        return $r->publicCard() + [
            'id' => $r->id, 'status' => $r->status, 'phone' => $r->user?->phone, 'group_id' => $r->rider_group_id,
            'vehicle_type' => $r->vehicle_type, 'id_type' => $r->id_type, 'id_number' => $r->id_number,
            'has_id_photo' => (bool) $r->id_photo_path, 'has_selfie' => (bool) $r->selfie_path, 'has_or' => (bool) $r->or_photo_path, 'has_cr' => (bool) $r->cr_photo_path,
            'licence_class' => $r->licence_class, 'licence_expires_on' => $r->licence_expires_on?->toDateString(), 'registration_expires_on' => $r->registration_expires_on?->toDateString(), 'review_note' => $r->review_note,
            'face_status' => $r->face_status, 'face_score' => $r->face_score, 'face_checked_at' => $r->face_checked_at?->toIso8601String(), 'approve_at' => $r->approve_at?->toIso8601String(),
            'needs_check' => $r->status === 'active' && $r->onProbation(),
            'is_online' => $r->is_online && $r->hasFreshLocation(), 'applied_at' => $r->created_at->toIso8601String(),
            'busy' => FoodOrder::both(fn ($q) => $q->where('active_rider_id', $r->id))->exists(),
        ];
    }

    public function index(Request $request)
    {
        Rider::approveDue();
        $city = $this->cityId($request);
        $own = $this->ownGroup($request);
        $base = fn () => Rider::where('city_id', $city)->when($own, fn ($q) => $q->where('rider_group_id', $own));
        $q = $base()->with(['user', 'group', 'city']);
        $unchecked = fn ($q) => $q->where('status', 'active')->whereNull('spot_checked_at')->where('face_status', 'passed');
        if (($s = $request->query('status')) === 'check') $unchecked($q);
        elseif ($s) $q->where('status', $s);
        if (! $own && ($g = $request->query('group'))) $q->where('rider_group_id', $g);
        $owners = fn ($gid) => User::where('role', 'group_admin')->where('rider_group_id', $gid)->get(['id', 'name', 'email', 'status', 'last_login_at']);
        return [
            'mode' => $own ? 'owner' : 'admin',
            'can_approve' => true,   // platform staff (riders.manage) and group owners both approve; groups are being retired
            'riders' => $q->orderByRaw("FIELD(status, 'pending', 'active', 'suspended', 'rejected')")->latest()->limit(300)->get()->map(fn (Rider $r) => $this->row($r)),
            'counts' => $base()->select('status', DB::raw('count(*) n'))->groupBy('status')->pluck('n', 'status')->put('check', $unchecked($base())->count()),
            'groups' => RiderGroup::where('city_id', $city)->when($own, fn ($q) => $q->whereKey($own))
                ->withCount(['riders as active_riders' => fn ($q) => $q->where('status', 'active'), 'riders as pending_riders' => fn ($q) => $q->where('status', 'pending')])
                ->orderBy('name')->get()->map(fn ($g) => $g->toArray() + ['admins' => $own ? [] : $owners($g->id)]),
            'vehicles' => Rider::VEHICLES, 'id_types' => Rider::ID_TYPES,
        ];
    }

    /** ID photo or selfie, for the reviewer only. */
    public function file(Request $request, Rider $rider, string $key)
    {
        $this->guardRider($request, $rider);
        $path = ['id' => $rider->id_photo_path, 'selfie' => $rider->selfie_path, 'or' => $rider->or_photo_path, 'cr' => $rider->cr_photo_path][$key] ?? null;
        if (! \App\Support\SecureFile::exists($path)) abort(404);
        Audit::log('rider.document_viewed', $rider, ['file' => $key]);
        return \App\Support\SecureFile::response($path);
    }

    /**
     * The group owner approves, rejects, suspends and reactivates their own riders.
     * Platform admins (riders.manage) may only suspend, as a safety measure.
     */
    public function decide(Request $request, Rider $rider, Notifier $notifier)
    {
        $this->guardRider($request, $rider);
        $owner = $request->user()->hasPermission('riders.approve');   // a (legacy) group owner; platform staff reach here through riders.manage
        $d = $request->validate(['decision' => 'required|in:approve,reject,suspend,reactivate,confirm', 'note' => 'nullable|string|max:200']);
        // Spot-check of a rider approved automatically: staff looked at the licence and the live selfie.
        if ($d['decision'] === 'confirm') {
            if ($rider->status !== 'active' || ! $rider->onProbation()) throw new DomainException('This rider does not need a check.', 'invalid_transition', 409);
            $rider->update(['spot_checked_at' => now(), 'spot_checked_by' => $request->user()->id]);
            Audit::log('rider.spot_checked', $rider);
            $notifier->notify($rider->user_id, 'rider.confirm', 'Your account is fully verified', 'You can now take every Pabakal and Padala job.');
            return ['rider' => $this->row($rider->fresh(['group', 'user']))];
        }
        // A new applicant must pass the live face check (face matches the licence, live, not on another account) first.
        if ($d['decision'] === 'approve' && $rider->face_status !== null && $rider->face_status !== 'passed') {
            throw new DomainException('This rider has not passed the face check yet.', 'face_check_needed', 409);
        }
        $allowed = ['approve' => ['pending'], 'reject' => ['pending'], 'suspend' => ['active'], 'reactivate' => ['suspended']][$d['decision']];
        if (! in_array($rider->status, $allowed, true)) throw new DomainException("This rider is {$rider->status}.", 'invalid_transition', 409);
        if (in_array($d['decision'], ['reject', 'suspend'], true) && empty($d['note'])) throw new DomainException('Give a reason. The rider sees it.', 'note_required');
        if ($d['decision'] === 'suspend' && FoodOrder::both(fn ($q) => $q->where('active_rider_id', $rider->id))->exists()) {
            throw new DomainException('This rider is carrying an order. Suspend after it is delivered, or cancel the order first.', 'rider_busy', 409);
        }

        $status = ['approve' => 'active', 'reject' => 'rejected', 'suspend' => 'suspended', 'reactivate' => 'active'][$d['decision']];
        $update = ['status' => $status, 'review_note' => $d['note'] ?? null, 'reviewed_by' => $request->user()->id, 'reviewed_at' => now(), 'approve_at' => null];
        if ($status !== 'active') $update['is_online'] = false;
        if ($d['decision'] === 'approve' && ! $rider->rider_code) $update['rider_code'] = $rider->newCode();
        if ($d['decision'] === 'approve') $update += ['spot_checked_at' => now(), 'spot_checked_by' => $request->user()->id];   // approved by a person
        $rider->update($update);
        Audit::log('rider.'.$d['decision'], $rider, ['note' => $d['note'] ?? null, 'by' => $owner ? 'group_owner' : 'platform']);
        $msg = ['approve' => ['You are approved', 'Go online to see delivery and Pabakal jobs.'], 'reject' => ['Application not approved', $d['note'] ?? null],
            'suspend' => ['Rider account suspended', $d['note'] ?? null], 'reactivate' => ['Rider account reactivated', 'You can go online again.']][$d['decision']];
        $notifier->notify($rider->user_id, 'rider.'.$d['decision'], $msg[0], $msg[1]);
        return ['rider' => $this->row($rider->fresh(['group', 'user']))];
    }

    /** Group owner registers a rider they know directly; the rider then signs in to the Rider app with this number. */
    public function register(Request $request, Notifier $notifier)
    {
        $gid = $this->ownGroup($request);
        abort_unless($gid, 403);
        $group = RiderGroup::findOrFail($gid);
        $d = $request->validate([
            'name' => 'required|string|min:2|max:80', 'phone' => 'required|string|max:20',
            'vehicle_type' => 'required|in:'.implode(',', array_keys(Rider::VEHICLES)), 'plate_no' => 'nullable|string|max:20',
            'id_type' => 'required|in:'.implode(',', Rider::ID_TYPES), 'id_number' => 'required|string|min:4|max:60',
            'id_photo' => 'nullable|image|mimes:jpg,jpeg,png,webp|max:6144', 'selfie' => 'nullable|image|mimes:jpg,jpeg,png,webp|max:6144',
        ]);
        $phone = OtpService::normalizePhone($d['phone']);
        if (! $phone) throw new DomainException('Enter a valid PH mobile number.', 'invalid_phone');
        if (in_array($d['vehicle_type'], ['motorcycle', 'tricycle'], true) && empty($d['plate_no'])) {
            throw new DomainException('Enter the plate number of the '.$d['vehicle_type'].'.', 'plate_required');
        }
        $user = User::where('phone', $phone)->first();
        if ($user && $user->role !== 'rider') {
            throw new DomainException('That number already belongs to a '.str_replace('_', ' ', $user->role).' account. One number, one role.', 'phone_in_use', 409);
        }
        if ($user && ($existing = Rider::where('user_id', $user->id)->first()) && $existing->status !== 'rejected') {
            throw new DomainException('That rider is already registered'.($existing->group ? ' with '.$existing->group->name : '').'.', 'already_rider', 409);
        }
        $store = fn ($f) => $f ? \App\Support\SecureFile::put($f, 'riders') : null;   // encrypted
        $rider = DB::transaction(function () use ($d, $phone, $user, $group, $request, $store) {
            $user ??= User::create(['phone' => $phone, 'name' => $d['name'], 'role' => 'rider', 'city_id' => $group->city_id]);
            $r = Rider::updateOrCreate(['user_id' => $user->id], [
                'city_id' => $group->city_id, 'rider_group_id' => $group->id, 'status' => 'active',
                'vehicle_type' => $d['vehicle_type'], 'plate_no' => ! empty($d['plate_no']) ? strtoupper(trim($d['plate_no'])) : null,
                'id_type' => $d['id_type'], 'id_number' => trim($d['id_number']),
                'id_photo_path' => $store($request->file('id_photo')), 'selfie_path' => $store($request->file('selfie')),
                'review_note' => null, 'reviewed_by' => $request->user()->id, 'reviewed_at' => now(),
            ]);
            if (! $r->rider_code) $r->update(['rider_code' => $r->newCode()]);
            return $r;
        });
        Audit::log('rider.registered', $rider, ['group' => $group->name]);
        $notifier->notify($rider->user_id, 'rider.approve', "You are a {$group->name} rider", 'Sign in to the Rider app with this number and go online to see jobs.');
        return response()->json(['rider' => $this->row($rider->fresh(['group', 'user']))], 201);
    }

    public function storeGroup(Request $request)
    {
        $city = $this->cityId($request);
        $d = $request->validate(['name' => 'required|string|min:2|max:80', 'contact_phone' => 'nullable|string|max:20', 'color' => ['nullable', 'regex:/^#[0-9A-Fa-f]{6}$/']]);
        if (RiderGroup::where('city_id', $city)->where('name', $d['name'])->exists()) throw new DomainException('A group with that name exists.', 'duplicate', 409);
        $g = RiderGroup::create($d + ['city_id' => $city, 'color' => $d['color'] ?? '#1D4ED8']);
        Audit::log('rider_group.created', $g);
        return response()->json(['group' => $g], 201);
    }

    public function updateGroup(Request $request, RiderGroup $group)
    {
        $this->guard($request, $group->city_id);
        $group->update($request->validate(['name' => 'sometimes|string|min:2|max:80', 'contact_phone' => 'sometimes|nullable|string|max:20',
            'color' => ['sometimes', 'regex:/^#[0-9A-Fa-f]{6}$/'], 'status' => 'sometimes|in:active,suspended']));
        Audit::log('rider_group.updated', $group);
        return ['group' => $group];
    }

    /** The group's in-charge: signs in to the console and sees only this group's riders and income. */
    public function storeGroupAdmin(Request $request, RiderGroup $group)
    {
        $this->guard($request, $group->city_id);
        $d = $request->validate(['name' => 'required|string|min:2|max:80', 'email' => 'required|email|unique:users,email',
            'phone' => 'nullable|string|max:20|unique:users,phone', 'password' => ['required', Password::min(12)->mixedCase()->numbers()->symbols()]]);
        $u = User::create(['name' => $d['name'], 'email' => strtolower($d['email']), 'phone' => $d['phone'] ?? null, 'role' => 'group_admin',
            'city_id' => $group->city_id, 'rider_group_id' => $group->id, 'password' => bcrypt($d['password'])]);
        Audit::log('group_admin.created', $u, ['group' => $group->name]);
        return response()->json(['admin' => $u->only(['id', 'name', 'email', 'status'])], 201);
    }

    public function updateGroupAdmin(Request $request, RiderGroup $group, User $user)
    {
        $this->guard($request, $group->city_id);
        if ($user->role !== 'group_admin' || $user->rider_group_id !== $group->id) abort(404);
        $d = $request->validate(['status' => 'sometimes|in:active,suspended', 'password' => ['sometimes', Password::min(12)->mixedCase()->numbers()->symbols()]]);
        if (isset($d['password'])) { $d['password'] = bcrypt($d['password']); $user->tokens()->delete(); }
        if (($d['status'] ?? null) === 'suspended') $user->tokens()->delete();
        $user->update($d);
        Audit::log('group_admin.updated', $user, ['status' => $d['status'] ?? null, 'password_reset' => isset($d['password'])]);
        return ['admin' => $user->only(['id', 'name', 'email', 'status'])];
    }
}
