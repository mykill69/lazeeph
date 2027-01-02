<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

class Booking extends Model
{
    use InDomain;
    protected const DOMAIN = 'rides';
    use BelongsToCity;

    public const ACTIVE = ['pending', 'accepted', 'driver_arriving', 'arrived', 'in_progress'];
    public const TERMINAL = ['completed', 'cancelled', 'rejected', 'expired'];
    /** A ride booked ahead: no driver yet. It is dispatched like a normal booking shortly before the pickup time. */
    public const UPCOMING = ['scheduled'];

    /** Allowed status transitions: from => [to => roles allowed to perform it] */
    public const TRANSITIONS = [
        'scheduled' => ['cancelled' => ['passenger', 'admin', 'system'], 'expired' => ['system']],
        // passenger: answering a driver's extra pickup fee (agree = accepted, decline = rejected); BookingService checks one was asked.
        'pending' => ['accepted' => ['driver', 'passenger'], 'rejected' => ['driver', 'passenger'], 'expired' => ['system'],
            'cancelled' => ['passenger', 'admin', 'system']],
        // system: a passenger caught faking GPS during the booking (PassengerReliability).
        'accepted' => ['driver_arriving' => ['driver'], 'arrived' => ['driver'],
            'cancelled' => ['passenger', 'driver', 'admin', 'system']],
        'driver_arriving' => ['arrived' => ['driver'], 'cancelled' => ['passenger', 'driver', 'admin', 'system']],
        'arrived' => ['in_progress' => ['driver'], 'cancelled' => ['passenger', 'driver', 'admin', 'system']],
        // system: a trip whose driver went silent long past the expected arrival is closed (BookingService::closeAbandonedTrips).
        'in_progress' => ['completed' => ['driver', 'admin', 'system'], 'cancelled' => ['admin']],
    ];

    protected $guarded = ['id'];

    protected static function booted(): void
    {
        // Live updates: the passenger, the driver, and (while it waits for one) the city's drivers.
        static::saved(function (Booking $b) {
            if (! \App\Services\Realtime::enabled()) return;
            $ch = ['user.'.$b->passenger_id, 'driver.'.$b->driver_id, 'driver.'.$b->getOriginal('driver_id')];
            if (! $b->driver_id || $b->wasChanged('driver_id') || $b->wasChanged('status')) $ch[] = 'drivers.city.'.$b->city_id;
            \App\Services\Realtime::publish(array_filter($ch, fn ($c) => ! str_ends_with($c, '.')), 'booking', ['id' => $b->id]);
        });
    }
    protected $hidden = ['active_passenger_id', 'active_driver_id', 'idempotency_key'];
    protected $casts = [
        'pickup_lat' => 'float', 'pickup_lng' => 'float', 'dest_lat' => 'float', 'dest_lng' => 'float',
        'fare_estimate' => 'float', 'route_approximate' => 'boolean',
        'expires_at' => 'datetime', 'accepted_at' => 'datetime', 'arriving_at' => 'datetime',
        'arrived_at' => 'datetime', 'started_at' => 'datetime', 'completed_at' => 'datetime',
        'cancelled_at' => 'datetime', 'archived_at' => 'datetime', 'scheduled_at' => 'datetime',
        'stops' => 'array', 'tried_driver_ids' => 'array', 'share_ok' => 'boolean', 'pool_discount' => 'float',
        'pickup_fee_asked' => 'float', 'pickup_fee' => 'float',
        'passenger_lat' => 'float', 'passenger_lng' => 'float', 'passenger_location_at' => 'datetime',
    ];

    public function passenger() { return $this->belongsTo(User::class, 'passenger_id'); }
    public function driver() { return $this->belongsTo(Driver::class); }
    public function messages() { return $this->hasMany(Message::class); }
    public function ratings() { return $this->hasMany(Rating::class); }
    public function sosIncidents() { return $this->hasMany(SosIncident::class); }
    public function poolWith() { return $this->belongsTo(Booking::class, 'pool_with_id'); }

    /** What the passenger pays: the fare, less the Sabay discount, plus an agreed pickup fee. */
    public function fareToPay(): ?float
    {
        return $this->fare_estimate !== null ? max(0, round($this->fare_estimate - (float) $this->pool_discount)) + (float) $this->pickup_fee : null;
    }

    public function isActive(): bool { return in_array($this->status, self::ACTIVE, true); }

    public function canTransition(string $to, string $role): bool
    {
        return in_array($role, self::TRANSITIONS[$this->status][$to] ?? [], true);
    }

    public function scopeActive(Builder $q) { $q->whereIn('status', self::ACTIVE); }

    public function isParticipant(User $user): bool
    {
        return $user->id === $this->passenger_id
            || ($this->driver_id && $user->driver && $user->driver->id === $this->driver_id);
    }
}
