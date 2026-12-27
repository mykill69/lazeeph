<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DomainException;
use App\Http\Presenters\FoodOrderView;
use App\Models\FoodOrder;
use App\Models\PasugoOrder;
use App\Models\Rider;
use App\Models\RiderGroup;
use App\Models\User;
use App\Services\Notifier;
use App\Services\FoodService;
use App\Services\MapService;
use App\Support\Audit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Illuminate\Support\Str;

/**
 * Rider app. A new rider signs in with OTP, applies with a valid ID and a selfie, and sees jobs only once the
 * Business admin approves them. Jobs: Kaon store orders (accepted by the store) and Pabakal requests, first to take wins.
 */
class RiderController extends Controller
{
    public function __construct(private FoodService $food) {}

    private function rider(Request $request, bool $mustBeActive = true): Rider
    {
        $r = Rider::with(['user', 'group', 'city'])->where('user_id', $request->user()->id)->first();
        if (! $r) abort(response()->json(['message' => 'Apply as a rider first.', 'code' => 'not_applied'], 403));
        if ($mustBeActive && $r->status !== 'active') abort(response()->json(['message' => 'Your rider account is '.$r->status.'.', 'code' => 'rider_'.$r->status], 403));
        return $r;
    }

    public function me(Request $request)
    {
        $user = $request->user()->loadMissing('city');
        $r = Rider::with('group')->where('user_id', $user->id)->first();
        if ($r?->approve_at) { Rider::approveDue($r->id); $r->refresh(); }
        $today = $r ? FoodOrder::anyKind()->where('rider_id', $r->id)->where('status', 'delivered')->whereDate('delivered_at', today()) : null;
        return [
            'user' => ['name' => $user->name, 'phone' => $user->phone, 'emergency_contact' => $user->emergency_contact],
            'rider' => $r ? $r->publicCard() + [
                'status' => $r->status, 'review_note' => $r->review_note, 'face_status' => $r->face_status, 'approve_at' => $r->approve_at?->toIso8601String(), 'vehicle_type' => $r->vehicle_type, 'group_id' => $r->rider_group_id,
                'is_online' => $r->is_online && $r->hasFreshLocation(),
                'verified' => $r->status === 'active' && $r->face_status === 'passed', 'device_ok' => $r->deviceState($request) === 'ok', 'verified_at' => $r->face_checked_at?->toIso8601String(),
                'licence_class' => $r->licence_class, 'licence_expires_on' => $r->licence_expires_on?->toDateString(),
                'licence_last4' => $r->id_number ? substr($r->id_number, -4) : null,
                'registration_expires_on' => $r->registration_expires_on?->toDateString(), 'has_orcr' => (bool) $r->or_photo_path,
                'billing_hold' => \App\Services\EarningsService::riderOnHold($r),
                'probation_max' => $r->status === 'active' && $r->onProbation() ? (int) config('trike.face.probation_max_value') : null,
            ] : null,
            'today' => $today ? ['jobs' => (clone $today)->count(), 'earned' => (float) (clone $today)->sum(\Illuminate\Support\Facades\DB::raw('delivery_fee - IF(merchant_id IS NULL, discount, 0)'))] : null,
            'vehicles' => Rider::VEHICLES, 'id_types' => Rider::ID_TYPES, 'licence_classes' => Rider::LICENCE_CLASSES, 'reads_documents' => self::readsDocuments(),
        ];
    }

    /** Apply (or re-apply after a rejection). ID details are reviewed by the Business admin and never shown to customers. */
    public function apply(Request $request)
    {
        $user = $request->user();
        $existing = Rider::where('user_id', $user->id)->first();
        if ($existing && ! in_array($existing->status, ['rejected'], true)) {
            throw new DomainException('Your application is already '.$existing->status.'.', 'already_applied', 409);
        }
        $d = $request->validate([
            'name' => 'required|string|min:2|max:80',
            // Data Privacy Act: consent to the notice on how documents are used, shown on the form.
            'privacy_consent' => 'accepted',
            'vehicle_type' => 'required|in:'.implode(',', array_keys(Rider::VEHICLES)),
            'plate_no' => 'nullable|string|max:20',
            'id_type' => 'required_unless:vehicle_type,motorcycle,tricycle|nullable|in:'.implode(',', Rider::ID_TYPES),   // motorised: always the licence
            'id_number' => (self::readsDocuments() && Rider::motorised((string) $request->input('vehicle_type')) ? 'nullable' : 'required').'|string|min:4|max:60',
            'id_photo' => 'required|image|mimes:jpg,jpeg,png,webp|max:6144',
            // With the live face check on, the selfie comes from the check (live, not from the gallery).
            'selfie' => (config('trike.face.enabled') ? 'nullable' : 'required').'|image|mimes:jpg,jpeg,png,webp|max:6144',
        ]);
        $motor = Rider::motorised($d['vehicle_type']);
        if ($motor && empty($d['plate_no'])) {
            throw new DomainException('Enter the plate number of your '.$d['vehicle_type'].'.', 'plate_required');
        }
        if ($motor && self::readsDocuments()) {
            // Motorcycle and tricycle riders: the licence, OR and CR photos are read by the document check
            // (LTO document, not expired); the number and dates come from the photos, not from typing.
            $d += $request->validate([
                'licence_class' => 'required|in:'.implode(',', array_keys(Rider::LICENCE_CLASSES)),
                'or_photo' => 'required|image|mimes:jpg,jpeg,png,webp|max:6144',
                'cr_photo' => 'required|image|mimes:jpg,jpeg,png,webp|max:6144',
            ]);
            $read = $this->readDocuments($request, ['licence' => 'id_photo', 'or' => 'or_photo', 'cr' => 'cr_photo'], $d['name']);
            $d['id_type'] = "Driver's license";
            $d['id_number'] = $read['licence']['number'];
            $d['licence_expires_on'] = $read['licence']['expires'];
            $d['registration_expires_on'] = $read['or']['valid_until'];
        } elseif ($motor) {
            // Document check off: the rider types the licence number and dates.
            $d += $request->validate([
                'licence_class' => 'required|in:'.implode(',', array_keys(Rider::LICENCE_CLASSES)),
                'licence_expires_on' => 'required|date|after_or_equal:today|before:+11 years',
                'or_photo' => 'required|image|mimes:jpg,jpeg,png,webp|max:6144',
                'cr_photo' => 'required|image|mimes:jpg,jpeg,png,webp|max:6144',
                'registration_expires_on' => 'required|date|after_or_equal:today|before:+4 years',
            ], [
                'licence_expires_on.after_or_equal' => "Your driver's licence has expired. Renew it at the LTO first.",
                'registration_expires_on.after_or_equal' => 'Your vehicle registration has expired. Renew it at the LTO first.',
            ]);
            $d['id_type'] = "Driver's license";
            $d['id_number'] = Rider::licenceNumber($d['id_number']);
            if (! preg_match(Rider::LTO_LICENCE, $d['id_number'])) {
                throw ValidationException::withMessages(['id_number' => 'Enter the licence number as printed, e.g. N01-23-456789.']);
            }
        }
        // Private storage (not under media/): only the Business admin can open these.
        // One licence, one rider account (the face check catches the same face on another account as well).
        if ($d['id_type'] === "Driver's license" && Rider::where('id_number_hash', Rider::idHash($d['id_number']))->where('user_id', '!=', $user->id)->exists()) {
            Audit::log('rider.duplicate_licence', null, ['user_id' => $user->id]);
            throw ValidationException::withMessages(['id_photo' => 'This driver\'s licence is already registered on another LazeePH rider account.']);
        }
        $store = fn ($file) => \App\Support\SecureFile::put($file, 'riders');   // encrypted
        if ($existing) foreach (['id_photo_path', 'selfie_path', 'or_photo_path', 'cr_photo_path'] as $k) if ($existing->$k) \App\Support\SecureFile::delete($existing->$k);
        $user->update(['name' => $d['name']]);
        $r = Rider::updateOrCreate(['user_id' => $user->id], [
            'city_id' => $user->city_id, 'rider_group_id' => null, 'status' => 'pending',
            'vehicle_type' => $d['vehicle_type'], 'plate_no' => ! empty($d['plate_no']) ? strtoupper(trim($d['plate_no'])) : null,
            'id_type' => $d['id_type'], 'id_number' => trim($d['id_number']),
            'id_photo_path' => $store($request->file('id_photo')),
            'licence_class' => $motor ? $d['licence_class'] : null, 'licence_expires_on' => $motor ? $d['licence_expires_on'] : null,
            'or_photo_path' => $motor ? $store($request->file('or_photo')) : null, 'cr_photo_path' => $motor ? $store($request->file('cr_photo')) : null,
            'registration_expires_on' => $motor ? $d['registration_expires_on'] : null,
            'selfie_path' => $request->hasFile('selfie') ? $store($request->file('selfie')) : null,
            'face_status' => config('trike.face.enabled') ? 'needed' : null, 'face_score' => null, 'face_checked_at' => null,
            'review_note' => null, 'reviewed_by' => null, 'reviewed_at' => null,
            'documents_consent_version' => config('trike.face.consent_version'), 'documents_consented_at' => now(),
        ]);
        Audit::log('rider.applied', $r);
        return response()->json($this->me($request), 201);
    }

    public static function readsDocuments(): bool
    {
        return (bool) config('trike.face.enabled') && (bool) config('trike.face.documents');
    }

    /**
     * Reads document photos: each must be that LTO document and not expired, and the licence must carry $name.
     * $fields maps document kind (licence | or | cr) to the upload field. Returns what was read.
     * The photos go only to the local document check (127.0.0.1) and are never kept there.
     * The OR/CR may be in another person's name (a relative's or friend's motorcycle): only the licence must be the rider's.
     */
    private function readDocuments(Request $request, array $fields, ?string $name = null): array
    {
        @set_time_limit(120);   // reading three photos takes ~15-20 s on a small server
        $b64 = fn ($k) => base64_encode((string) file_get_contents($request->file($k)->getRealPath()));
        $res = \App\Services\FaceService::post('/documents', ['documents' => array_map($b64, $fields), 'name' => $name], 90);
        $docs = $res && $res->ok() ? $res->json('documents') : null;
        if (! is_array($docs) || array_diff_key($fields, $docs)) {
            throw new DomainException('We can\'t check documents right now. Try again in a few minutes.', 'documents_check_down', 503);
        }
        $date = fn ($s) => $s ? \Carbon\Carbon::parse($s)->format('M j, Y') : '';
        $say = [
            'licence' => ['not_licence' => "This photo isn't an LTO driver's licence. Take a photo of the front of your licence.",
                'student_permit' => "A student permit can't be used. You need a driver's licence.",
                'unreadable' => "We couldn't read the licence number and expiry date. Retake the photo flat, in good light, with no glare.",
                'expired' => "Your driver's licence expired on ".$date($docs['licence']['expires'] ?? null).'. Renew it at the LTO first.',
                'name_mismatch' => "Your name must be the same as on your driver's licence."],
            'or' => ['not_or' => "This photo isn't an LTO Official Receipt (OR). Take a photo of your OR.",
                'unreadable' => "We couldn't read the \"valid until\" date on your OR. Retake the photo flat, in good light.",
                'expired' => 'Your registration expired on '.$date($docs['or']['valid_until'] ?? null).'. Renew it at the LTO first.'],
            'cr' => ['not_cr' => "This photo isn't an LTO Certificate of Registration (CR). Take a photo of your CR.",
                'unreadable' => "We couldn't read your CR. Retake the photo flat, in good light."],
        ];
        $errors = [];
        foreach ($fields as $kind => $field) {
            if (! empty($docs[$kind]['ok'])) continue;
            $reason = $docs[$kind]['reason'] ?? 'unreadable';
            $errors[$reason === 'name_mismatch' ? 'name' : $field] = $say[$kind][$reason] ?? $say[$kind]['unreadable'];
        }
        Audit::log('rider.documents_read', null, ['ok' => ! $errors, 'reasons' => array_map(fn ($d) => $d['reason'] ?? 'ok', $docs)]);
        if ($errors) throw ValidationException::withMessages($errors);
        return $docs;
    }

    /**
     * Change the vehicle: a new plate and its OR/CR, read the same way as at sign-up. The motorcycle may belong to a
     * relative or friend; the rider's own licence stays the proof of who they are.
     */
    public function vehicle(Request $request)
    {
        $r = $this->rider($request);
        if (FoodOrder::both(fn ($q) => $q->where('active_rider_id', $r->id))->exists()) throw new DomainException('Finish your current job first.', 'active_delivery', 409);
        $d = $request->validate([
            'vehicle_type' => 'required|in:motorcycle,tricycle',
            'plate_no' => 'required|string|min:2|max:20',
            'or_photo' => 'required|image|mimes:jpg,jpeg,png,webp|max:6144',
            'cr_photo' => 'required|image|mimes:jpg,jpeg,png,webp|max:6144',
            'registration_expires_on' => (self::readsDocuments() ? 'nullable' : 'required').'|date|after_or_equal:today|before:+4 years',
        ], ['registration_expires_on.after_or_equal' => 'This registration has expired. Renew it at the LTO first.']);
        if (self::readsDocuments()) $d['registration_expires_on'] = $this->readDocuments($request, ['or' => 'or_photo', 'cr' => 'cr_photo'])['or']['valid_until'];
        $store = fn ($file) => \App\Support\SecureFile::put($file, 'riders');
        $old = [$r->or_photo_path, $r->cr_photo_path];
        $r->update(['vehicle_type' => $d['vehicle_type'], 'plate_no' => strtoupper(trim($d['plate_no'])), 'registration_expires_on' => $d['registration_expires_on'],
            'or_photo_path' => $store($request->file('or_photo')), 'cr_photo_path' => $store($request->file('cr_photo'))]);
        foreach ($old as $p) if ($p) \App\Support\SecureFile::delete($p);
        Audit::log('rider.vehicle_changed', $r, ['plate_no' => $r->plate_no]);
        return $this->me($request);
    }

    public function availability(Request $request)
    {
        $r = $this->rider($request);
        $d = $request->validate(['online' => 'required|boolean', 'lat' => 'required_if:online,true|numeric|between:-90,90', 'lng' => 'required_if:online,true|numeric|between:-180,180',
            'accuracy' => 'nullable|numeric|min:0', 'mocked' => 'nullable|boolean', 'rooted' => 'nullable|boolean', 'fix_at' => 'nullable|integer']);
        if ($d['online']) {
            if ($why = $r->documentProblem()) throw new DomainException($why.' Renew it, then contact the city business office to update your documents.', 'documents_expired', 409);
            $this->assertInArea($r, (float) $d['lat'], (float) $d['lng']);
            app(\App\Services\LocationGuard::class)->check($r, (float) $d['lat'], (float) $d['lng'], $d);
            $r->update(['is_online' => true, 'lat' => $d['lat'], 'lng' => $d['lng'], 'location_at' => now()]);
        } else {
            if (FoodOrder::both(fn ($q) => $q->where('active_rider_id', $r->id))->exists()) throw new DomainException('Finish or hand back your current job before going offline.', 'active_delivery', 409);
            $r->update(['is_online' => false]);
        }
        Audit::log($d['online'] ? 'rider.online' : 'rider.offline', $r);
        return ['is_online' => $r->is_online];
    }

    public function location(Request $request)
    {
        $r = $this->rider($request);
        $d = $request->validate(['lat' => 'required|numeric|between:-90,90', 'lng' => 'required|numeric|between:-180,180', 'heading' => 'nullable|numeric|between:0,360',
            'accuracy' => 'nullable|numeric|min:0', 'mocked' => 'nullable|boolean', 'rooted' => 'nullable|boolean', 'fix_at' => 'nullable|integer']);
        if (! $r->is_online && ! FoodOrder::both(fn ($q) => $q->where('active_rider_id', $r->id))->exists()) return response()->json(['accepted' => false, 'reason' => 'offline'], 409);
        if ($r->location_at && $r->location_at->gt(now()->subSeconds(2))) return response()->json(['accepted' => false, 'reason' => 'throttled'], 202);
        $this->assertInArea($r, (float) $d['lat'], (float) $d['lng']);
        // Fake GPS, teleports, impossible jumps and old fixes (anti-spoofing).
        app(\App\Services\LocationGuard::class)->check($r, (float) $d['lat'], (float) $d['lng'], $d);
        $r->update(['lat' => $d['lat'], 'lng' => $d['lng'], 'location_at' => now(), 'heading' => isset($d['heading']) ? (int) $d['heading'] : $r->heading]);
        return ['accepted' => true];
    }

    /** The job in hand, and the board of open jobs near the rider. Customer identity and the exact drop-off stay hidden until taken. */
    public function jobs(Request $request)
    {
        $r = $this->rider($request);
        $current = FoodOrder::both(fn ($q) => $q->where('active_rider_id', $r->id))->first();
        $jobs = collect();
        if (! $current && $r->is_online && $r->lat !== null) {
            $radius = $r->city->setting('food.rider_job_radius_km') * 1000;
            $free = fn ($q) => $q->where('city_id', $r->city_id)->whereNull('active_driver_id')->whereNull('active_rider_id');
            // Food orders the kitchen accepted (food database) and open Pabakal / Padala requests (Pasugo database).
            $food = FoodOrder::with(['merchant', 'city'])->where($free)->whereIn('status', FoodOrder::CLAIMABLE)->latest('updated_at')->limit(40)->get();
            $pasugo = PasugoOrder::with('city')->where($free)->where('status', 'placed')
                // Group-only requests are shown to that group's riders.
                ->where(fn ($g) => $g->whereNull('rider_group_id')->orWhere('rider_group_id', $r->rider_group_id ?? 0))
                ->latest('updated_at')->limit(40)->get();
            $jobs = $food->concat($pasugo)
                ->map(fn ($o) => $this->food->expireIfDue($o))->filter(fn ($o) => $o->status !== 'expired' && $r->mayCarry($o))
                ->map(function ($o) use ($r) { $p = $o->pickupPoint(); return [$o, MapService::haversine($r->lat, $r->lng, $p['lat'], $p['lng'])]; })
                ->filter(fn ($x) => $x[1] <= $radius)->sortBy(fn ($x) => $x[1])->take(20)
                ->map(fn ($x) => $this->jobCard($x[0], $x[1]))->values();
        }
        return ['current' => $current ? FoodOrderView::make($current, 'rider') : null, 'jobs' => $jobs];
    }

    public function claim(Request $request, FoodOrder $order)
    {
        return ['order' => FoodOrderView::make($this->food->claim($order, $this->rider($request)), 'rider')];
    }

    public function act(Request $request, FoodOrder $order, string $action)
    {
        $r = $this->rider($request);
        if ($order->rider_id !== $r->id) abort(404);
        if ($action === 'release') { $this->food->release($order, $r); return ['order' => null]; }
        if ($action === 'purchase') {
            if (! $order->isPabakal()) abort(404);
            $d = $request->validate(['items_total' => 'required|numeric|min:1', 'receipt' => 'nullable|image|mimes:jpg,jpeg,png,webp|max:6144']);
            $path = $request->hasFile('receipt') ? \App\Support\SecureFile::put($request->file('receipt'), 'receipts') : null;
            return ['order' => FoodOrderView::make($this->food->purchase($order->load('city'), $r, (float) $d['items_total'], $path), 'rider')];
        }
        $to = ['pickup' => 'picked_up', 'deliver' => 'delivered'][$action] ?? abort(404);
        if ($to === 'picked_up' && $order->isPabakal()) throw new DomainException('Record what you paid first.', 'purchase_required');
        if ($order->isPadala()) {
            if ($to === 'delivered') {
                $code = $request->validate(['code' => 'required|string|max:6'])['code'];
                return ['order' => FoodOrderView::make($this->food->handOver($order, $r, $code), 'rider')];
            }
            // Pickup: an optional photo of the parcel as collected protects the rider if the contents are disputed.
            $request->validate(['photo' => 'nullable|image|mimes:jpg,jpeg,png,webp|max:6144']);
            $path = $request->hasFile('photo') ? \App\Support\SecureFile::put($request->file('photo'), 'parcels') : null;
            return ['order' => FoodOrderView::make($this->food->transition($order, 'picked_up', $request->user(), 'rider', null, ['photo_path' => $path]), 'rider')];
        }
        return ['order' => FoodOrderView::make($this->food->transition($order, $to, $request->user(), 'rider'), 'rider')];
    }

    public function history(Request $request)
    {
        $r = $this->rider($request, false);
        return FoodOrder::both(fn ($q) => $q->where('rider_id', $r->id)->whereIn('status', FoodOrder::TERMINAL))->latest('updated_at')->paginate(15)
            ->through(fn ($o) => FoodOrderView::make($o, 'rider'));
    }

    private function jobCard(FoodOrder $o, float $toPickup): array
    {
        $p = $o->pickupPoint();
        return [
            'id' => $o->id, 'reference' => $o->reference, 'type' => $o->type, 'status' => $o->status,
            'pickup' => ['name' => $p['name'], 'address' => $p['address'], 'lat' => $p['lat'], 'lng' => $p['lng']],
            // Drop-off to ~100 m and the area name only, until the rider takes the job.
            'drop' => ['area' => null, 'lat' => round($o->deliver_lat, 3), 'lng' => round($o->deliver_lng, 3)], // the typed address can name a house
            'to_pickup_m' => (int) round($toPickup), 'distance_m' => $o->distance_m, 'delivery_fee' => $o->delivery_fee,
            'request_text' => $o->isErrand() ? $o->request_text : null, 'budget' => $o->budget,
            'extra_stores' => $o->isPabakal() ? array_map(fn ($x) => $x['name'], $o->extra_stores ?? []) : [],
            // The other stores' places (shops, not the customer), for the map.
            'stops' => $o->isPabakal() ? array_map(fn ($x) => ['name' => $x['name'], 'lat' => (float) $x['lat'], 'lng' => (float) $x['lng'], 'items' => $x['items'] ?? null], $o->extra_stores ?? []) : [],
            'parcel' => $o->isPadala() ? ['size' => $o->parcel_size, 'fee_payer' => $o->fee_payer, 'declared_value' => $o->declared_value] : null,
            'discount' => (float) $o->discount,
            'for_my_group' => (bool) $o->rider_group_id,
            'items_count' => $o->items_count, 'subtotal' => $o->subtotal, 'total' => $o->total,
            'ready_in_min' => $o->isErrand() ? null : ($o->status === 'ready' ? 0 : max(0, (int) ceil(($o->prep_minutes ?? 0) - ($o->accepted_at?->diffInSeconds(now()) ?? 0) / 60))),
            'posted_at' => $o->updated_at->toIso8601String(),
        ];
    }

    private function assertInArea(Rider $r, float $lat, float $lng): void
    {
        $limit = $r->city->setting('service_radius_km') * 1000;
        if (MapService::haversine($r->city->map_center_lat, $r->city->map_center_lng, $lat, $lng) > $limit) {
            throw new DomainException('You are outside the service area.', 'outside_service_area');
        }
    }
}
