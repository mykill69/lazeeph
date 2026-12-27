<?php

namespace App\Services;

use App\Exceptions\DomainException;
use App\Models\City;
use App\Models\FoodOrder;
use App\Models\Promo;
use App\Models\PromoRedemption;
use App\Models\User;
use App\Support\Audit;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Applies promo codes, referral codes and vouchers to Kaon / Pabakal / Padala orders.
 *
 * Money rule: a store's promo comes off the goods (the store receives less), a rider group's promo comes off the
 * delivery fee (the rider earns less). The platform never pays a peso, so there is nothing to steal or cash out.
 * Abuse limits: one account per phone (OTP), per-person limits, total-use caps, referrals only for customers
 * new to that store or group, no self-referral, and a code can be checked at most a few times a minute (throttle).
 */
class PromoService
{
    public function __construct(private Notifier $notifier) {}

    /**
     * Work out the discount for an order that is about to be placed. Read-only (safe for quotes).
     * $ctx: type (store|pabakal|padala), merchant_id, rider_group_id, subtotal, delivery_fee
     * @return array{promo: Promo, discount: float, referrer_id: ?int, label: string}
     */
    public function evaluate(User $customer, City $city, string $code, array $ctx): array
    {
        if (! $city->setting('promos.enabled')) throw new DomainException('Promos are not available right now.', 'promo_invalid');
        $code = strtoupper(trim($code));
        if (! preg_match('/^[A-Z0-9-]{3,20}$/', $code)) throw new DomainException('That code is not valid.', 'promo_invalid');

        $referrerId = null;
        $promo = Promo::with(['merchant', 'riderGroup'])->where('city_id', $city->id)->where('code', $code)->whereIn('kind', ['code', 'voucher'])->first();
        if (! $promo) {
            // Not a promo code: maybe a friend's personal referral code, for this store's or group's referral programme.
            $referrer = User::where('referral_code', $code)->where('status', 'active')->first();
            if (! $referrer) throw new DomainException('That code is not valid.', 'promo_invalid');
            if ($referrer->id === $customer->id) throw new DomainException('You can\'t use your own referral code.', 'promo_self');
            $promo = $this->ownerPromos($ctx)->where('kind', 'referral')->first();
            if (! $promo) throw new DomainException('This store or rider group has no referral reward right now.', 'promo_not_here');
            $referrerId = $referrer->id;
        }

        if ($promo->kind === 'voucher' && $promo->user_id !== $customer->id) throw new DomainException('That code is not valid.', 'promo_invalid');
        if (! $promo->isLive()) throw new DomainException('That promo has ended.', 'promo_ended');
        $this->assertFits($promo, $ctx);

        $base = $promo->appliesTo() === 'subtotal' ? (float) $ctx['subtotal'] : (float) $ctx['delivery_fee'];
        if ((float) $ctx['subtotal'] < $promo->min_order) {
            throw new DomainException('This promo needs an order of at least ₱'.number_format($promo->min_order, 0).'.', 'promo_min_order');
        }
        $used = PromoRedemption::where('promo_id', $promo->id)->where('user_id', $customer->id)->whereIn('status', ['applied', 'used'])->count();
        if ($used >= max(1, $promo->per_user)) throw new DomainException('You have already used this promo.', 'promo_used');
        if ($promo->new_customers_only || $promo->kind === 'referral') {
            if ($this->hasOrderedFromOwner($customer, $promo)) {
                throw new DomainException($promo->kind === 'referral' ? 'Referral rewards are for first orders with this store or group.' : 'This promo is for new customers only.', 'promo_new_only');
            }
        }

        $discount = $promo->discount_type === 'percent' ? $base * $promo->value / 100 : $promo->value;
        if ($promo->max_discount) $discount = min($discount, $promo->max_discount);
        $discount = round(min($discount, $base), 2);
        if ($discount <= 0) throw new DomainException('This promo does not lower this order.', 'promo_no_effect');

        return ['promo' => $promo, 'discount' => $discount, 'referrer_id' => $referrerId,
            'label' => ($promo->kind === 'referral' ? 'Referral: ' : '').$promo->title];
    }

    /** Record the redemption inside the order's transaction (the promo row is locked so caps hold under load). */
    public function redeem(array $applied, FoodOrder $order, User $customer): void
    {
        $promo = Promo::whereKey($applied['promo']->id)->lockForUpdate()->first();
        if (! $promo || ! $promo->isLive()) throw new DomainException('That promo just ended.', 'promo_ended', 409);
        $used = PromoRedemption::where('promo_id', $promo->id)->where('user_id', $customer->id)->whereIn('status', ['applied', 'used'])->lockForUpdate()->count();
        if ($used >= max(1, $promo->per_user)) throw new DomainException('You have already used this promo.', 'promo_used', 409);
        $promo->increment('uses_count');
        PromoRedemption::create(['promo_id' => $promo->id, 'user_id' => $customer->id, 'food_order_id' => $order->id,
            'referrer_id' => $applied['referrer_id'], 'amount' => $applied['discount']]);
    }

    /** The order will not happen: give the use back so the customer (and the cap) can use it again. */
    public function revert(FoodOrder $order): void
    {
        $r = PromoRedemption::where('food_order_id', $order->id)->where('status', 'applied')->first();
        if (! $r) return;
        $r->update(['status' => 'reverted']);
        Promo::whereKey($r->promo_id)->where('uses_count', '>', 0)->decrement('uses_count');
    }

    /** Delivered: the promo is used for good, and a referral pays the friend who referred with a one-time voucher. */
    public function delivered(FoodOrder $order): void
    {
        $r = PromoRedemption::with('promo')->where('food_order_id', $order->id)->where('status', 'applied')->first();
        if (! $r) return;
        $r->update(['status' => 'used']);
        $p = $r->promo;
        if (! $p || $p->kind !== 'referral' || ! $r->referrer_id || ! $p->reward_value) return;

        $voucher = Promo::create([
            'city_id' => $p->city_id, 'kind' => 'voucher', 'merchant_id' => $p->merchant_id, 'rider_group_id' => $p->rider_group_id,
            'user_id' => $r->referrer_id, 'source_promo_id' => $p->id, 'code' => $this->uniqueCode($p->city_id, 'V'),
            'title' => 'Thanks for referring a friend', 'discount_type' => 'fixed', 'value' => $p->reward_value,
            'min_order' => 0, 'max_uses' => 1, 'per_user' => 1, 'ends_at' => now()->addDays(30),
        ]);
        Audit::log('promo.referral_reward', $voucher, ['order' => $order->reference]);
        $where = $p->merchant_id ? $p->merchant?->name : $p->riderGroup?->name;
        $this->notifier->notify($r->referrer_id, 'promo.voucher', 'You earned a ₱'.number_format($p->reward_value, 0).' voucher',
            "A friend used your code. Use {$voucher->code} at {$where} within 30 days.", ['url' => '/ride/account']);
    }

    /** Live public promos a customer can see on a store page (codes only; referral programmes show as a hint). */
    public function publicFor(array $ctx)
    {
        return $this->ownerPromos($ctx)->whereIn('kind', ['code', 'referral'])->get()->filter->isLive()->values();
    }

    /** Every person gets one personal code to share (for any store or group that runs a referral reward). */
    public function referralCode(User $user): string
    {
        if ($user->referral_code) return $user->referral_code;
        for ($i = 0; $i < 5; $i++) {
            $code = 'L'.strtoupper(Str::random(6));
            if (! User::where('referral_code', $code)->exists() && ! Promo::where('code', $code)->exists()) {
                $user->forceFill(['referral_code' => $code])->save();
                return $code;
            }
        }
        throw new \RuntimeException('Could not create a referral code.');
    }

    public function uniqueCode(int $cityId, string $prefix): string
    {
        do {
            $code = $prefix.'-'.strtoupper(Str::random(6));
        } while (Promo::where('city_id', $cityId)->where('code', $code)->exists());
        return $code;
    }

    /**
     * Owner-side validation and save (stores and rider-group owners use the same rules).
     * @param array $owner ['merchant_id' => ?, 'rider_group_id' => ?]
     */
    public function save(City $city, array $owner, array $d, ?Promo $promo, User $by): Promo
    {
        $max = $city->setting('promos');
        $type = $d['discount_type'] ?? $promo?->discount_type;
        $value = (float) ($d['value'] ?? $promo?->value);
        if ($type === 'percent' && $value > $max['max_percent']) {
            throw new DomainException("A percent promo can be at most {$max['max_percent']}% off.", 'promo_too_big');
        }
        if ($type === 'fixed' && $value > $max['max_fixed']) {
            throw new DomainException('A fixed promo can be at most ₱'.number_format($max['max_fixed']).' off.', 'promo_too_big');
        }
        if (($d['kind'] ?? $promo?->kind) === 'referral' && empty($d['reward_value'])) {
            throw new DomainException('Set the reward for the friend who referred.', 'reward_required');
        }
        if (! empty($d['reward_value']) && $d['reward_value'] > $max['max_fixed']) {
            throw new DomainException('The referral reward can be at most ₱'.number_format($max['max_fixed']).'.', 'promo_too_big');
        }
        $scope = Promo::where('city_id', $city->id)->whereIn('kind', ['code', 'referral'])->where('active', true)
            ->where($owner['merchant_id'] ? 'merchant_id' : 'rider_group_id', $owner['merchant_id'] ?: $owner['rider_group_id']);
        if (! $promo && $scope->count() >= $max['max_active_per_owner']) {
            throw new DomainException("You can run up to {$max['max_active_per_owner']} promos at once. Switch one off first.", 'too_many_promos');
        }
        if (($d['kind'] ?? $promo?->kind) === 'referral' && (clone $scope)->where('kind', 'referral')->when($promo, fn ($q) => $q->whereKeyNot($promo->id))->exists()) {
            throw new DomainException('You already have a referral reward. Edit that one instead.', 'referral_exists');
        }
        if (! empty($d['code'])) {
            $d['code'] = strtoupper(trim($d['code']));
            $taken = Promo::where('city_id', $city->id)->where('code', $d['code'])->when($promo, fn ($q) => $q->whereKeyNot($promo->id))->exists()
                || User::where('referral_code', $d['code'])->exists();
            if ($taken) throw new DomainException('That code is already used. Pick another.', 'code_taken');
        }

        $fields = collect($d)->only(['title', 'code', 'discount_type', 'value', 'max_discount', 'reward_value', 'min_order',
            'new_customers_only', 'max_uses', 'per_user', 'starts_at', 'ends_at', 'active'])->all();
        // A blank code means "make one for me" on create and "keep it" on edit, never "no code".
        if (empty($fields['code'])) unset($fields['code']);
        if (($d['kind'] ?? $promo?->kind) === 'referral') unset($fields['code']);
        if ($promo) {
            if ($promo->suspended_note && ! empty($fields['active'])) {
                throw new DomainException('The Business office switched this promo off: '.$promo->suspended_note, 'promo_suspended', 403);
            }
            $promo->update($fields);
        } else {
            $kind = $d['kind'] ?? 'code';
            $promo = Promo::create($fields + $owner + ['city_id' => $city->id, 'kind' => $kind, 'created_by' => $by->id,
                'code' => $kind === 'referral' ? null : ($fields['code'] ?? $this->uniqueCode($city->id, 'P'))]);
        }
        Audit::log('promo.saved', $promo, ['owner' => $owner], $by);
        return $promo->fresh(['merchant', 'riderGroup']);
    }

    public static function rules(bool $creating): array
    {
        $req = $creating ? 'required' : 'sometimes';
        return [
            'kind' => ($creating ? 'nullable' : 'prohibited').'|in:code,referral',
            'title' => "{$req}|string|min:3|max:80", 'code' => 'nullable|string|regex:/^[A-Za-z0-9-]{4,16}$/',
            'discount_type' => "{$req}|in:percent,fixed", 'value' => "{$req}|numeric|min:1",
            'max_discount' => 'nullable|numeric|min:1', 'reward_value' => 'nullable|numeric|min:1', 'min_order' => 'nullable|numeric|min:0|max:100000',
            'new_customers_only' => 'sometimes|boolean', 'max_uses' => 'nullable|integer|min:1|max:100000', 'per_user' => 'sometimes|integer|min:1|max:10',
            'starts_at' => 'nullable|date', 'ends_at' => 'nullable|date|after:now', 'active' => 'sometimes|boolean',
        ];
    }

    private function ownerPromos(array $ctx)
    {
        $q = Promo::with(['merchant', 'riderGroup'])->where('active', true);
        if (($ctx['type'] ?? 'store') === 'store') return $q->where('merchant_id', $ctx['merchant_id'] ?? 0);
        return $q->where('rider_group_id', $ctx['rider_group_id'] ?? 0);
    }

    private function assertFits(Promo $p, array $ctx): void
    {
        $type = $ctx['type'] ?? 'store';
        $ok = $p->merchant_id ? ($type === 'store' && $p->merchant_id === (int) ($ctx['merchant_id'] ?? 0))
            : ($type !== 'store' && $p->rider_group_id && $p->rider_group_id === (int) ($ctx['rider_group_id'] ?? 0));
        if (! $ok) {
            throw new DomainException($p->merchant_id ? 'This code is for '.$p->ownerName().' only.'
                : 'This code is for '.$p->ownerName().' riders. Send your request to that group to use it.', 'promo_not_here');
        }
    }

    private function hasOrderedFromOwner(User $customer, Promo $p): bool
    {
        if ($p->merchant_id) return FoodOrder::where('customer_id', $customer->id)->where('status', 'delivered')->where('merchant_id', $p->merchant_id)->exists();
        $riders = \App\Models\Rider::where('rider_group_id', $p->rider_group_id)->select('id');
        return FoodOrder::both(fn ($q) => $q->where('customer_id', $customer->id)->where('status', 'delivered')->whereIn('rider_id', $riders))->exists();
    }
}
