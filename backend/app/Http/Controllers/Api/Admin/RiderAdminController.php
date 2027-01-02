<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\DomainException;
use App\Http\Controllers\Api\Controller;
use App\Models\City;
use App\Models\FoodOrder;
use App\Models\Rider;
use App\Services\Notifier;
use App\Support\Audit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Rider applications and accounts, reviewed by LazeePH staff (city-scoped, except the super admin). */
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

    private function guardRider(Request $request, Rider $rider): void
    {
        $this->guard($request, $rider->city_id);
    }

    /** @param array<int, true>|null $busy riders carrying an order, when the caller looked them up for a whole list */
    private function row(Rider $r, ?array $busy = null): array
    {
        return $r->publicCard() + [
            'id' => $r->id, 'status' => $r->status, 'phone' => $r->user?->phone,
            'vehicle_type' => $r->vehicle_type, 'id_type' => $r->id_type, 'id_number' => $r->id_number,
            'has_id_photo' => (bool) $r->id_photo_path, 'has_selfie' => (bool) $r->selfie_path, 'has_or' => (bool) $r->or_photo_path, 'has_cr' => (bool) $r->cr_photo_path,
            'licence_class' => $r->licence_class, 'licence_expires_on' => $r->licence_expires_on?->toDateString(), 'registration_expires_on' => $r->registration_expires_on?->toDateString(), 'review_note' => $r->review_note,
            'face_status' => $r->face_status, 'face_score' => $r->face_score, 'face_checked_at' => $r->face_checked_at?->toIso8601String(), 'approve_at' => $r->approve_at?->toIso8601String(),
            'needs_check' => $r->status === 'active' && $r->onProbation(),
            'is_online' => $r->is_online && $r->hasFreshLocation(), 'applied_at' => $r->created_at->toIso8601String(),
            'busy' => $busy !== null ? isset($busy[$r->id]) : FoodOrder::both(fn ($q) => $q->where('active_rider_id', $r->id))->exists(),
        ];
    }

    public function index(Request $request)
    {
        Rider::approveDue();
        $city = $this->cityId($request);
        $base = fn () => Rider::where('city_id', $city);
        $q = $base()->with(['user', 'city']);
        $unchecked = fn ($q) => $q->where('status', 'active')->whereNull('spot_checked_at')->where('face_status', 'passed');
        if (($s = $request->query('status')) === 'check') $unchecked($q);
        elseif ($s) $q->where('status', $s);
        $riders = $q->orderByRaw("FIELD(status, 'pending', 'active', 'suspended', 'rejected')")->latest()->limit(300)->get();
        // Who is carrying an order: one lookup for the whole list, not one per rider.
        $busy = FoodOrder::both(fn ($o) => $o->select('active_rider_id')->whereIn('active_rider_id', $riders->modelKeys()))
            ->toBase()->pluck('active_rider_id')->flip()->map(fn () => true)->all();
        return [
            'mode' => 'admin',
            'can_approve' => $request->user()->hasPermission('riders.approve'),
            'riders' => $riders->map(fn (Rider $r) => $this->row($r, $busy)),
            'counts' => $base()->select('status', DB::raw('count(*) n'))->groupBy('status')->pluck('n', 'status')->put('check', $unchecked($base())->count()),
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

    /** Staff (riders.approve) approve, reject, suspend, reactivate and spot-check riders of their city. */
    public function decide(Request $request, Rider $rider, Notifier $notifier)
    {
        $this->guardRider($request, $rider);
        $d = $request->validate(['decision' => 'required|in:approve,reject,suspend,reactivate,confirm', 'note' => 'nullable|string|max:200']);
        // Spot-check of a rider approved automatically: staff looked at the licence and the live selfie.
        if ($d['decision'] === 'confirm') {
            if ($rider->status !== 'active' || ! $rider->onProbation()) throw new DomainException('This rider does not need a check.', 'invalid_transition', 409);
            $rider->update(['spot_checked_at' => now(), 'spot_checked_by' => $request->user()->id]);
            Audit::log('rider.spot_checked', $rider);
            $notifier->notify($rider->user_id, 'rider.confirm', 'Your account is fully verified', 'You can now take every Pabakal and Padala job.');
            return ['rider' => $this->row($rider->fresh(['user']))];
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
        Audit::log('rider.'.$d['decision'], $rider, ['note' => $d['note'] ?? null]);
        $msg = ['approve' => ['You are approved', 'Go online to see delivery and Pabakal jobs.'], 'reject' => ['Application not approved', $d['note'] ?? null],
            'suspend' => ['Rider account suspended', $d['note'] ?? null], 'reactivate' => ['Rider account reactivated', 'You can go online again.']][$d['decision']];
        $notifier->notify($rider->user_id, 'rider.'.$d['decision'], $msg[0], $msg[1]);
        return ['rider' => $this->row($rider->fresh(['user']))];
    }
}
