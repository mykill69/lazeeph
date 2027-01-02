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
 * Money rule: a store's promo comes off the goods (the store receives less). A LazeePH promo (kind platform, set by the super admin) comes off the delivery
 * fee too, but the rider still earns the full fee: LazeePH pays the discount back to them (promo_payouts), within the
 * promo's peso budget. Customers never hold a balance, so there is nothing to steal or cash out.
 * Abuse limits: one account per phone (OTP), per-person limits, total-use caps, referrals only for customers
 * new to that store, no self-referral, and a code can be checked at most a few times a minute (throttle).
 */
class PromoService
{
    public function __construct(private Notifier $notifier) {}

    /**
     * Work out the discount for an order that is about to be placed. Read-only (safe for quotes).
     * $ctx: type (store|pabakal|padala), merchant_id, subtotal, delivery_fee
     * @return array{promo: Promo, discount: float, referrer_id: ?int, label: string}
     */
    public function evaluate(User $customer, City $city, string $code, array $ctx): array
    {
        if (! $city->setting('promos.enabled')) throw new DomainException('Promos are not available right now.', 'promo_invalid');
        $code = strtoupper(trim($code));
        if (! preg_match('/^[A-Z0-9-]{3,20}$/', $code)) throw new DomainException('That code is not valid.', 'promo_invalid');

        $referrerId = null;
        $promo = Promo::with('merchant')->where('city_id', $city->id)->where('code', $code)->whereIn('kind', ['code', 'voucher', 'platform'])->first();
        if (! $promo) {
            // Not a promo code: maybe a friend's personal referral code, for this store's referral programme.
            $referrer = User::where('referral_code', $code)->where('status', 'active')->first();
            if (! $referrer) throw new DomainException('That code is not valid.', 'promo_invalid');
            if ($referrer->id === $customer->id) throw new DomainException('You can\'t use your own referral code.', 'promo_self');
            $promo = $this->ownerPromos($ctx)->where('kind', 'referral')->first();
            if (! $promo) throw new DomainException('This store has no referral reward right now.', 'promo_not_here');
            $referrerId = $referrer->id;
        }

        if ($promo->kind === 'voucher' && $promo->user_id !== $customer->id) throw new DomainException('That code is not valid.', 'promo_invalid');
        if (! $promo->isLive()) throw new DomainException('That promo has ended.', 'promo_ended');
        return $this->apply($customer, $promo, $ctx, $referrerId);
    }

    /**
     * The best LazeePH promo that applies by itself to this order (e.g. free delivery on a first order), or null.
     * Read-only, like evaluate().
     */
    public function best(User $customer, City $city, array $ctx): ?array
    {
        if (! $city->setting('promos.enabled')) return null;
        $best = null;
        $auto = Promo::where('city_id', $city->id)->where('kind', 'platform')->where('auto_apply', true)->where('active', true)->get()->filter->isLive();
        foreach ($auto as $promo) {
            try { $r = $this->apply($customer, $promo, $ctx, null); } catch (DomainException) { continue; }
            if (! $best || $r['discount'] > $best['discount']) $best = $r;
        }
        return $best;
    }

    /**
     * The voucher list at checkout, like the big delivery apps: every promo this customer could use on this order
     * (LazeePH's and this store's public codes, and their own vouchers), each with what it saves,
     * best first. Ones that only need a bigger order are listed too, greyed out with what's missing ("Add ₱50 more");
     * ones they can never use here (used up, first order only, another store) are left out. One promo per order.
     * Read-only. Private codes (other people's vouchers, referral codes) are never listed.
     */
    public function available(User $customer, City $city, array $ctx): array
    {
        if (! $city->setting('promos.enabled')) return ['best' => null, 'promos' => []];
        $store = ($ctx['type'] ?? 'store') === 'store' ? (int) ($ctx['merchant_id'] ?? 0) : 0;
        $candidates = Promo::with('merchant')->where('city_id', $city->id)->where('active', true)
            ->where(fn ($q) => $q->where('kind', 'platform')
                ->orWhere(fn ($w) => $w->where('kind', 'code')->where('merchant_id', $store ?: -1))
                ->orWhere(fn ($w) => $w->where('kind', 'voucher')->where('user_id', $customer->id)->where('merchant_id', $store ?: -1)))
            ->limit(50)->get()->filter->isLive();
        $rows = [];
        foreach ($candidates as $p) {
            $row = ['code' => $p->code, 'title' => $p->title, 'summary' => $p->describe(), 'owner' => $p->ownerName(), 'kind' => $p->kind,
                'auto' => $p->isPlatform() && $p->auto_apply, 'ends_at' => $p->ends_at?->toIso8601String()];
            try {
                $r = $this->apply($customer, $p, $ctx, null);
                $rows[] = $row + ['eligible' => true, 'discount' => $r['discount'], 'label' => $r['label'], 'reason' => null];
            } catch (DomainException $e) {
                // Show only what the customer can fix on this order (a bigger cart); hide the rest.
                if ($e->errorCode === 'promo_min_order') $rows[] = $row + ['eligible' => false, 'discount' => 0, 'label' => $p->title, 'reason' => $e->getMessage()];
            }
        }
        usort($rows, fn ($a, $b) => [$b['eligible'], $b['discount']] <=> [$a['eligible'], $a['discount']]);
        return ['best' => ($rows[0]['eligible'] ?? false) ? $rows[0]['code'] : null, 'promos' => $rows];
    }

    private function apply(User $customer, Promo $promo, array $ctx, ?int $referrerId): array
    {
        if ($promo->isPlatform()) {
            // Paid by LazeePH: for customer accounts only, so riders, drivers and staff can't order to themselves for it.
            if ($customer->role !== 'passenger') throw new DomainException('LazeePH promos are for customer accounts.', 'promo_invalid');
            if (! $promo->covers($ctx['type'] ?? 'store')) throw new DomainException('This promo is not for this service.', 'promo_not_here');
        } else {
            $this->assertFits($promo, $ctx);
        }

        $base = $promo->appliesTo() === 'subtotal' ? (float) $ctx['subtotal'] : (float) $ctx['delivery_fee'];
        if ((float) $ctx['subtotal'] < $promo->min_order) {
            throw new DomainException('Add ₱'.number_format(ceil($promo->min_order - (float) $ctx['subtotal']), 0).' more to use this (min. order ₱'.number_format($promo->min_order, 0).').', 'promo_min_order');
        }
        if ($promo->max_order && (float) $ctx['subtotal'] > $promo->max_order) {
            throw new DomainException('This promo is for orders up to ₱'.number_format($promo->max_order, 0).'.', 'promo_max_order');
        }
        if ($promo->first_order_only && ! $this->isFirstOrder($customer)) {
            throw new DomainException('This promo is for your first order only.', 'promo_new_only');
        }
        $used = PromoRedemption::where('promo_id', $promo->id)->where('user_id', $customer->id)->whereIn('status', ['applied', 'used'])->count();
        if ($used >= max(1, $promo->per_user)) throw new DomainException('You have already used this promo.', 'promo_used');
        if ($promo->new_customers_only || $promo->kind === 'referral') {
            if ($this->hasOrderedFromOwner($customer, $promo)) {
                throw new DomainException($promo->kind === 'referral' ? 'Referral rewards are for first orders with this store.' : 'This promo is for new customers only.', 'promo_new_only');
            }
        }

        $discount = $promo->discount_type === 'percent' ? $base * $promo->value / 100 : $promo->value;
        if ($promo->max_discount) $discount = min($discount, $promo->max_discount);
        $discount = round(min($discount, $base), 2);
        if ($promo->budgetLeft() !== null) $discount = round(min($discount, $promo->budgetLeft()), 2);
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
        if ($promo->first_order_only && ! $this->isFirstOrder($customer)) throw new DomainException('This promo is for your first order only.', 'promo_new_only', 409);
        if ($promo->budgetLeft() !== null && $applied['discount'] > $promo->budgetLeft() + 0.001) {
            throw new DomainException('That promo just ran out. Place the order again to see the new total.', 'promo_ended', 409);
        }
        // Query-level update (the row is locked above), so the money columns are never written from a stale model.
        Promo::whereKey($promo->id)->update(['uses_count' => DB::raw('uses_count + 1')]
            + ($promo->isPlatform() ? ['given_total' => DB::raw('given_total + '.round((float) $applied['discount'], 2))] : []));
        PromoRedemption::create(['promo_id' => $promo->id, 'user_id' => $customer->id, 'food_order_id' => $order->id,
            'phone_hash' => $promo->first_order_only ? self::phoneHash($customer->phone) : null,
            'referrer_id' => $applied['referrer_id'], 'amount' => $applied['discount']]);
    }

    /**
     * First order: never had a delivered Kaon, Pabakal or Padala order, and holds no other first-order promo
     * (on this account, or on an earlier account with the same phone number).
     */
    public function isFirstOrder(User $customer): bool
    {
        if (FoodOrder::both(fn ($q) => $q->where('customer_id', $customer->id)->where('status', 'delivered'))->exists()) return false;
        $hash = self::phoneHash($customer->phone);
        return ! PromoRedemption::whereIn('status', ['applied', 'used'])
            ->whereIn('promo_id', Promo::where('first_order_only', true)->select('id'))
            ->where(fn ($q) => $q->where('user_id', $customer->id)->when($hash, fn ($w) => $w->orWhere('phone_hash', $hash)))
            ->exists();
    }

    /** Keyed with the app key so the stored value can't be matched against a list of numbers without the server. */
    public static function phoneHash(?string $phone): ?string
    {
        return $phone ? hash_hmac('sha256', 'promo-phone:'.$phone, (string) config('app.key')) : null;
    }

    /** The order will not happen: give the use back so the customer (and the cap) can use it again. */
    public function revert(FoodOrder $order): void
    {
        $r = PromoRedemption::where('food_order_id', $order->id)->where('status', 'applied')->first();
        if (! $r) return;
        $r->update(['status' => 'reverted']);
        Promo::whereKey($r->promo_id)->where('uses_count', '>', 0)->decrement('uses_count');
        Promo::whereKey($r->promo_id)->where('kind', 'platform')->update(['given_total' => DB::raw('GREATEST(given_total - '.round((float) $r->amount, 2).', 0)')]);
    }

    /**
     * The order's fee went down below its discount (a Pabakal store removed): the discount shrinks by $cut, and so do
     * the redemption and a LazeePH promo's spent total, so the promo never pays more than the fee it covers.
     */
    public function shrink(FoodOrder $order, float $cut): void
    {
        $cut = round($cut, 2);
        if ($cut <= 0) return;
        $r = PromoRedemption::where('food_order_id', $order->id)->where('status', 'applied')->lockForUpdate()->first();
        if (! $r) return;
        $r->update(['amount' => max(0, round($r->amount - $cut, 2))]);
        Promo::whereKey($r->promo_id)->where('kind', 'platform')->update(['given_total' => DB::raw('GREATEST(given_total - '.$cut.', 0)')]);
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
            'city_id' => $p->city_id, 'kind' => 'voucher', 'merchant_id' => $p->merchant_id,
            'user_id' => $r->referrer_id, 'source_promo_id' => $p->id, 'code' => $this->uniqueCode($p->city_id, 'V'),
            'title' => 'Thanks for referring a friend', 'discount_type' => 'fixed', 'value' => $p->reward_value,
            'min_order' => 0, 'max_uses' => 1, 'per_user' => 1, 'ends_at' => now()->addDays(30),
        ]);
        Audit::log('promo.referral_reward', $voucher, ['order' => $order->reference]);
        $where = $p->merchant?->name;
        $this->notifier->notify($r->referrer_id, 'promo.voucher', 'You earned a ₱'.number_format($p->reward_value, 0).' voucher',
            "A friend used your code. Use {$voucher->code} at {$where} within 30 days.", ['url' => '/ride/account']);
    }

    /** Live public promos a customer can see on a store page (codes only; referral programmes show as a hint). */
    public function publicFor(array $ctx)
    {
        return $this->ownerPromos($ctx)->whereIn('kind', ['code', 'referral'])->get()->filter->isLive()->values();
    }

    /** Every person gets one personal code to share (for any store that runs a referral reward). */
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
     * Store-side validation and save.
     * @param array $owner ['merchant_id' => int]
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
            ->where('merchant_id', $owner['merchant_id']);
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
        return $promo->fresh('merchant');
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
        $store = ($ctx['type'] ?? 'store') === 'store' ? (int) ($ctx['merchant_id'] ?? 0) : 0;
        return Promo::with('merchant')->where('active', true)->where('merchant_id', $store ?: -1);
    }

    private function assertFits(Promo $p, array $ctx): void
    {
        $ok = $p->merchant_id && ($ctx['type'] ?? 'store') === 'store' && $p->merchant_id === (int) ($ctx['merchant_id'] ?? 0);
        if (! $ok) throw new DomainException($p->merchant_id ? 'This code is for '.$p->ownerName().' only.' : 'This code is not valid here.', 'promo_not_here');
    }

    private function hasOrderedFromOwner(User $customer, Promo $p): bool
    {
        return FoodOrder::where('customer_id', $customer->id)->where('status', 'delivered')->where('merchant_id', $p->merchant_id)->exists();
    }
}
