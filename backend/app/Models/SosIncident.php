<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class SosIncident extends Model
{
    use InDomain;
    protected const DOMAIN = 'rides';
    use BelongsToCity;

    public const STATUSES = ['new', 'acknowledged', 'assigned', 'responding', 'resolved', 'closed'];
    public const OPEN = ['new', 'acknowledged', 'assigned', 'responding'];

    protected $guarded = ['id'];
    protected $casts = [
        'lat' => 'float', 'lng' => 'float', 'driver_lat' => 'float', 'driver_lng' => 'float',
        'triggered_at' => 'datetime', 'driver_location_at' => 'datetime', 'acknowledged_at' => 'datetime',
        'resolved_at' => 'datetime', 'closed_at' => 'datetime', 'passenger_cancelled_at' => 'datetime',
        'false_alarm' => 'boolean',
    ];

    public function booking() { return $this->belongsTo(Booking::class); }
    public function passenger() { return $this->belongsTo(User::class, 'passenger_id'); }
    public function driver() { return $this->belongsTo(Driver::class); }
    public function assignee() { return $this->belongsTo(User::class, 'assigned_to'); }
    public function locations() { return $this->hasMany(SosLocationUpdate::class); }
}
