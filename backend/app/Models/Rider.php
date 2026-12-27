<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

/** A delivery rider (Kaon store orders and Pabakal). Must be approved before seeing or taking any job. */
class Rider extends Model
{
    use InDomain;
    protected const DOMAIN = 'pasugo';
    use BelongsToCity;

    public const VEHICLES = ['motorcycle' => 'Motorcycle', 'ebike' => 'E-bike', 'bicycle' => 'Bicycle', 'tricycle' => 'Tricycle'];
    public const LICENCE_CLASSES = ['professional' => 'Professional', 'non_professional' => 'Non-professional'];
    /** LTO licence number: one letter, then 2-2-6 digits, e.g. N01-23-456789. */
    public const LTO_LICENCE = '/^[A-Z]\d{2}-\d{2}-\d{6}$/';
    public const ID_TYPES = ["Driver's license", 'PhilSys national ID', 'Postal ID', "Voter's ID", 'UMID / SSS', 'Passport', 'Barangay ID'];

    protected $guarded = ['id'];
    protected $hidden = ['id_number', 'id_number_hash', 'id_photo_path', 'selfie_path', 'or_photo_path', 'cr_photo_path', 'device_hash'];
    protected $casts = ['id_number' => \App\Casts\Sealed::class, 'is_online' => 'boolean', 'location_at' => 'datetime', 'spoof_blocked_until' => 'datetime', 'reviewed_at' => 'datetime', 'lat' => 'float', 'lng' => 'float', 'rating_avg' => 'float', 'face_score' => 'float', 'face_checked_at' => 'datetime', 'device_bound_at' => 'datetime', 'approve_at' => 'datetime', 'spot_checked_at' => 'datetime', 'licence_expires_on' => 'date', 'registration_expires_on' => 'date'];

    /** Keyed fingerprint of an ID number, for "one licence, one account" without decrypting every row. */
    public static function idHash(?string $number): ?string
    {
        $n = strtoupper(preg_replace('/\s+/', '', (string) $number));
        return $n === '' ? null : hash_hmac('sha256', $n, 'rider-id|'.config('app.key'));
    }

    protected static function booted(): void
    {
        static::saving(function (Rider $r) {
            if ($r->isDirty('id_number')) $r->id_number_hash = self::idHash($r->id_number);
        });
    }

    /** Motorcycles and tricycles need a driver's licence and an OR/CR. */
    public static function motorised(string $vehicle): bool { return in_array($vehicle, ['motorcycle', 'tricycle'], true); }

    /** "N0123456789" or "n01 23 456789" -> "N01-23-456789". Anything else is returned cleaned, for the format check to refuse. */
    public static function licenceNumber(string $s): string
    {
        $s = strtoupper(preg_replace('/[\s-]+/', '', $s));
        return preg_match('/^[A-Z]\d{10}$/', $s) ? substr($s, 0, 3).'-'.substr($s, 3, 2).'-'.substr($s, 5) : $s;
    }

    /** Why this rider's documents don't allow work today, or null when they are fine. Riders added before these dates were asked have none. */
    public function documentProblem(): ?string
    {
        if (! self::motorised($this->vehicle_type)) return null;
        if ($this->licence_expires_on?->lt(today())) return "Your driver's licence has expired.";
        if ($this->registration_expires_on?->lt(today())) return 'Your vehicle registration (OR/CR) has expired.';
        return null;
    }

    public function user() { return $this->belongsTo(User::class); }
    public function group() { return $this->belongsTo(RiderGroup::class, 'rider_group_id'); }

    public function isActive(): bool { return $this->status === 'active' && $this->user?->status === 'active'; }

    public function hasFreshLocation(): bool
    {
        $stale = $this->city?->setting('location_stale_seconds') ?? config('trike.city_defaults.location_stale_seconds');
        return $this->location_at && $this->location_at->gt(now()->subSeconds($stale * 2));
    }

    /** Online, approved and free riders of a city (no job in hand). */
    public function scopeFree(Builder $q, int $cityId): Builder
    {
        return $q->where('riders.city_id', $cityId)->where('riders.status', 'active')->where('riders.is_online', true)
            ->whereHas('user', fn ($u) => $u->where('status', 'active'))
            ->whereNotExists(fn ($s) => $s->from((new \App\Models\FoodOrder)->getTable())->whereColumn('food_orders.active_rider_id', 'riders.id'))
            ->whereNotExists(fn ($s) => $s->from((new PasugoOrder)->getTable())->whereColumn('pasugo_orders.active_rider_id', 'riders.id'));
    }

    /** Bounding-box prefilter before the exact distance check (see Driver::scopeNear). */
    public function scopeNear(Builder $q, float $lat, float $lng, float $meters): Builder
    {
        $dLat = $meters / 111320;
        $dLng = $meters / (111320 * max(0.2, cos(deg2rad($lat))));
        return $q->whereBetween('riders.lat', [$lat - $dLat, $lat + $dLat])->whereBetween('riders.lng', [$lng - $dLng, $lng + $dLng]);
    }

    /** What a customer sees about their rider. */
    /**
     * One phone per verified rider: 'ok' on the linked phone, 'locked' on any other. The first phone seen after
     * verification is linked. Applicants and unverified riders are not locked. Without the app's device header
     * (browser testing, with app-only checks off) nothing is locked.
     */
    public function deviceState(\Illuminate\Http\Request $request): string
    {
        if ($this->status !== 'active' || $this->face_status !== 'passed') return 'ok';
        $id = (string) $request->header('X-Klik-Device');
        if (! preg_match('/^[A-Za-z0-9-]{16,64}$/', $id)) return config('trike.security.app_only') ? 'locked' : 'ok';
        $hash = hash('sha256', $id);
        if (! $this->device_hash) {
            $this->update(['device_hash' => $hash, 'device_bound_at' => now()]);
            \App\Support\Audit::log('rider.device_linked', $this);
            return 'ok';
        }
        return hash_equals($this->device_hash, $hash) ? 'ok' : 'locked';
    }

    /**
     * Account deleted (Data Privacy Act): the licence, OR/CR and face photos are deleted at once. The face data is deleted
     * too, unless staff had suspended the rider: then it is kept encrypted for config('trike.face.keep_suspended_days'),
     * only to stop them coming back under another number, and purged by trike:prune. Job records stay, without photos.
     */
    public function forgetPersonalData(): void
    {
        $suspended = $this->status === 'suspended';
        foreach (['id_photo_path', 'selfie_path', 'or_photo_path', 'cr_photo_path'] as $k) if ($this->$k) \App\Support\SecureFile::delete($this->$k);
        $this->update(['is_online' => false, 'status' => 'suspended', 'id_photo_path' => null, 'selfie_path' => null, 'or_photo_path' => null, 'cr_photo_path' => null,
            'device_hash' => null, 'id_number' => $suspended ? $this->id_number : '', 'plate_no' => null]);
        $checks = FaceCheck::where('user_id', $this->user_id);
        $suspended
            ? $checks->update(['purge_after' => now()->addDays((int) config('trike.face.keep_suspended_days', 365))])
            : $checks->update(['embedding' => null]);
    }

    /** Rider code shown to customers and staff, e.g. KAB-R00012. */
    /**
     * Approve riders whose automatic checks passed and whose waiting time is over. The licence and OR are checked
     * again first; if one expired meanwhile, the rider stays pending for staff. Runs every minute from the scheduler,
     * and also when the rider or staff open their screens (so it works on a laptop without the scheduler).
     */
    public static function approveDue(?int $riderId = null): void
    {
        static::where('status', 'pending')->where('face_status', 'passed')->whereNotNull('approve_at')->where('approve_at', '<=', now())
            ->when($riderId, fn ($q) => $q->whereKey($riderId))->limit(100)->get()
            ->each(function (Rider $r) {
                $ok = $r->documentProblem() === null;
                // Only the row still waiting is changed, so two runs at once approve (and notify) once.
                $won = static::whereKey($r->id)->where('status', 'pending')->whereNotNull('approve_at')->update($ok
                    ? ['status' => 'active', 'approve_at' => null, 'reviewed_at' => now(), 'reviewed_by' => null, 'review_note' => null, 'rider_code' => $r->rider_code ?: $r->newCode()]
                    : ['approve_at' => null]);
                if (! $won) return;
                \App\Support\Audit::log($ok ? 'rider.auto_approved' : 'rider.auto_approve_held', $r, ['problem' => $ok ? null : $r->documentProblem()]);
                if ($ok) app(\App\Services\Notifier::class)->notify($r->user_id, 'rider.approve', 'You are approved', 'Your documents are verified. Go online to see delivery and Pabakal jobs.');
            });
    }

    /** Approved automatically and not yet spot-checked by staff: limited to low-value jobs. */
    public function onProbation(): bool
    {
        // Approved by the machine (face check passed) and no person has looked yet. Suspend/reactivate don't count.
        return $this->spot_checked_at === null && $this->face_status === 'passed';
    }

    /** May this rider carry that job? On probation: no parcel or Pabakal budget above the limit. */
    public function mayCarry(FoodOrder $o): bool
    {
        if (! $o->isErrand() || ! $this->onProbation()) return true;
        $max = (float) config('trike.face.probation_max_value');
        // A parcel with no declared value could be worth anything: not for a new rider. A Pabakal without a budget is
        // fine; its receipt is capped at the same amount when bought (FoodService::purchase).
        if ($o->isPadala() && $o->declared_value === null) return false;
        return (float) ($o->declared_value ?? 0) <= $max && (float) ($o->budget ?? 0) <= $max;
    }

    public function newCode(): string { return strtoupper($this->city->code).'-R'.str_pad((string) $this->id, 5, '0', STR_PAD_LEFT); }

    public function publicCard(): array
    {
        return ['name' => $this->user?->name, 'code' => $this->rider_code, 'group' => $this->group?->name, 'group_color' => $this->group?->color,
            'vehicle' => self::VEHICLES[$this->vehicle_type] ?? $this->vehicle_type, 'plate_no' => $this->plate_no,
            'rating_avg' => round($this->rating_avg, 1), 'rating_count' => $this->rating_count, 'jobs_count' => $this->jobs_count];
    }
}
