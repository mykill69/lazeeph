<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Barangay extends Model
{
    public $timestamps = false;
    protected $guarded = ['id'];
    public function city() { return $this->belongsTo(City::class); }
}
