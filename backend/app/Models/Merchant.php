<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Merchant extends Model
{
    use InDomain;
    protected const DOMAIN = 'food';

    // The store list is cached for a few seconds (FoodController::merchants); a change shows at once.
    protected static function booted(): void
    {
        $forget = function (Merchant $m) {
            foreach (array_keys(self::TYPES) as $t) {
                \Cache::forget("stores:{$m->city_id}:{$t}");
                \Cache::forget("store-cats:{$m->city_id}:{$t}");
            }
            \Cache::forget("store-types:{$m->city_id}");
        };
        static::saved($forget);
        static::deleted($forget);
    }
    /** The menu customers see (categories, items, photos) is cached for a few seconds under this key. */
    public static function menuKey(int $id): string { return "store-menu:{$id}"; }
    /** Now, and again after the commit (when inside a transaction), so a read in between can't keep the old menu. */
    public static function forgetMenu(?int $id): void
    {
        if (! $id) return;
        \Cache::forget(self::menuKey($id));
        \DB::afterCommit(fn () => \Cache::forget(self::menuKey($id)));
    }

    public const TYPES = ['food' => 'Food', 'grocery' => 'Grocery', 'pharmacy' => 'Pharmacy'];

    use BelongsToCity;

    protected $guarded = ['id'];
    protected $casts = ['lat' => 'float', 'lng' => 'float', 'is_open' => 'boolean', 'billing_hold_at' => 'datetime', 'min_order' => 'float', 'rating_avg' => 'float'];

    public function owner() { return $this->belongsTo(User::class, 'owner_id'); }
    public function categories() { return $this->hasMany(MenuCategory::class)->orderBy('sort')->orderBy('id'); }
    public function items() { return $this->hasMany(MenuItem::class)->orderBy('sort')->orderBy('id'); }
    public function photos() { return $this->hasMany(MerchantPhoto::class)->orderBy('sort')->orderBy('id'); }
    public function orders() { return $this->hasMany(FoodOrder::class); }
    public function promos() { return $this->hasMany(Promo::class); }
    public function isPharmacy(): bool { return $this->store_type === 'pharmacy'; }

    /** Takes orders right now: active, switched open by the merchant, and no overdue LazeePH bill. */
    public function accepting(): bool { return $this->status === 'active' && $this->is_open && ! $this->billing_hold_at; }

    public function coverUrl(): ?string { return \App\Support\Media::url($this->cover_path); }

    public function card(?float $distance = null, ?float $fee = null): array
    {
        return [
            'id' => $this->id, 'name' => $this->name, 'slug' => $this->slug, 'category' => $this->category, 'store_type' => $this->store_type ?? 'food', 'tagline' => $this->tagline,
            'address' => $this->address, 'lat' => $this->lat, 'lng' => $this->lng, 'cover_url' => $this->coverUrl(), 'brand_color' => $this->brand_color,
            'prep_minutes' => $this->prep_minutes, 'min_order' => $this->min_order, 'is_open' => $this->accepting(),
            'rating_avg' => round($this->rating_avg, 1), 'rating_count' => $this->rating_count,
            'distance_m' => $distance !== null ? (int) round($distance) : null,
            // Kitchen time + ride at ~18 km/h on town roads, rounded up to the next 5 minutes.
            'eta_min' => $distance !== null ? (int) (ceil(($this->prep_minutes + $distance * 1.3 / 300 + 5) / 5) * 5) : null,
            'delivery_fee' => $fee,
        ];
    }
}
