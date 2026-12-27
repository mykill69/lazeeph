<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Rating extends Model
{
    use InDomain;
    protected const DOMAIN = 'rides';
    use BelongsToCity;

    protected $guarded = ['id'];
    protected $casts = ['flagged' => 'boolean'];
    public function booking() { return $this->belongsTo(Booking::class); }
    public function rater() { return $this->belongsTo(User::class, 'rater_id'); }
    public function ratee() { return $this->belongsTo(User::class, 'ratee_id'); }
}
