<?php

namespace App\Services;

use App\Exceptions\DomainException;
use App\Models\FoodOrder;
use App\Models\OrderMessage;
use App\Models\User;
use App\Support\Audit;
use Illuminate\Support\Facades\DB;

/**
 * The Pabakal shopping list after ordering. Things change at the store: the customer wants one more item,
 * something is out of stock, the rider suggests a substitute. Both of them may edit the list:
 *
 * - One at a time. Opening the editor takes a short lock (LOCK_MINUTES). While it is held, the other person
 *   sees who is editing and cannot open it. Saving or cancelling releases it; an abandoned lock simply runs out.
 * - Never over someone else's change. Each save names the version it started from; if the list moved on
 *   in between (e.g. the lock ran out and the other person saved), the save is refused and they reopen it.
 * - Every change is told to the other person: a "list updated" note in the chat with what was added and
 *   removed, and a notification.
 * - Only until the rider has bought the items (the order leaves "accepted"); then the receipt is what counts.
 *
 * More than one store: the list is kept per store (request_text for the first store, extra_stores[].items for
 * the others). When the customer wrote "and a McFloat from McDo" into a Jollibee order, the rider adds McDo
 * and moves that line there. Each extra store costs the customer extra_store_fee (₱20), so a store the RIDER
 * adds waits for the customer's OK ("pending") and costs nothing until then; a store the customer adds counts
 * at once. Declining puts its items back on the first store's list.
 */
class PabakalListService
{
    public const LOCK_MINUTES = 2;

    public function __construct(private Notifier $notifier, private FoodService $food) {}

    /** The extra stores, each with a stable key, its items and whether the customer has OK'd its fee. */
    public static function stores(FoodOrder $o): array
    {
        return array_values(array_map(fn ($x, $i) => [
            'key' => $x['key'] ?? 's'.($i + 1), 'name' => $x['name'], 'address' => $x['address'] ?? null,
            'lat' => (float) $x['lat'], 'lng' => (float) $x['lng'], 'items' => $x['items'] ?? null,
            'status' => $x['status'] ?? 'ok', 'added_by' => $x['added_by'] ?? 'customer',
            // The store fee agreed when this store was added: a later price change never re-prices it (null: older orders).
            'fee' => isset($x['fee']) ? (float) $x['fee'] : null,
        ], $o->extra_stores ?? [], array_keys($o->extra_stores ?? [])));
    }

    /** The list's edit state as $for (customer | rider | admin) sees it; null for orders without a list. */
    public static function state(FoodOrder $o, string $for): ?array
    {
        if (! $o->isPabakal()) return null;
        $held = $o->list_lock_by && $o->list_lock_until && $o->list_lock_until->isFuture();
        return [
            'version' => (int) $o->list_version,
            'editable' => self::editableStatus($o),
            'locked_by' => ! $held ? null : (($o->list_lock_by === $o->customer_id) === ($for === 'customer') ? 'you' : ($o->list_lock_by === $o->customer_id ? 'customer' : 'rider')),
            'lock_until' => $held ? $o->list_lock_until->toIso8601String() : null,
            'store_fee' => (float) ($p = $o->city?->setting('food.pabakal') ?? [])['extra_store_fee'] ?? 0,
            'max_stores' => (int) ($p['max_stores'] ?? 1),
            'pending' => count(array_filter(self::stores($o), fn ($x) => $x['status'] === 'pending')),
        ];
    }

    private static function editableStatus(FoodOrder $o): bool
    {
        // Before a rider takes it the customer can still change it; while the rider is buying, both can.
        return $o->isPabakal() && in_array($o->status, ['placed', 'accepted'], true);
    }

    /** Open the editor: take the lock. Returns the list to edit and its version. */
    public function lock(FoodOrder $order, User $user): FoodOrder
    {
        return DB::transaction(function () use ($order, $user) {
            $o = $order::whereKey($order->id)->lockForUpdate()->firstOrFail();
            $this->assertCanEdit($o, $user);
            if ($o->list_lock_by && $o->list_lock_by !== $user->id && $o->list_lock_until?->isFuture()) {
                $who = $o->list_lock_by === $o->customer_id ? 'The customer' : 'Your rider';
                throw new DomainException("{$who} is editing the list right now. Try again in a moment.", 'list_locked', 409);
            }
            $o->forceFill(['list_lock_by' => $user->id, 'list_lock_until' => now()->addMinutes(self::LOCK_MINUTES)])->save();
            return $o;
        });
    }

    /** Close the editor without saving. */
    public function unlock(FoodOrder $order, User $user): void
    {
        $order::whereKey($order->id)->where('list_lock_by', $user->id)->update(['list_lock_by' => null, 'list_lock_until' => null]);
    }

    /** Save the new list. $version is the one the editor was opened with. */
    /**
     * $stores (optional): the extra stores as the editor left them: [{key?, name, address?, lat, lng, items}].
     * A known key keeps its place and status (only its items change); no key = a store added now.
     */
    public function save(FoodOrder $order, User $user, string $text, int $version, ?string $note = null, ?array $stores = null): FoodOrder
    {
        $text = trim(strip_tags($text));
        $note = $note !== null ? trim(strip_tags($note)) : null;
        if (mb_strlen($text) < 3 && ! array_filter($stores ?? [], fn ($x) => mb_strlen(trim((string) ($x['items'] ?? ''))) >= 3)) {
            throw new DomainException('Write at least one item.', 'list_empty');
        }

        [$o, $parts] = DB::transaction(function () use ($order, $user, $text, $version, $stores) {
            $o = $order::whereKey($order->id)->lockForUpdate()->firstOrFail();
            $this->assertCanEdit($o, $user);
            if ($o->list_lock_by !== $user->id || ! $o->list_lock_until?->isFuture()) {
                throw new DomainException('Your editing time ran out. Open the list again to make your change.', 'list_lock_expired', 409);
            }
            if ((int) $o->list_version !== $version) {
                throw new DomainException('The list was changed by someone else. Open it again to see the latest.', 'list_changed', 409);
            }
            $old = self::stores($o);
            $before = self::lists($o->store_name, (string) $o->request_text, $old);
            $new = $stores === null ? $old : $this->mergeStores($o, $user, $old, $stores);
            $parts = self::changes($before, self::lists($o->store_name, $text, $new));
            $byName = fn ($list) => array_column($list, 'name', 'key');
            foreach (array_diff_key($byName($new), $byName($old)) as $k => $name) {
                $pending = collect($new)->firstWhere('key', $k)['status'] === 'pending';
                $parts[] = "Added store {$name}".($pending ? ' (+₱'.number_format(self::feeOf($o, collect($new)->firstWhere('key', $k)), 2).' if you OK it)' : '');
            }
            foreach (array_diff_key($byName($old), $byName($new)) as $name) $parts[] = "Removed store {$name}";
            $o->forceFill(['request_text' => $text, 'extra_stores' => $new ?: null, 'list_version' => $o->list_version + 1, 'list_lock_by' => null, 'list_lock_until' => null]);
            $this->applyFee($o);
            $o->save();
            return [$o, $parts];
        });

        if ($parts || $note) $this->announce($o, $user, $parts, $note);
        Audit::log('food.pabakal_list_changed', $o, ['version' => $o->list_version, 'changes' => count($parts), 'stores' => 1 + count($o->extra_stores ?? [])], $user);
        return $o;
    }

    /** The customer OKs the fee for a store the rider added. */
    public function approveStore(FoodOrder $order, User $user, string $key): FoodOrder
    {
        $o = $this->decide($order, $user, $key, function (FoodOrder $o, array $stores, int $i) {
            $stores[$i]['status'] = 'ok';
            $o->extra_stores = $stores;
            return 'OK\'d store '.$stores[$i]['name'].' (+₱'.number_format(self::feeOf($o, $stores[$i]), 2).')';
        });
        return $o;
    }

    /** The customer says no to a store the rider added: no fee; its items go back on the first store's list. */
    public function declineStore(FoodOrder $order, User $user, string $key): FoodOrder
    {
        return $this->decide($order, $user, $key, function (FoodOrder $o, array $stores, int $i) {
            $x = $stores[$i];
            if (trim((string) $x['items']) !== '' && self::editableStatus($o)) $o->request_text = trim($o->request_text."
".$x['items']);
            array_splice($stores, $i, 1);
            $o->extra_stores = $stores ?: null;
            $o->list_version = $o->list_version + 1;    // an editor still open on the old stores must reload
            return 'Said no to store '.$x['name'].'. Buy everything at '.$o->store_name.'.';
        });
    }

    private function decide(FoodOrder $order, User $user, string $key, callable $change): FoodOrder
    {
        [$o, $line] = DB::transaction(function () use ($order, $user, $key, $change) {
            $o = $order::whereKey($order->id)->lockForUpdate()->firstOrFail();
            if ($user->id !== $o->customer_id) abort(404);
            if (! $o->isPabakal() || ! in_array($o->status, ['placed', 'accepted', 'picked_up'], true)) {
                throw new DomainException('This order can no longer be changed.', 'list_closed', 409);
            }
            $stores = self::stores($o);
            $i = collect($stores)->search(fn ($x) => $x['key'] === $key);
            if ($i === false) throw new DomainException('That store is no longer on the order.', 'store_not_found', 404);
            if ($stores[$i]['status'] !== 'pending') throw new DomainException('You already answered for that store.', 'store_decided', 409);
            $line = $change($o, $stores, $i);
            $this->applyFee($o);
            $o->save();
            return [$o, $line];
        });
        $this->announce($o, $user, [$line], null, 'store');
        Audit::log('food.pabakal_store_decided', $o, ['line' => $line, 'extra_store_fee' => $o->extra_store_fee], $user);
        return $o;
    }

    /** Fit the editor's stores onto the saved ones. Unknown keys are new stores: checked, then pending if the rider added them. */
    private function mergeStores(FoodOrder $o, User $user, array $old, array $in): array
    {
        $byKey = collect($old)->keyBy('key');
        $isCustomer = $user->id === $o->customer_id;
        $city = $o->city ?? throw new DomainException('This order has no city.', 'no_city');
        $out = [];
        foreach ($in as $x) {
            $items = isset($x['items']) ? mb_substr(trim(strip_tags((string) $x['items'])), 0, 1000) : null;
            if (isset($x['key']) && $byKey->has($x['key'])) {
                $out[] = ['items' => $items] + $byKey[$x['key']];
                continue;
            }
            $this->food->assertReach($city, (float) $x['lat'], (float) $x['lng'], (float) $o->deliver_lat, (float) $o->deliver_lng, mb_substr(strip_tags($x['name']), 0, 80));
            $out[] = ['key' => 's'.bin2hex(random_bytes(4)), 'name' => mb_substr(strip_tags($x['name']), 0, 120),
                'address' => isset($x['address']) ? mb_substr(strip_tags($x['address']), 0, 200) : null,
                'lat' => (float) $x['lat'], 'lng' => (float) $x['lng'], 'items' => $items,
                'status' => $isCustomer ? 'ok' : 'pending', 'added_by' => $isCustomer ? 'customer' : 'rider', 'fee' => self::storeFee($o)];
        }
        $max = (int) ($city->setting('food.pabakal')['max_stores'] ?? 1);
        if (count($out) + 1 > $max) throw new DomainException("One Pabakal can cover up to {$max} stores.", 'too_many_stores');
        return array_values($out);
    }

    private static function storeFee(FoodOrder $o): float
    {
        return (float) ($o->city?->setting('food.pabakal')['extra_store_fee'] ?? 0);
    }

    /** A store's fee: the one agreed when it was added, or today's for orders from before fees were saved per store. */
    private static function feeOf(FoodOrder $o, array $store): float
    {
        return isset($store['fee']) ? (float) $store['fee'] : self::storeFee($o);
    }

    /** extra_store_fee = the fees of the stores the customer agreed to; the delivery fee and total move by the same amount. */
    private function applyFee(FoodOrder $o): void
    {
        $ok = array_filter(self::stores($o), fn ($x) => $x['status'] === 'ok');
        $new = round(array_sum(array_map(fn ($x) => self::feeOf($o, $x), $ok)), 2);
        $delta = round($new - (float) $o->extra_store_fee, 2);
        if ($delta == 0) return;
        $o->extra_store_fee = $new;
        $o->delivery_fee = round((float) $o->delivery_fee + $delta, 2);
        $o->total = round((float) $o->total + $delta, 2);
        // A promo on the delivery fee never covers more than the fee: when a store is removed, the discount shrinks
        // with it (the customer's total goes up by the same amount, back to at most the goods).
        $over = round((float) $o->discount - (float) $o->delivery_fee, 2);
        if ($o->promo_id && $over > 0) {
            $o->discount = round((float) $o->discount - $over, 2);
            $o->total = round((float) $o->total + $over, 2);
            app(PromoService::class)->shrink($o, $over);
        }
    }

    /** Every store's lines: [store name => [lines]]. */
    private static function lists(?string $main, string $text, array $stores): array
    {
        $out = [(string) ($main ?: 'Store') => self::lines($text)];
        foreach ($stores as $x) $out[$x['name']] = array_merge($out[$x['name']] ?? [], self::lines((string) $x['items']));
        return $out;
    }

    private static function lines(string $s): array
    {
        return array_values(array_filter(array_map('trim', preg_split('/\R/', $s)), fn ($l) => $l !== ''));
    }

    /** "+ item (store)", "− item (store)", and "item → moved to store" when a line left one store for another. */
    private static function changes(array $before, array $after): array
    {
        $norm = fn ($l) => mb_strtolower(preg_replace('/\s+/', ' ', $l));
        $multi = count($before) > 1 || count($after) > 1;
        $added = $removed = [];
        foreach (array_unique(array_merge(array_keys($before), array_keys($after))) as $store) {
            [$a, $r] = self::diff(implode("\n", $before[$store] ?? []), implode("\n", $after[$store] ?? []));
            foreach ($a as $l) $added[] = [$l, $store];
            foreach ($r as $l) $removed[] = [$l, $store];
        }
        $parts = [];
        foreach ($added as $ai => [$l, $store]) {
            foreach ($removed as $ri => [$rl, $rs]) {
                if ($norm($rl) === $norm($l) && $rs !== $store) { $parts[] = "{$l} → moved to {$store}"; unset($added[$ai], $removed[$ri]); break; }
            }
        }
        $tag = fn ($store) => $multi ? " ({$store})" : '';
        foreach ($added as [$l, $store]) $parts[] = "+ {$l}".$tag($store);
        foreach ($removed as [$l, $store]) $parts[] = "− {$l}".$tag($store);
        return $parts;
    }

    private function assertCanEdit(FoodOrder $o, User $user): void
    {
        $o->loadMissing('rider');
        $isCustomer = $user->id === $o->customer_id;
        $isRider = $o->rider && $o->rider->user_id === $user->id;
        if (! $isCustomer && ! $isRider) abort(404);
        if (! self::editableStatus($o)) {
            throw new DomainException($o->status === 'picked_up' ? 'The rider already bought the items, so the list can no longer change.' : 'This order can no longer be changed.', 'list_closed', 409);
        }
    }

    /** Lines added and removed (each line is one item, as people write them). */
    public static function diff(string $old, string $new): array
    {
        $lines = fn (string $s) => array_values(array_filter(array_map('trim', preg_split('/\R/', $s)), fn ($l) => $l !== ''));
        $a = $lines($old);
        $b = $lines($new);
        $norm = fn ($l) => mb_strtolower(preg_replace('/\s+/', ' ', $l));
        $an = array_map($norm, $a);
        $bn = array_map($norm, $b);
        return [
            array_values(array_filter($b, fn ($l, $i) => ! in_array($bn[$i], $an, true), ARRAY_FILTER_USE_BOTH)),
            array_values(array_filter($a, fn ($l, $i) => ! in_array($an[$i], $bn, true), ARRAY_FILTER_USE_BOTH)),
        ];
    }

    /** Tell the other person: a list note in the chat (when a rider is on it) and a notification. */
    private function announce(FoodOrder $o, User $by, array $parts, ?string $note, string $what = 'list'): void
    {
        $o->loadMissing('rider');
        $riderUser = $o->rider?->user_id;
        $other = $by->id === $o->customer_id ? $riderUser : $o->customer_id;
        $body = $what === 'store' ? implode("\n", $parts)
            : mb_strimwidth(trim('Updated the shopping list'.($parts ? ":\n".implode("\n", $parts) : '.').($note ? "\nNote: {$note}" : '')), 0, 500, '…');
        if ($riderUser) OrderMessage::create(['food_order_id' => $o->id, 'sender_id' => $by->id, 'kind' => 'list', 'body' => $body]);
        if ($other) {
            $name = strtok((string) $by->name, ' ') ?: ($by->id === $o->customer_id ? 'The customer' : 'Your rider');
            $pending = $by->id !== $o->customer_id && str_contains(implode(' ', $parts), 'if you OK it');
            $this->notifier->notify($other, 'order.list', $pending ? "{$name} added a store. OK the extra fee?" : ($what === 'store' ? "{$name} answered about a store" : "{$name} updated the shopping list"), $parts ? implode(' · ', array_slice($parts, 0, 4)) : $note, ['food_order_id' => $o->id]);
        }
    }
}
