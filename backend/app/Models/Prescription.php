<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** A photo of a doctor's prescription for a pharmacy order. Private: only the customer, that store and admins see it. Deleted after 30 days. */
class Prescription extends Model
{
    use InDomain;
    protected const DOMAIN = 'food';
    protected $guarded = ['id'];

    public function user() { return $this->belongsTo(User::class); }
}
