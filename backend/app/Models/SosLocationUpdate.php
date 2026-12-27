<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class SosLocationUpdate extends Model
{
    use InDomain;
    protected const DOMAIN = 'rides';
    const UPDATED_AT = null;
    protected $guarded = ['id'];
    protected $casts = ['lat' => 'float', 'lng' => 'float'];
}
