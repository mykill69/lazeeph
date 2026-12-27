<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class FoodOrderItem extends Model
{
    use InDomain;
    protected const DOMAIN = 'food';
    public $timestamps = false;
    protected $guarded = ['id'];
    protected $casts = ['unit_price' => 'float', 'line_total' => 'float'];
}
