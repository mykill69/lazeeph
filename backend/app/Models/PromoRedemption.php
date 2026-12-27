<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class PromoRedemption extends Model
{
    use InDomain;
    protected const DOMAIN = 'food';
    protected $guarded = ['id'];
    protected $casts = ['amount' => 'float'];

    public function promo() { return $this->belongsTo(Promo::class); }
    public function order() { return $this->belongsTo(FoodOrder::class, 'food_order_id'); }
}
