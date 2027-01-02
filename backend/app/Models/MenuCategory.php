<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class MenuCategory extends Model
{
    use InDomain;
    protected const DOMAIN = 'food';
    public $timestamps = false;
    protected $guarded = ['id'];

    // The customer menu is cached (FoodController::merchant): a change shows at once.
    protected static function booted(): void
    {
        static::saved(fn (self $x) => Merchant::forgetMenu($x->merchant_id));
        static::deleted(fn (self $x) => Merchant::forgetMenu($x->merchant_id));
    }
}
