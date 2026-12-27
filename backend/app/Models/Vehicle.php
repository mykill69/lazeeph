<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Vehicle extends Model
{
    use InDomain;
    protected const DOMAIN = 'rides';
    use BelongsToCity;

    protected $guarded = ['id'];
    protected $hidden = ['photo_path'];
    protected $casts = ['active' => 'boolean'];
    public function driver() { return $this->belongsTo(Driver::class); }
}
