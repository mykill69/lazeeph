<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class MenuItem extends Model
{
    use InDomain;
    protected const DOMAIN = 'food';
    protected $guarded = ['id'];
    protected $casts = ['price' => 'float', 'available' => 'boolean', 'is_popular' => 'boolean', 'requires_rx' => 'boolean', 'stock' => 'integer', 'daily_stock' => 'integer', 'stock_date' => 'date'];

    // The customer menu is cached (FoodController::merchant): a change shows at once.
    protected static function booted(): void
    {
        static::saved(fn (self $x) => Merchant::forgetMenu($x->merchant_id));
        static::updated(fn (self $x) => Merchant::forgetMenu($x->merchant_id)); // increment()/decrement() fire updated, not saved
        static::deleted(fn (self $x) => Merchant::forgetMenu($x->merchant_id));
    }

    public function merchant() { return $this->belongsTo(Merchant::class); }

    /** Servings left today (null = no limit). A daily stock refills on the first look of each day. */
    public function stockLeft(): ?int
    {
        if ($this->daily_stock !== null && (! $this->stock_date || ! $this->stock_date->isToday())) {
            $this->forceFill(['stock' => $this->daily_stock, 'stock_date' => today()])->save();
        }
        return $this->stock;
    }

    /** Can customers order it right now? Off when the owner says so, or when the stock has run out. */
    public function orderable(): bool
    {
        return $this->available && ($this->stockLeft() ?? 1) > 0;
    }

    public function view(): array
    {
        $left = $this->stockLeft();
        return ['id' => $this->id, 'category_id' => $this->menu_category_id, 'name' => $this->name, 'description' => $this->description,
            'price' => $this->price, 'unit' => $this->unit, 'requires_rx' => (bool) $this->requires_rx, 'available' => $this->available && ($left ?? 1) > 0, 'switched_on' => $this->available,
            'stock' => $left, 'daily_stock' => $this->daily_stock, 'sold_out' => $left !== null && $left <= 0,
            'is_popular' => $this->is_popular, 'sort' => $this->sort, 'photo_url' => \App\Support\Media::url($this->photo_path)];
    }
}
