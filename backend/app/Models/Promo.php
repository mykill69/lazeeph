<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * A discount offered by a store (on its food or goods), which the store funds, or by LazeePH (kind platform).
 *   code     a public code, e.g. KAON10
 *   referral a referral programme: a new customer types a friend's personal code (users.referral_code),
 *            gets the discount, and the friend receives a one-time voucher once the order is delivered
 *   voucher  issued to one person (referral reward); only they can use it
 *   platform run and paid for by LazeePH itself (super admin): always on the delivery fee, e.g. free delivery on a
 *            first order. Can apply automatically (no code to type) and has a peso budget. The customer pays the
 *            rider less cash and LazeePH pays the rider back (promo_payouts).
 */
class Promo extends Model
{
    use InDomain;
    protected const DOMAIN = 'food';
    public const KINDS = ['code', 'referral', 'voucher', 'platform'];
    public const SERVICES = ['store', 'pabakal', 'padala'];

    protected static function booted(): void
    {
        // Deal badges on the store list are cached for 30 seconds; a change shows at once.
        static::saved(fn (Promo $p) => \Cache::forget("store-deals:{$p->city_id}"));
        static::deleted(fn (Promo $p) => \Cache::forget("store-deals:{$p->city_id}"));
    }

    protected $guarded = ['id'];
    protected $casts = [
        'value' => 'float', 'max_discount' => 'float', 'reward_value' => 'float', 'min_order' => 'float',
        'max_order' => 'float', 'budget' => 'float', 'given_total' => 'float', 'services' => 'array',
        'auto_apply' => 'boolean', 'first_order_only' => 'boolean', 'new_customers_only' => 'boolean', 'active' => 'boolean', 'starts_at' => 'datetime', 'ends_at' => 'datetime',
    ];

    public function merchant() { return $this->belongsTo(Merchant::class); }
    public function redemptions() { return $this->hasMany(PromoRedemption::class); }

    /** What the discount comes off: a store's goods, or (LazeePH promos) the delivery fee. */
    public function appliesTo(): string { return $this->merchant_id ? 'subtotal' : 'delivery_fee'; }

    public function isPlatform(): bool { return $this->kind === 'platform'; }

    public function ownerName(): ?string
    {
        if ($this->isPlatform()) return 'LazeePH';
        return $this->merchant?->name;
    }

    /** Pesos left in a platform promo's budget (null: no budget set). */
    public function budgetLeft(): ?float
    {
        return $this->budget === null ? null : max(0, round($this->budget - $this->given_total, 2));
    }

    public function covers(string $service): bool { return ! $this->services || in_array($service, $this->services, true); }

    public function isLive(): bool
    {
        return $this->active && (! $this->starts_at || $this->starts_at->isPast()) && (! $this->ends_at || $this->ends_at->isFuture())
            && ($this->max_uses === null || $this->uses_count < $this->max_uses)
            && ($this->budget === null || $this->budgetLeft() > 0);
    }

    public function describe(): string
    {
        $free = $this->discount_type === 'percent' && $this->value >= 100 && $this->appliesTo() === 'delivery_fee';
        $off = $this->discount_type === 'percent' ? rtrim(rtrim(number_format($this->value, 2), '0'), '.').'% off' : '₱'.number_format($this->value, 0).' off';
        $on = $this->appliesTo() === 'subtotal' ? '' : ' delivery';
        $text = $free ? 'Free delivery' : $off.$on;
        if ($this->max_discount) $text .= ' (up to ₱'.number_format($this->max_discount, 0).')';
        if ($this->min_order > 0) $text .= ' · min ₱'.number_format($this->min_order, 0);
        if ($this->max_order) $text .= ' · orders up to ₱'.number_format($this->max_order, 0);
        if ($this->first_order_only) $text .= ' · first order';
        return $text;
    }

    public function view(bool $owner = false): array
    {
        return [
            'id' => $this->id, 'kind' => $this->kind, 'code' => $this->code, 'title' => $this->title, 'summary' => $this->describe(),
            'discount_type' => $this->discount_type, 'value' => $this->value, 'max_discount' => $this->max_discount,
            'reward_value' => $this->reward_value, 'min_order' => $this->min_order, 'new_customers_only' => $this->new_customers_only,
            'applies_to' => $this->appliesTo(), 'owner' => $this->ownerName(),
            'max_order' => $this->max_order, 'services' => $this->services, 'auto_apply' => (bool) $this->auto_apply,
            'first_order_only' => (bool) $this->first_order_only,
            'merchant_id' => $this->merchant_id,
            'starts_at' => $this->starts_at?->toIso8601String(), 'ends_at' => $this->ends_at?->toIso8601String(),
            'live' => $this->isLive(),
        ] + ($owner ? [
            'max_uses' => $this->max_uses, 'per_user' => $this->per_user, 'uses_count' => $this->uses_count,
            'active' => $this->active, 'suspended_note' => $this->suspended_note,
            'budget' => $this->budget, 'given_total' => $this->given_total, 'budget_left' => $this->budgetLeft(),
        ] : []);
    }
}
