<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

class Driver extends Model
{
    use InDomain;
    protected const DOMAIN = 'rides';
    use BelongsToCity;

    protected $guarded = ['id'];
    protected $hidden = ['verify_token', 'photo_path', 'license_no'];
    protected $casts = [
        'license_no' => \App\Casts\Sealed::class, 'license_expiry' => 'date', 'franchise_expiry' => 'date', 'accredited_at' => 'date', 'renewal_due' => 'date',
        'is_online' => 'boolean', 'location_at' => 'datetime', 'spoof_blocked_until' => 'datetime',
        'lat' => 'float', 'lng' => 'float', 'rating_avg' => 'float',
    ];

    public function user() { return $this->belongsTo(User::class); }
    public function vehicle() { return $this->hasOne(Vehicle::class)->where('active', true); }
    public function vehicles() { return $this->hasMany(Vehicle::class); }
    public function application() { return $this->belongsTo(DriverApplication::class, 'application_id'); }

    /** Reasons this driver may not go online / receive bookings. Empty array = eligible. */
    public function ineligibilityReasons(): array
    {
        $reasons = [];
        if ($this->status !== 'active') $reasons[] = "Driver authorization is {$this->status}.";
        if ($this->user && $this->user->status !== 'active') $reasons[] = 'User account is suspended.';
        if ($this->license_expiry && $this->license_expiry->isBefore(today())) $reasons[] = "Driver's license expired.";
        if ($this->franchise_expiry && $this->franchise_expiry->isBefore(today())) $reasons[] = 'Franchise/permit expired.';
        if (! $this->vehicle) $reasons[] = 'No active registered vehicle.';
        return $reasons;
    }

    public function isEligible(): bool { return $this->ineligibilityReasons() === []; }

    public function hasFreshLocation(): bool
    {
        $stale = $this->city?->setting('location_stale_seconds') ?? config('trike.city_defaults.location_stale_seconds');
        return $this->location_at && $this->location_at->gt(now()->subSeconds($stale));
    }

    /** Online, authorised drivers with a fresh position (busy or not). */
    public function scopeOnDuty(Builder $q, City $city): Builder
    {
        return $q->where('drivers.city_id', $city->id)
            ->where('drivers.status', 'active')
            ->where('drivers.is_online', true)
            ->where('drivers.location_at', '>=', now()->subSeconds($city->setting('location_stale_seconds')))
            ->where(fn ($w) => $w->whereNull('drivers.franchise_expiry')->orWhere('drivers.franchise_expiry', '>=', today()))
            ->where('drivers.license_expiry', '>=', today())
            ->whereHas('user', fn ($u) => $u->where('status', 'active'))
            ->whereHas('vehicle');
    }

    /** Drivers that could be shown on the passenger map / receive a booking right now. */
    public function scopeAvailable(Builder $q, City $city): Builder
    {
        return $q->onDuty($city)
            ->whereNotExists(fn ($s) => $s->from((new \App\Models\Booking)->getTable())->whereColumn('bookings.active_driver_id', 'drivers.id'))
            // A rider carrying a food delivery is not offered rides until it is delivered.
            ->whereNotExists(fn ($s) => $s->from((new \App\Models\FoodOrder)->getTable())->whereColumn('food_orders.active_driver_id', 'drivers.id'));
    }

    /**
     * Cheap bounding-box filter (uses the lat/lng columns) before the exact distance check in PHP,
     * so a city with thousands of online drivers never loads them all for one search.
     */
    public function scopeNear(Builder $q, float $lat, float $lng, float $meters): Builder
    {
        $dLat = $meters / 111320;
        $dLng = $meters / (111320 * max(0.2, cos(deg2rad($lat))));
        return $q->whereBetween('drivers.lat', [$lat - $dLat, $lat + $dLat])->whereBetween('drivers.lng', [$lng - $dLng, $lng + $dLng]);
    }

    public function verifyUrl(): string
    {
        return rtrim(config('app.url'), '/').'/verify/'.$this->verify_token;
    }

    /** Public identity card. Never includes license number, address or documents. */
    public function publicProfile(): array
    {
        return [
            'driver_code' => $this->driver_code,
            'name' => $this->user?->name,
            'photo_url' => $this->photo_path ? url('api/v1/media/driver/'.$this->verify_token) : null,
            'plate_no' => $this->vehicle?->plate_no,
            'body_no' => $this->vehicle?->body_no,
            'vehicle' => trim(($this->vehicle?->color ?? '').' '.($this->vehicle?->make ?? '')) ?: null,
            'franchise_no' => $this->franchise_no,
            'rating_avg' => round($this->rating_avg, 2),
            'rating_count' => $this->rating_count,
            'trips_count' => $this->trips_count,
        ];
    }
}
