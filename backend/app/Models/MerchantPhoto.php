<?php

namespace App\Models;

use App\Support\Media;
use Illuminate\Database\Eloquent\Model;

/** A photo of a store or stall (front, counter, dining area), shown on its Kaon page. */
class MerchantPhoto extends Model
{
    use InDomain;
    protected const DOMAIN = 'food';
    protected $guarded = ['id'];

    // The customer menu is cached (FoodController::merchant): a change shows at once.
    protected static function booted(): void
    {
        static::saved(fn (self $x) => Merchant::forgetMenu($x->merchant_id));
        static::deleted(fn (self $x) => Merchant::forgetMenu($x->merchant_id));
    }

    public function view(): array
    {
        return ['id' => $this->id, 'url' => Media::url($this->path), 'caption' => $this->caption];
    }
}
