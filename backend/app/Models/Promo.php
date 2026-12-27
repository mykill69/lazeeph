<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * A discount offered by a store (on its food or goods) or by a rider group (on the delivery fee of
 * Pabakal/Padala jobs sent to that group). The owner funds it: there is no platform money and no wallet.
 *   code     a public code, e.g. KAON10
 *   referral a referral programme: a new customer types a friend's personal code (users.referral_code),
 *            gets the discount, and the friend receives a one-time voucher once the order is delivered
 *   voucher  issued to one person (referral reward); only they can use it
 */
class Promo extends Model
{
    use InDomain;
    protected const DOMAIN = 'food';
    public const KINDS = ['code', 'referral', 'voucher'];

    protected static function booted(): void
    {
        // Deal badges on the store list are cached for 30 seconds; a change shows at once.
        static::saved(fn (Promo $p) => \Cache::forget("store-deals:{$p->city_id}"));
        static::deleted(fn (Promo $p) => \Cache::forget("store-deals:{$p->city_id}"));
    }

    protected $guarded = ['id'];
    protected $casts = [
        'value' => 'float', 'max_discount' => 'float', 'reward_value' => 'float', 'min_order' => 'float',
        'new_customers_only' => 'boolean', 'active' => 'boolean', 'starts_at' => 'datetime', 'ends_at' => 'datetime',
    ];

    public function merchant() { return $this->belongsTo(Merchant::class); }
    public function riderGroup() { return $this->belongsTo(RiderGroup::class); }
    public function redemptions() { return $this->hasMany(PromoRedemption::class); }

    /** What the discount comes off: a store's goods, or a rider group's delivery fee. */
    public function appliesTo(): string { return $this->merchant_id ? 'subtotal' : 'delivery_fee'; }

    public function ownerName(): ?string { return $this->merchant_id ? $this->merchant?->name : $this->riderGroup?->name; }

    public function isLive(): bool
    {
        return $this->active && (! $this->starts_at || $this->starts_at->isPast()) && (! $this->ends_at || $this->ends_at->isFuture())
            && ($this->max_uses === null || $this->uses_count < $this->max_uses);
    }

    public function describe(): string
    {
        $off = $this->discount_type === 'percent' ? rtrim(rtrim(number_format($this->value, 2), '0'), '.').'% off' : '₱'.number_format($this->value, 0).' off';
        $on = $this->appliesTo() === 'subtotal' ? '' : ' delivery';
        $min = $this->min_order > 0 ? ' · min ₱'.number_format($this->min_order, 0) : '';
        return $off.$on.$min;
    }

    public function view(bool $owner = false): array
    {
        return [
            'id' => $this->id, 'kind' => $this->kind, 'code' => $this->code, 'title' => $this->title, 'summary' => $this->describe(),
            'discount_type' => $this->discount_type, 'value' => $this->value, 'max_discount' => $this->max_discount,
            'reward_value' => $this->reward_value, 'min_order' => $this->min_order, 'new_customers_only' => $this->new_customers_only,
            'applies_to' => $this->appliesTo(), 'owner' => $this->ownerName(),
            'merchant_id' => $this->merchant_id, 'rider_group_id' => $this->rider_group_id,
            'starts_at' => $this->starts_at?->toIso8601String(), 'ends_at' => $this->ends_at?->toIso8601String(),
            'live' => $this->isLive(),
        ] + ($owner ? [
            'max_uses' => $this->max_uses, 'per_user' => $this->per_user, 'uses_count' => $this->uses_count,
            'active' => $this->active, 'suspended_note' => $this->suspended_note,
        ] : []);
    }
}
