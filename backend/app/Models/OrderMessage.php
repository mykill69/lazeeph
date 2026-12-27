<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class OrderMessage extends Model
{
    use InDomain;
    protected const DOMAIN = 'pasugo';
    public const UPDATED_AT = null;
    protected $guarded = ['id'];
    protected $casts = ['read_at' => 'datetime'];
}
