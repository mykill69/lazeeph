<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class RiderGroup extends Model
{
    use InDomain;
    protected const DOMAIN = 'pasugo';
    use BelongsToCity;

    protected $guarded = ['id'];

    public function riders() { return $this->hasMany(Rider::class); }
}
