<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class SafetyReport extends Model
{
    use InDomain;
    protected const DOMAIN = 'rides';
    use BelongsToCity;

    protected $guarded = ['id'];
    public function reporter() { return $this->belongsTo(User::class, 'reporter_id'); }
    public function booking() { return $this->belongsTo(Booking::class); }
}
