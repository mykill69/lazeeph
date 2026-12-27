<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** One trusted contact allowed to follow one trip live. Ends when the trip ends. */
class TripShare extends Model
{
    use InDomain;
    protected const DOMAIN = 'rides';
    protected $guarded = ['id'];
    protected $casts = ['last_viewed_at' => 'datetime'];

    public function booking() { return $this->belongsTo(Booking::class); }
    public function owner() { return $this->belongsTo(User::class, 'owner_id'); }
    public function contact() { return $this->belongsTo(User::class, 'contact_id'); }
}
