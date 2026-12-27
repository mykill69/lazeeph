<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** A passenger's trusted contact: a registered user who accepted, and may then follow trips the passenger shares. */
class TrustedContact extends Model
{
    protected $guarded = ['id'];
    protected $casts = ['accepted_at' => 'datetime'];

    public function user() { return $this->belongsTo(User::class); }
    public function contact() { return $this->belongsTo(User::class, 'contact_id'); }
}
