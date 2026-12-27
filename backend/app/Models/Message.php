<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Message extends Model
{
    use InDomain;
    protected const DOMAIN = 'rides';
    const UPDATED_AT = null;
    protected $guarded = ['id'];
    protected $casts = ['read_at' => 'datetime'];
    public function booking() { return $this->belongsTo(Booking::class); }
}
