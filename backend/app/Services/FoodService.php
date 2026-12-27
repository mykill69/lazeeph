<?php

namespace App\Services;

use App\Exceptions\DomainException;
use App\Models\Booking;
use App\Models\City;
use App\Models\Driver;
use App\Models\FoodOrder;
use App\Models\MenuItem;
use App\Models\PasugoOrder;
use App\Models\Merchant;
use App\Models\Prescription;
use App\Models\Promo;
use App\Models\Rider;
use App\Models\RiderGroup;
use App\Models\OrderMessage;
use App\Models\User;
use App\Support\Audit;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Kaon order lifecycle, for two kinds of order:
 *
 * store (a partner store with a menu):
 *   placed ─store accept→ accepted ─store ready→ ready ─courier pickup→ picked_up ─courier deliver→ delivered
 *   A courier (delivery rider, or an accredited tricycle driver) takes the job any time in accepted/ready.
 *
 * pabakal ("buy it for me", any stall, no merchant account):
 *   placed ─rider takes it→ accepted ─rider buys, records receipt→ picked_up ─rider deliver→ delivered
 *   Only verified delivery riders take Pabakal jobs (they front the cash), first come, first served.
 *
 * Either kind: placed → cancelled (customer) | expired (nobody answered). Store orders can also be rejected/cancelled
 * by the store. A Pabakal customer may cancel until the rider has bought the items.
 * Prices on store orders always come from the menu on the server; the app only sends ids and quantities.
 */
class FoodService
{
    public function __construct(private MapService $maps, private Notifier $notifier, private PromoService $promos, private EarningsService $earnings) {}

    public function deliveryFee(City $city, int $meters): float
    {
        $f = $city->setting('food');
        $km = $meters / 1000;
        return (float) round($f['delivery_base'] + max(0, ceil($km - $f['base_km'])) * $f['per_km']);
    }

    /** Straight-line estimate used for list cards (the real fee uses the road route at checkout). */
    public function estimateFee(City $city, float $straightMeters): float
    {
        return $this->deliveryFee($city, (int) round($straightMeters * 1.3));
    }

    // ------------------------------------------------------------------ store orders

    /** @return array{merchant: Merchant, lines: array, subtotal: float, delivery_fee: float, total: float, distance_m: int, items_count: int, approximate: bool} */
    public function quote(City $city, Merchant $merchant, array $items, float $lat, float $lng): array
    {
        $food = $city->setting('food');
        if (empty($food['enabled'])) throw new DomainException('Food delivery is not available in this city yet.', 'food_disabled');
        if ($merchant->city_id !== $city->id) throw new DomainException('This store is not in your city.', 'merchant_not_found', 404);
        if (! $merchant->accepting()) throw new DomainException("{$merchant->name} is closed right now.", 'merchant_closed', 409);
        $this->assertReach($city, $merchant->lat, $merchant->lng, $lat, $lng, $merchant->name);

        $qty = collect($items)->groupBy('id')->map(fn ($rows) => [
            'qty' => (int) $rows->sum('qty'),
            'note' => $rows->pluck('note')->filter()->implode('; ') ?: null,
        ]);
        if ($qty->isEmpty()) throw new DomainException('Your cart is empty.', 'empty_cart');
        if ($qty->count() > $food['max_lines']) throw new DomainException('Too many different items in one order.', 'cart_too_big');

        $menu = MenuItem::where('merchant_id', $merchant->id)->whereIn('id', $qty->keys())->get()->keyBy('id');
        $lines = [];
        foreach ($qty as $id => $row) {
            $item = $menu->get($id);
            if (! $item) throw new DomainException('An item in your cart is no longer on the menu.', 'item_unavailable', 409, ['item_id' => (int) $id]);
            if (! $item->orderable()) throw new DomainException("{$item->name} is sold out.", 'item_unavailable', 409, ['item_id' => (int) $id]);
            if (($left = $item->stockLeft()) !== null && $row['qty'] > $left) throw new DomainException("Only {$left} {$item->name} left today.", 'not_enough_stock', 409, ['item_id' => (int) $id, 'left' => $left]);
            if ($row['qty'] < 1 || $row['qty'] > $food['max_qty']) throw new DomainException("You can order 1 to {$food['max_qty']} of {$item->name}.", 'invalid_qty');
            $lines[] = ['menu_item_id' => $item->id, 'name' => $item->name, 'unit_price' => $item->price, 'qty' => $row['qty'],
                'note' => $row['note'] ? mb_substr($row['note'], 0, 120) : null, 'line_total' => round($item->price * $row['qty'], 2)];
        }
        $subtotal = round(array_sum(array_column($lines, 'line_total')), 2);
        if ($subtotal < $merchant->min_order) {
            throw new DomainException('Minimum order at '.$merchant->name.' is ₱'.number_format($merchant->min_order, 0).'.', 'below_min_order');
        }

        $route = $this->maps->route($merchant->lat, $merchant->lng, $lat, $lng);
        $fee = $this->deliveryFee($city, (int) $route['distance_m']);
        return ['merchant' => $merchant, 'lines' => $lines, 'subtotal' => $subtotal, 'delivery_fee' => $fee, 'total' => round($subtotal + $fee, 2),
            'distance_m' => (int) $route['distance_m'], 'items_count' => (int) array_sum(array_column($lines, 'qty')), 'approximate' => (bool) $route['approximate']];
    }

    /** @return array{0: FoodOrder, 1: bool} */
    public function place(User $customer, City $city, Merchant $merchant, array $data, string $key): array
    {
        if ($existing = $this->replay($customer, $key)) return [$existing, false];
        $q = $this->quote($city, $merchant, $data['items'], (float) $data['lat'], (float) $data['lng']);
        $rx = $this->prescriptionFor($customer, $merchant, $q['lines'], $data['prescription_id'] ?? null);
        $promo = $this->promoFor($customer, $city, $data['promo_code'] ?? null,
            ['type' => 'store', 'merchant_id' => $merchant->id, 'subtotal' => $q['subtotal'], 'delivery_fee' => $q['delivery_fee']]);
        [$order, $created] = $this->insert($customer, $key, function () use ($customer, $city, $merchant, $data, $key, $q, $promo, $rx) {
            $order = FoodOrder::create([
                'reference' => $this->reference($city), 'type' => 'store',
                'city_id' => $city->id, 'merchant_id' => $merchant->id, 'customer_id' => $customer->id, 'status' => 'placed',
                'subtotal' => $q['subtotal'], 'delivery_fee' => $q['delivery_fee'], 'items_count' => $q['items_count'],
                'total' => round($q['total'] - ($promo['discount'] ?? 0), 2), 'promo_id' => $promo['promo']->id ?? null,
                'discount' => $promo['discount'] ?? 0, 'prescription_id' => $rx?->id,
                'distance_m' => $q['distance_m'], 'deliver_lat' => $data['lat'], 'deliver_lng' => $data['lng'],
                'deliver_address' => $data['address'] ?? null, 'deliver_note' => $data['deliver_note'] ?? null,
                'customer_note' => $data['customer_note'] ?? null, 'idempotency_key' => $key,
            ]);
            $this->takeStock($q['lines']);
            $order->items()->createMany($q['lines']);
            if ($promo) $this->promos->redeem($promo, $order, $customer);
            if ($rx) $rx->update(['food_order_id' => $order->id]);
            return $order;
        });
        if ($created) {
            Audit::log('food.placed', $order, ['merchant_id' => $merchant->id, 'total' => $order->total, 'promo' => $promo['promo']->id ?? null], $customer);
            if ($merchant->owner_id) {
                $this->notifier->notify($merchant->owner_id, 'food.new', 'New order '.$order->reference.($rx ? ' · check the prescription' : ''),
                    $order->items_count.' item'.($order->items_count > 1 ? 's' : '').' · ₱'.number_format($order->subtotal, 0), ['food_order_id' => $order->id]);
            }
        }
        return [$order, $created];
    }

    // ------------------------------------------------------------------ Pabakal

    /** Delivery estimate for a Pabakal request (store pin → customer, plus the buying fee). */
    /**
     * Fee for a Pabakal: the road distance from the (first) store to the customer, the buying fee, and a flat fee
     * for each extra store ($extra: [['lat' =>, 'lng' =>], ...]), up to max_stores stores in all.
     */
    public function pabakalQuote(City $city, float $storeLat, float $storeLng, float $lat, float $lng, array $extra = []): array
    {
        $p = $city->setting('food.pabakal');
        if (empty($p['enabled']) || ! $city->setting('food.enabled')) throw new DomainException('Pabakal is not available in this city yet.', 'pabakal_disabled');
        $max = (int) ($p['max_stores'] ?? 1);
        if (count($extra) + 1 > $max) throw new DomainException("One Pabakal can cover up to {$max} stores.", 'too_many_stores');
        $this->assertReach($city, $storeLat, $storeLng, $lat, $lng, 'That store');
        foreach ($extra as $x) $this->assertReach($city, (float) $x['lat'], (float) $x['lng'], $lat, $lng, 'Store '.($x['name'] ?? ''));
        $route = $this->maps->route($storeLat, $storeLng, $lat, $lng);
        $perStore = (float) ($p['extra_store_fee'] ?? 0);
        $extraFee = round($perStore * count($extra), 2);
        $fee = $this->deliveryFee($city, (int) $route['distance_m']) + (float) $p['buy_fee'] + $extraFee;
        return ['delivery_fee' => $fee, 'buy_fee' => (float) $p['buy_fee'], 'distance_m' => (int) $route['distance_m'], 'approximate' => (bool) $route['approximate'],
            'max_budget' => (float) $p['max_budget'], 'extra_store_fee' => $perStore, 'extra_fee' => $extraFee, 'max_stores' => $max];
    }

    /** @return array{0: FoodOrder, 1: bool} */
    public function placePabakal(User $customer, City $city, array $d, string $key): array
    {
        if ($existing = $this->replay($customer, $key)) return [$existing, false];
        $p = $city->setting('food.pabakal');
        $budget = isset($d['budget']) ? (float) $d['budget'] : null;   // optional: the receipt sets the real amount
        if ($budget !== null && $budget > $p['max_budget']) {
            throw new DomainException('Pabakal is for orders up to ₱'.number_format($p['max_budget']).' because the rider pays first. Split bigger orders.', 'budget_too_high');
        }
        $limit = function () use ($customer, $p) {
            $open = PasugoOrder::where('customer_id', $customer->id)->where('type', 'pabakal')->whereIn('status', FoodOrder::OPEN)->count();
            if ($open >= $p['max_open']) throw new DomainException("You already have {$open} Pabakal requests in progress.", 'too_many_open_orders', 409);
        };
        $limit();
        // Each extra store keeps its own list ("items"); the first store's list is request_text.
        $extra = array_values(array_map(fn ($x, $i) => ['key' => 's'.($i + 1), 'name' => strip_tags($x['name']), 'address' => isset($x['address']) ? strip_tags($x['address']) : null,
            'lat' => (float) $x['lat'], 'lng' => (float) $x['lng'], 'items' => isset($x['items']) && trim($x['items']) !== '' ? trim(strip_tags($x['items'])) : null,
            'status' => 'ok', 'added_by' => 'customer'], $d['extra_stores'] ?? [], array_keys($d['extra_stores'] ?? [])));
        $q = $this->pabakalQuote($city, (float) $d['store_lat'], (float) $d['store_lng'], (float) $d['lat'], (float) $d['lng'], $extra);
        $group = $this->groupFor($city, $d['rider_group_id'] ?? null);
        $promo = $this->promoFor($customer, $city, $d['promo_code'] ?? null,
            ['type' => 'pabakal', 'rider_group_id' => $group?->id, 'subtotal' => $budget ?? 0, 'delivery_fee' => $q['delivery_fee']]);

        [$order, $created] = $this->insert($customer, $key, function () use ($customer, $city, $d, $key, $q, $group, $promo, $budget, $extra, $limit) {
            $limit();   // again, under the customer lock: two taps at once can't both pass
            $o = PasugoOrder::create([
                'rider_group_id' => $group?->id,
                'reference' => $this->reference($city), 'type' => 'pabakal', 'city_id' => $city->id, 'merchant_id' => null, 'customer_id' => $customer->id,
                'status' => 'placed', 'store_name' => $d['store_name'], 'store_address' => $d['store_address'] ?? null,
                'store_lat' => $d['store_lat'], 'store_lng' => $d['store_lng'], 'request_text' => $d['request_text'], 'budget' => $budget,
                'extra_stores' => $extra ?: null, 'extra_store_fee' => $q['extra_fee'],
                'subtotal' => $budget ?? 0, 'delivery_fee' => $q['delivery_fee'], 'items_count' => 1,
                'total' => round(($budget ?? 0) + $q['delivery_fee'] - ($promo['discount'] ?? 0), 2),
                'promo_id' => $promo['promo']->id ?? null, 'discount' => $promo['discount'] ?? 0,
                'distance_m' => $q['distance_m'], 'deliver_lat' => $d['lat'], 'deliver_lng' => $d['lng'], 'deliver_address' => $d['address'] ?? null,
                'deliver_note' => $d['deliver_note'] ?? null, 'idempotency_key' => $key,
            ]);
            if ($promo) $this->promos->redeem($promo, $o, $customer);
            return $o;
        });
        if ($created) {
            Audit::log('food.pabakal_placed', $order, ['budget' => $order->budget, 'group' => $group?->name], $customer);
            $group ? $this->tellGroup($order, $group) : $this->tellFreeRiders($order, 'Pabakal request', "{$order->store_name} · ₱".number_format($order->delivery_fee, 0).' fee');
        }
        return [$order, $created];
    }

    // ------------------------------------------------------------------ Padala (parcels)

    /** Fee for a parcel: the road distance fee plus a size surcharge. */
    public function padalaQuote(City $city, float $fromLat, float $fromLng, float $lat, float $lng, string $size): array
    {
        $p = $city->setting('food.padala');
        if (empty($p['enabled'])) throw new DomainException('Padala is not available in this city yet.', 'padala_disabled');
        if (! array_key_exists($size, $p['size_fee'])) throw new DomainException('Choose a parcel size.', 'invalid_size');
        $this->assertReach($city, $fromLat, $fromLng, $lat, $lng, 'The pickup point');
        if (MapService::haversine($fromLat, $fromLng, $lat, $lng) < 50) throw new DomainException('Pickup and drop-off are the same place.', 'trip_too_short');
        $route = $this->maps->route($fromLat, $fromLng, $lat, $lng);
        $fee = $this->deliveryFee($city, (int) $route['distance_m']) + (float) $p['size_fee'][$size];
        return ['delivery_fee' => $fee, 'size_fee' => (float) $p['size_fee'][$size], 'distance_m' => (int) $route['distance_m'],
            'approximate' => (bool) $route['approximate'], 'max_value' => (float) $p['max_value'], 'sizes' => $p['size_fee']];
    }

    /**
     * A parcel from the sender (the customer, or anyone they name at the pickup point) to a receiver.
     * The receiver gets a 4-digit code from the sender and tells it to the rider on handover: the job only
     * completes with that code (or when the sender confirms in the app), so a parcel cannot be "delivered" on paper.
     * @return array{0: FoodOrder, 1: bool}
     */
    public function placePadala(User $customer, City $city, array $d, string $key): array
    {
        if ($existing = $this->replay($customer, $key)) return [$existing, false];
        $p = $city->setting('food.padala');
        if ((float) ($d['declared_value'] ?? 0) > $p['max_value']) {
            throw new DomainException('Padala is for parcels worth up to ₱'.number_format($p['max_value']).'. Send valuables in person.', 'value_too_high');
        }
        $limit = function () use ($customer, $p) {
            $open = PasugoOrder::where('customer_id', $customer->id)->where('type', 'padala')->whereIn('status', FoodOrder::OPEN)->count();
            if ($open >= $p['max_open']) throw new DomainException("You already have {$open} parcels on the way.", 'too_many_open_orders', 409);
        };
        $limit();
        $q = $this->padalaQuote($city, (float) $d['pickup_lat'], (float) $d['pickup_lng'], (float) $d['lat'], (float) $d['lng'], $d['parcel_size']);
        $group = $this->groupFor($city, $d['rider_group_id'] ?? null);
        $promo = $this->promoFor($customer, $city, $d['promo_code'] ?? null,
            ['type' => 'padala', 'rider_group_id' => $group?->id, 'subtotal' => 0, 'delivery_fee' => $q['delivery_fee']]);

        [$order, $created] = $this->insert($customer, $key, function () use ($customer, $city, $d, $key, $q, $group, $promo, $limit) {
            $limit();
            $o = PasugoOrder::create([
                'rider_group_id' => $group?->id, 'reference' => $this->reference($city), 'type' => 'padala', 'city_id' => $city->id,
                'merchant_id' => null, 'customer_id' => $customer->id, 'status' => 'placed',
                'store_name' => $d['pickup_name'], 'store_address' => $d['pickup_address'] ?? null,
                'store_lat' => $d['pickup_lat'], 'store_lng' => $d['pickup_lng'], 'request_text' => $d['description'],
                'receiver_name' => $d['receiver_name'], 'receiver_phone' => $d['receiver_phone'], 'parcel_size' => $d['parcel_size'],
                'declared_value' => $d['declared_value'] ?? null, 'fee_payer' => $d['fee_payer'],
                'handover_code' => str_pad((string) random_int(0, 9999), 4, '0', STR_PAD_LEFT),
                'subtotal' => 0, 'delivery_fee' => $q['delivery_fee'], 'items_count' => 1,
                'total' => round($q['delivery_fee'] - ($promo['discount'] ?? 0), 2),
                'promo_id' => $promo['promo']->id ?? null, 'discount' => $promo['discount'] ?? 0,
                'distance_m' => $q['distance_m'], 'deliver_lat' => $d['lat'], 'deliver_lng' => $d['lng'], 'deliver_address' => $d['address'] ?? null,
                'deliver_note' => $d['deliver_note'] ?? null, 'idempotency_key' => $key,
            ]);
            if ($promo) $this->promos->redeem($promo, $o, $customer);
            return $o;
        });
        if ($created) {
            Audit::log('food.padala_placed', $order, ['size' => $order->parcel_size, 'group' => $group?->name], $customer);
            $body = "Parcel from {$order->store_name} · ₱".number_format($order->delivery_fee, 0).' fee';
            $group ? $this->tellGroup($order, $group) : $this->tellFreeRiders($order, 'Padala request', $body);
        }
        return [$order, $created];
    }

    /** The rider hands the parcel over: the receiver's code must match. Five wrong tries locks it until the sender confirms. */
    public function handOver(FoodOrder $order, Rider $rider, string $code): FoodOrder
    {
        $o = $order::whereKey($order->id)->first();
        if (! $o->isPadala() || $o->status !== 'picked_up' || $o->active_rider_id !== $rider->id) {
            throw new DomainException('This parcel is not on the way with you.', 'invalid_transition', 409);
        }
        // Use up a try BEFORE comparing, in one atomic step: many guesses sent at once can't all get under the limit.
        $won = $order::whereKey($o->id)->where('handover_tries', '<', 5)->increment('handover_tries');
        if (! $won) {
            throw new DomainException('Too many wrong codes. Ask the sender to confirm delivery in their app.', 'handover_locked', 423);
        }
        if (! hash_equals((string) $o->handover_code, trim($code))) {
            $left = 5 - (int) $order::whereKey($o->id)->value('handover_tries');
            Audit::log('food.handover_wrong_code', $o, ['tries' => 5 - $left], $rider->user);
            throw new DomainException("Wrong code. {$left} tr".($left === 1 ? 'y' : 'ies').' left. Ask the receiver for the 4-digit code from the sender.', 'wrong_code', 422, ['tries_left' => $left]);
        }
        return $this->transition($o, 'delivered', $rider->user, 'rider');
    }

    /** The customer asked for one group: every active member hears about it, like a message to the group chat. */
    private function tellGroup(FoodOrder $o, RiderGroup $g): void
    {
        Rider::where('city_id', $o->city_id)->where('rider_group_id', $g->id)->where('status', 'active')
            ->whereHas('user', fn ($u) => $u->where('status', 'active'))->limit(100)->get()
            ->each(fn ($r) => $this->notifier->notify($r->user_id, 'food.job', ($o->isPadala() ? 'Padala' : 'Pabakal')." for {$g->name}",
                "{$o->store_name} · ₱".number_format($o->delivery_fee, 0).' fee'.($r->is_online ? '' : ' · go online to take it'), ['food_order_id' => $o->id]));
    }

    /** A group-only request nobody took yet: let every nearby rider see it. */
    public function openToAll(FoodOrder $order): FoodOrder
    {
        $o = DB::transaction(function () use ($order) {
            $o = $order::whereKey($order->id)->lockForUpdate()->firstOrFail();
            if (! $o->isErrand() || $o->status !== 'placed' || ! $o->rider_group_id) throw new DomainException('This request is already open to all riders or was taken.', 'invalid_transition', 409);
            // A group's promo only holds while the request stays with that group.
            if ($o->promo_id && Promo::whereKey($o->promo_id)->value('rider_group_id')) {
                throw new DomainException('Your promo is for this group only. Cancel and send again without the promo to open it to all riders.', 'promo_group_only', 409);
            }
            $o->rider_group_id = null;
            $o->save(); // updated_at restarts the "nobody answered" clock
            return $o;
        });
        Audit::log('food.pabakal_opened', $o, [], $o->customer);
        $this->tellFreeRiders($o->load('city'), $this->jobTitle($o), "{$o->store_name} · ₱".number_format($o->delivery_fee, 0).' fee');
        return $o;
    }

    /** Free riders near a point, as counts only (never positions or names): overall and per group. */
    public function ridersNear(City $city, float $lat, float $lng): array
    {
        $radius = $city->setting('food.rider_job_radius_km') * 1000;
        $near = Rider::free($city->id)->whereNotNull('lat')->near($lat, $lng, $radius)->where('location_at', '>=', now()->subSeconds(($city->setting('location_stale_seconds') ?? 60) * 2))->get()
            ->map(fn ($r) => [$r->rider_group_id, MapService::haversine($r->lat, $r->lng, $lat, $lng)])->filter(fn ($x) => $x[1] <= $radius);
        $members = Rider::where('city_id', $city->id)->where('status', 'active')->whereNotNull('rider_group_id')
            ->selectRaw('rider_group_id, count(*) n')->groupBy('rider_group_id')->pluck('n', 'rider_group_id');
        return [
            'nearby' => $near->count(),
            'nearest_m' => $near->isEmpty() ? null : (int) round($near->min(fn ($x) => $x[1])),
            'groups' => RiderGroup::where('city_id', $city->id)->where('status', 'active')->whereNull('billing_hold_at')->orderBy('name')->get()
                ->map(fn ($g) => ['id' => $g->id, 'name' => $g->name, 'color' => $g->color, 'members' => (int) ($members[$g->id] ?? 0),
                    'online_nearby' => $near->filter(fn ($x) => $x[0] === $g->id)->count()])
                ->sortByDesc('online_nearby')->values(),
        ];
    }

    /** The rider bought the items: record what they actually paid (and the receipt), then it is on the way. */
    public function purchase(FoodOrder $order, Rider $rider, float $itemsTotal, ?string $receiptPath): FoodOrder
    {
        $max = $order->city->setting('food.pabakal.max_budget');
        // A new rider (not yet checked by staff) can't put a big amount on a Pabakal that had no budget.
        if ($rider->onProbation()) $max = min($max, (float) config('trike.face.probation_max_value'));
        if ($itemsTotal <= 0 || $itemsTotal > $max) throw new DomainException('Enter the amount on the receipt (up to ₱'.number_format($max).').', 'invalid_amount');
        // The customer pays back what the rider enters: above the customer's budget (or a set amount when there is
        // no budget), a photo of the receipt is required so the customer can check it.
        $limit = $order->budget !== null ? (float) $order->budget : (float) $order->city->setting('food.pabakal.receipt_required_over', 500);
        if (! $receiptPath && $itemsTotal > $limit) {
            throw new DomainException('Add a photo of the receipt: the amount is more than '.($order->budget !== null ? 'the customer\'s budget' : '₱'.number_format($limit)).'.', 'receipt_required');
        }
        return $this->transition($order, 'picked_up', $rider->user, 'rider', null, ['items_total' => $itemsTotal, 'receipt_path' => $receiptPath]);
    }

    // ------------------------------------------------------------------ status changes

    /**
     * Apply a status change. $role: customer | merchant | driver | rider | admin | system.
     * Callers have already checked the actor belongs to the order (the courier checks are repeated here).
     */
    public function transition(FoodOrder $order, string $to, ?User $actor, string $role, ?string $reason = null, array $extra = []): FoodOrder
    {
        $pabakal = $order->isErrand();   // Pabakal or Padala: no store account, the rider does the whole job
        $couriers = ['driver', 'rider'];
        $rules = [
            'accepted' => $pabakal ? null : [['placed'], ['merchant']],
            'rejected' => $pabakal ? null : [['placed'], ['merchant']],
            'ready' => $pabakal ? null : [['accepted'], ['merchant']],
            'picked_up' => [$pabakal ? ['accepted'] : ['ready'], $pabakal ? ['rider'] : $couriers],
            // A Padala sender may also confirm the parcel arrived (when the receiver can't find the code).
            // Staff may close a job whose courier vanished after pickup (phone dead, no answer): the fee is still recorded.
            'delivered' => [['picked_up'], $order->isPadala() ? ['rider', 'customer', 'admin'] : [...$couriers, 'admin']],
            'expired' => [['placed'], ['system']],
            'cancelled' => [match ($role) {
                'customer' => $pabakal ? ['placed', 'accepted'] : ['placed'],
                'merchant' => $pabakal ? [] : ['placed', 'accepted', 'ready'],
                default => ['placed', 'accepted', 'ready', 'picked_up'], // staff: also after pickup, so no order is stuck forever
            }, ['customer', 'merchant', 'admin']],
        ];
        $rule = $rules[$to] ?? null;
        if (! $rule || ! in_array($role, $rule[1], true)) throw new DomainException('That action is not allowed.', 'invalid_transition', 403);

        $o = DB::transaction(function () use ($order, $to, $role, $reason, $extra, $rule, $actor) {
            $from = null;
            $o = $order::whereKey($order->id)->lockForUpdate()->firstOrFail();
            if ($to === 'expired' && $o->status === 'placed' && ! $this->isDue($o)) {
                throw new DomainException('Not due yet.', 'not_due', 409);   // a rider took it or it was re-posted meanwhile
            }
            $from = $o->status;
            if (! in_array($o->status, $rule[0], true)) {
                $msg = match (true) {
                    $to === 'cancelled' && $role === 'customer' && $o->isPadala() => 'Your rider already has the parcel, so this can no longer be cancelled. Message your rider.',
                    $to === 'cancelled' && $role === 'customer' && $o->isPabakal() => 'Your rider has already bought the items, so this can no longer be cancelled. Message your rider.',
                    $to === 'cancelled' && $role === 'customer' => 'The store has already started on your order, so it can no longer be cancelled in the app. Message or call the store.',
                    $to === 'picked_up' && $o->status === 'accepted' && ! $o->isErrand() => 'The store has not marked this order ready yet.',
                    default => 'This order has already moved on ('.str_replace('_', ' ', $o->status).').',
                };
                throw new DomainException($msg, 'invalid_transition', 409, ['status' => $o->status]);
            }
            // Pabakal: once the rider has had time to start buying, the customer can no longer cancel in the app
            // (the rider may already have paid with their own cash). They message the rider instead.
            // Exception: the rider went silent (taken 45+ minutes ago and no location from their phone for 10+ minutes),
            // so the customer isn't stuck with a request nobody is working on.
            $silent = $o->accepted_at && $o->accepted_at->lt(now()->subMinutes(45))
                && (($rl = Rider::whereKey($o->active_rider_id ?? $o->rider_id)->value('location_at')) === null || \Illuminate\Support\Carbon::parse($rl)->lt(now()->subMinutes(10)));
            if ($to === 'cancelled' && $role === 'customer' && $o->isPabakal() && $o->status === 'accepted' && ! $silent
                && $o->accepted_at && $o->accepted_at->lt(now()->subSeconds((int) $o->city->setting('food.pabakal.free_cancel_seconds', 120)))) {
                throw new DomainException('Your rider may already be buying your items, so this can no longer be cancelled in the app. Message your rider.', 'invalid_transition', 409, ['status' => $o->status]);
            }
            if (in_array($role, ['driver', 'rider'], true)) {
                $mine = $role === 'driver' ? $o->active_driver_id && $o->active_driver_id === $actor?->driver?->id
                    : $o->active_rider_id && $o->active_rider_id === Rider::where('user_id', $actor?->id)->value('id');
                if (! $mine) throw new DomainException('This delivery is not assigned to you.', 'no_rider', 409);
            }
            $o->status = $to;
            match ($to) {
                'accepted' => [$o->accepted_at = now(), $o->prep_minutes = $extra['prep_minutes'] ?? $o->merchant?->prep_minutes],
                'ready' => $o->ready_at = now(),
                'picked_up' => $o->picked_up_at = now(),
                'delivered' => $o->delivered_at = now(),
                default => null,
            };
            if ($to === 'picked_up' && $o->isPabakal()) {
                $o->items_total = $extra['items_total'];
                $o->receipt_path = $extra['receipt_path'] ?? null;
                $o->purchased_at = now();
                $o->subtotal = $extra['items_total'];
                if ($o->promo_id && (float) $o->discount > 0) {
                    $promo = \App\Models\Promo::find($o->promo_id);
                    if ($promo && (float) $extra['items_total'] < (float) $promo->min_order) {
                        $o->discount = 0;   // the items came under the promo's minimum: no discount
                        $this->promos->revert($o);
                    } elseif ($promo && $promo->appliesTo() === 'subtotal') {
                        $o->discount = round(min((float) $o->discount, (float) $extra['items_total']), 2);
                    }
                }
                $o->total = round($extra['items_total'] + $o->delivery_fee - $o->discount, 2);
            }
            if ($to === 'picked_up' && $o->isPadala() && ! empty($extra['photo_path'])) $o->pickup_photo_path = $extra['photo_path'];
            if (in_array($to, FoodOrder::TERMINAL, true)) {
                $o->active_driver_id = null;
                $o->active_rider_id = null;
                if ($to !== 'delivered') {
                    $o->cancelled_at = now();
                    $o->cancel_reason = $reason ?: ($to === 'expired' ? ($o->isErrand() ? 'No rider took the request in time.' : 'The store did not respond in time.') : null);
                    $o->cancelled_by = $to === 'expired' ? 'system' : $role;
                }
            }
            $o->save();
            if (in_array($to, ['rejected', 'cancelled', 'expired'], true)) {
                if (! $o->isErrand() && in_array($from, ['placed', 'accepted', 'ready'], true)) $this->returnStock($o);
                $this->promos->revert($o);
            }
            if ($to === 'delivered') {
                if ($o->merchant_id) Merchant::whereKey($o->merchant_id)->increment('orders_count');
                if ($o->rider_id) Rider::whereKey($o->rider_id)->increment('jobs_count');
                $this->promos->delivered($o);
                $this->earnings->record($o);   // LazeePH's share, billed weekly
            }
            return $o;
        });

        Audit::log("food.{$to}", $o, $reason ? ['reason' => $reason] : [], $actor);
        $this->notifyTransition($o->fresh(['merchant', 'driver', 'rider', 'city']), $to, $role);
        return $o;
    }

    /**
     * First courier to take the job gets it. The courier row is locked (for drivers, the same row ride dispatch locks)
     * so a courier never holds two jobs, or a ride and a delivery.
     */
    public function claim(FoodOrder $order, Driver|Rider $courier): FoodOrder
    {
        $isRider = $courier instanceof Rider;
        $o = DB::transaction(function () use ($order, $courier, $isRider) {
            if ($isRider) {
                $c = Rider::with('user')->whereKey($courier->id)->lockForUpdate()->first();
                if (! $c->isActive()) throw new DomainException('Your rider account is not active.', 'rider_inactive', 403);
                if (! $c->is_online) throw new DomainException('Go online to take jobs.', 'driver_offline', 409);
                if (FoodOrder::both(fn ($q) => $q->where('active_rider_id', $c->id))->exists()) throw new DomainException('Finish your current job first.', 'driver_busy', 409);
                if (EarningsService::riderOnHold($c)) throw new DomainException($c->rider_group_id ? 'Your group has an unpaid LazeePH bill. Ask your group owner to settle it to take jobs again.' : 'You have an unpaid LazeePH bill. Settle it to take jobs again.', 'billing_hold', 403);
            } else {
                $c = Driver::whereKey($courier->id)->lockForUpdate()->first();
                if (! $c->isEligible() || ! $c->is_online) throw new DomainException('Go online to take delivery jobs.', 'driver_offline', 409);
                if (Booking::where('active_driver_id', $c->id)->exists()) throw new DomainException('Finish your current trip first.', 'driver_busy', 409);
                if (FoodOrder::where('active_driver_id', $c->id)->exists()) throw new DomainException('Finish your current delivery first.', 'driver_busy', 409);
            }

            $o = $order::whereKey($order->id)->lockForUpdate()->firstOrFail();
            if ($o->city_id !== $c->city_id) throw new DomainException('This job is no longer available.', 'job_unavailable', 409);
            if ($o->hasCourier() && $o->isOpen()) throw new DomainException('Another rider already took this job.', 'job_taken', 409);
            $open = $o->isErrand() ? $o->status === 'placed' : in_array($o->status, FoodOrder::CLAIMABLE, true);
            if ($o->city_id !== $c->city_id || ! $open) throw new DomainException('This job is no longer available.', 'job_unavailable', 409);
            if ($o->isErrand() && ! $isRider) throw new DomainException('Pabakal and Padala jobs are for delivery riders.', 'job_unavailable', 403);
            if ($isRider && ! $c->mayCarry($o)) {
                throw new DomainException('New riders can take parcels and Pabakal budgets up to ₱'.number_format((int) config('trike.face.probation_max_value')).' until LazeePH staff finish checking your account.', 'rider_probation', 403);
            }
            if ($o->isErrand() && $o->rider_group_id && $c->rider_group_id !== $o->rider_group_id) {
                throw new DomainException('The customer sent this request to '.(RiderGroup::find($o->rider_group_id)?->name ?? 'another group').' only.', 'group_only', 403);
            }

            $o->forceFill($isRider ? ['rider_id' => $c->id, 'active_rider_id' => $c->id] : ['driver_id' => $c->id, 'active_driver_id' => $c->id]);
            $o->driver_assigned_at = now();
            if ($o->isErrand()) { $o->status = 'accepted'; $o->accepted_at = now(); }
            $o->save();
            return $o;
        });
        Audit::log('food.claimed', $o, ['by' => $isRider ? 'rider' : 'driver'], $courier->user);
        $o->load(['merchant', 'driver.user', 'rider.user', 'rider.group']);
        $name = $isRider ? $o->rider->user->name.($o->rider->group ? ' ('.$o->rider->group->name.')' : '') : $o->driver->user->name;
        $where = $o->pickupPoint()['name'];
        [$title, $body] = match ($o->type) {
            'pabakal' => ['A rider took your Pabakal', "{$name} will buy from {$where}. Chat to confirm the items."],
            'padala' => ['A rider took your Padala', "{$name} is coming to {$where} for the parcel."],
            default => ['Rider assigned', "{$name} will deliver your order from {$where}."],
        };
        $this->notifier->notify($o->customer_id, 'food.rider', $title, $body, ['food_order_id' => $o->id]);
        if ($o->isErrand()) $this->postSummary($o);
        if ($o->merchant?->owner_id) $this->notifier->notify($o->merchant->owner_id, 'food.rider', 'Rider assigned to '.$o->reference, "{$name} is coming for the order.", ['food_order_id' => $o->id]);
        return $o;
    }

    /**
     * Pabakal / Padala: the order itself as the first message of the chat, so the rider and the customer can
     * scroll up to the details and notes any time. Once per order (a second rider after a hand-back sees the same one).
     */
    public function postSummary(FoodOrder $o): void
    {
        if (! $o->isErrand() || OrderMessage::where('food_order_id', $o->id)->where('kind', 'order')->exists()) return;
        $peso = fn ($n) => '₱'.number_format((float) $n, 0);
        $lines = ['Order '.$o->reference.' · '.($o->isPadala() ? 'Padala' : 'Pabakal')];
        if ($o->isPabakal()) {
            $stores = array_merge([$o->store_name], array_column(PabakalListService::stores($o), 'name'));
            $lines[] = (count($stores) > 1 ? 'Buy at: ' : 'Buy at ').implode(', ', $stores);
            $lines[] = 'What to buy:';
            $lines[] = mb_strimwidth(trim((string) $o->request_text), 0, 160, '…');
            foreach (PabakalListService::stores($o) as $x) if ($x['items']) $lines[] = "{$x['name']}: ".mb_strimwidth($x['items'], 0, 80, '…');
            $lines[] = $o->budget !== null ? 'Budget: up to '.$peso($o->budget) : 'Budget: none set';
        } else {
            $p = $o->request_text;
            $lines[] = 'Pick up: '.($o->store_name ?? $o->pickupPoint()['name']);
            if ($p) $lines[] = 'Parcel: '.mb_strimwidth($p, 0, 120, '…');
            if ($o->receiver_name) $lines[] = "For: {$o->receiver_name} ({$o->parcel_size})";
        }
        $lines[] = 'Deliver to: '.($o->deliver_address ?: 'the pin on the map');
        if ($o->deliver_note) $lines[] = 'Note: '.mb_strimwidth($o->deliver_note, 0, 120, '…');
        $lines[] = 'Fee: '.$peso($o->delivery_fee).($o->discount > 0 ? ' (−'.$peso($o->discount).' promo)' : '').' · cash'.($o->isPabakal() ? ', plus the receipt amount' : '');
        OrderMessage::create(['food_order_id' => $o->id, 'sender_id' => $o->customer_id, 'kind' => 'order',
            'body' => mb_strimwidth(implode("\n", $lines), 0, 500, '…')]);
    }

    /** A courier gives the job back before pickup / purchase; it goes back on the board for others. */
    public function release(FoodOrder $order, Driver|Rider $courier): FoodOrder
    {
        $isRider = $courier instanceof Rider;
        // Taking a job shows the customer's phone and address: a courier who keeps taking and handing back jobs could
        // collect them. A few hand-backs a day are normal; past that it is refused and staff are told.
        $key = 'release:'.($isRider ? 'r' : 'd').':'.$courier->id.':'.now()->toDateString();
        $max = (int) ($order->city?->setting('food.max_releases_per_day') ?? 3);
        Cache::add($key, 0, now()->endOfDay());
        if ((int) Cache::get($key, 0) >= $max) {
            if (Cache::add($key.':told', 1, now()->endOfDay())) {
                Audit::security('food.release_limit', ['courier' => ($isRider ? 'rider ' : 'driver ').$courier->id, 'order' => $order->reference], 'warning');
                $this->notifier->notifyStaff($order->city_id, $isRider ? 'riders.manage' : 'drivers.manage', 'food.release_limit',
                    'A courier keeps handing back jobs', ($courier->user?->name ?? 'A courier')." handed back {$max} jobs today and tried again. Check that they are not collecting customer details.");
            }
            throw new DomainException("You have handed back {$max} jobs today. Finish this one, or ask your group or the LazeePH office for help.", 'release_limit', 429);
        }
        $o = DB::transaction(function () use ($order, $courier, $isRider) {
            $o = $order::whereKey($order->id)->lockForUpdate()->firstOrFail();
            $mine = $isRider ? $o->active_rider_id === $courier->id : $o->active_driver_id === $courier->id;
            $before = $o->isErrand() ? $o->status === 'accepted' : in_array($o->status, FoodOrder::CLAIMABLE, true);
            if (! $mine || ! $before) throw new DomainException('You can only hand back a job before pickup.', 'invalid_transition', 409);
            $o->forceFill(['driver_id' => null, 'active_driver_id' => null, 'rider_id' => null, 'active_rider_id' => null, 'driver_assigned_at' => null]);
            if ($o->isErrand()) { $o->status = 'placed'; $o->accepted_at = null; } // updated_at resets the "nobody answered" clock
            $o->save();
            return $o;
        });
        Cache::increment($key);
        Audit::log('food.released', $o, [], $courier->user);
        $this->notifier->notify($o->customer_id, 'food.rider', 'Finding another rider', 'Your rider had to hand the job back. We are finding another one.', ['food_order_id' => $o->id]);
        if ($o->isErrand()) $this->tellFreeRiders($o->load('city'), $this->jobTitle($o), "{$o->store_name} · ₱".number_format($o->delivery_fee, 0).' fee');
        return $o;
    }

    public function expireIfDue(FoodOrder $o): FoodOrder
    {
        if ($o->status !== 'placed' || ! $this->isDue($o)) return $o;
        try { return $this->transition($o, 'expired', null, 'system'); } catch (DomainException $e) { return $o->fresh(); }
    }

    private function isDue(FoodOrder $o): bool
    {
        $city = $o->city;
        return $o->isErrand()
            ? $o->updated_at->lt(now()->subMinutes($city?->setting("food.{$o->type}.claim_minutes") ?? 20))
            : $o->created_at->lt(now()->subMinutes($city?->setting('food.accept_minutes') ?? config('trike.city_defaults.food.accept_minutes')));
    }

    public function expireDue(): int
    {
        $n = 0;
        FoodOrder::both(fn ($q) => $q->where('status', 'placed')->where('updated_at', '<', now()->subMinutes(1)))->with('city')->get()
            ->each(function ($o) use (&$n) { if ($this->expireIfDue($o)->status === 'expired') $n++; });
        return $n;
    }

    // ------------------------------------------------------------------ helpers

    public function assertReach(City $city, float $fromLat, float $fromLng, float $lat, float $lng, string $what): void
    {
        $max = $city->setting('food.max_km');
        if (MapService::haversine($fromLat, $fromLng, $lat, $lng) > $max * 1000) {
            throw new DomainException("{$what} is more than {$max} km from your address. Choose a store closer to you.", 'too_far');
        }
        $limit = $city->setting('service_radius_km') * 1000;
        if (MapService::haversine($city->map_center_lat, $city->map_center_lng, $fromLat, $fromLng) > $limit) {
            throw new DomainException("{$what} is outside the {$city->name} service area.", 'outside_service_area');
        }
    }

    private function jobTitle(FoodOrder $o): string
    {
        return $o->isPadala() ? 'Padala request' : 'Pabakal request';
    }

    private function groupFor(City $city, $groupId): ?RiderGroup
    {
        if (empty($groupId)) return null;
        $group = RiderGroup::where('city_id', $city->id)->where('status', 'active')->whereNull('billing_hold_at')->find($groupId);
        if (! $group) throw new DomainException('That rider group is not available. Choose another or send to the nearest rider.', 'invalid_group');
        return $group;
    }

    private function promoFor(User $customer, City $city, ?string $code, array $ctx): ?array
    {
        return filled($code) ? $this->promos->evaluate($customer, $city, $code, $ctx) : null;
    }

    /** Pharmacy items marked "prescription needed" can only be ordered with a photo of the prescription. */
    private function prescriptionFor(User $customer, Merchant $merchant, array $lines, $prescriptionId): ?Prescription
    {
        $needs = MenuItem::whereIn('id', array_column($lines, 'menu_item_id'))->where('requires_rx', true)->pluck('name');
        if ($needs->isEmpty() || ! $merchant->isPharmacy()) return null;
        $rx = $prescriptionId ? Prescription::where('user_id', $customer->id)->whereNull('food_order_id')->find($prescriptionId) : null;
        if (! $rx) {
            throw new DomainException($needs->implode(', ').' need'.($needs->count() === 1 ? 's' : '').' a prescription. Add a photo of it.', 'prescription_required', 422, ['items' => $needs]);
        }
        return $rx;
    }

    private function replay(User $customer, string $key): ?FoodOrder
    {
        return FoodOrder::both(fn ($q) => $q->where('customer_id', $customer->id)->where('idempotency_key', $key))->first();
    }

    /** Create inside a transaction; a duplicate Idempotency-Key from a parallel request returns the first order. */

    /** Reserve servings for a new order (inside the order's transaction; row locks stop two customers buying the last one). */
    private function takeStock(array $lines): void
    {
        usort($lines, fn ($a, $b) => $a['menu_item_id'] <=> $b['menu_item_id']);   // same lock order for every cart
        foreach ($lines as $l) {
            $item = MenuItem::whereKey($l['menu_item_id'])->lockForUpdate()->first();
            $left = $item?->stockLeft();
            if ($left === null) continue;
            if ($left < $l['qty']) {
                throw new DomainException($left ? "Only {$left} {$item->name} left today." : "{$item->name} just sold out.", 'not_enough_stock', 409, ['item_id' => $item->id, 'left' => $left]);
            }
            $item->decrement('stock', $l['qty']);
        }
    }

    /** A store order that won't be cooked gives its servings back (same day only; a new day refills anyway). */
    private function returnStock(FoodOrder $o): void
    {
        foreach ($o->items()->whereNotNull('menu_item_id')->get() as $line) {
            MenuItem::whereKey($line->menu_item_id)->whereNotNull('stock')
                ->where(fn ($q) => $q->whereNull('daily_stock')->orWhereDate('stock_date', today()))
                ->increment('stock', $line->qty);
        }
    }
    private function insert(User $customer, string $key, callable $create): array
    {
        // A duplicate key is either the same request sent twice (return the first order) or, rarely, two orders that
        // drew the same random reference (try again: $create makes a new reference each time).
        for ($try = 1; ; $try++) {
            try {
                return [DB::transaction(function () use ($customer, $create) {
                    User::whereKey($customer->id)->lockForUpdate()->first();   // one new order per customer at a time
                    return $create();
                }, 3), true];   // 3 tries: a deadlock is retried instead of failing the order
            } catch (QueryException $e) {
                if (($e->errorInfo[1] ?? null) !== 1062) throw $e;
                $first = FoodOrder::both(fn ($q) => $q->where('customer_id', $customer->id)->where('idempotency_key', $key))->first();
                if ($first) return [$first, false];
                if ($try >= 3) throw $e;
            }
        }
    }

    private function reference(City $city): string
    {
        return strtoupper($city->code).'-F'.now()->format('ymd').'-'.strtoupper(Str::random(4));
    }

    /** Push to free, approved riders near the pickup point (the job board is the source of truth; this is a nudge). */
    private function tellFreeRiders(FoodOrder $o, string $title, string $body): void
    {
        $p = $o->pickupPoint();
        $radius = $o->city->setting('food.rider_job_radius_km') * 1000;
        Rider::free($o->city_id)->whereNotNull('lat')->near((float) $p['lat'], (float) $p['lng'], $radius)->get()
            ->filter(fn ($r) => MapService::haversine($r->lat, $r->lng, $p['lat'], $p['lng']) <= $radius)
            ->take(25)
            ->each(fn ($r) => $this->notifier->notify($r->user_id, 'food.job', $title, $body, ['food_order_id' => $o->id]));
    }

    private function notifyTransition(FoodOrder $o, string $to, string $by): void
    {
        $data = ['food_order_id' => $o->id];
        $name = $o->pickupPoint()['name'];
        $courierUser = $o->driver?->user_id ?? $o->rider?->user_id;
        $customer = [
            'accepted' => ['Order accepted', "{$name} is preparing your order (about {$o->prep_minutes} min)."],
            'rejected' => ['Order declined', $o->cancel_reason ? "{$name}: {$o->cancel_reason}" : "{$name} can't take your order right now."],
            'expired' => ['Order not accepted', $o->isErrand() ? 'No rider took your '.ucfirst($o->type).' request. Try again in a little while.' : "{$name} did not respond. You were not charged."],
            'ready' => ['Order is ready', $o->hasCourier() ? 'Your rider is picking it up.' : 'We are finding a rider for you.'],
            'picked_up' => match ($o->type) {
                'pabakal' => ['Items bought', 'Your rider paid ₱'.number_format($o->items_total, 2).'. Total to pay: ₱'.number_format($o->total, 2).'.'],
                'padala' => ['Parcel on the way', "Give {$o->receiver_name} the code {$o->handover_code}. The rider needs it to hand the parcel over."],
                default => ['On the way', 'Your rider has your order.'],
            },
            'delivered' => ['Delivered', match ($o->type) {
                'pabakal' => 'Thanks for using Pabakal. Tap to rate your rider.',
                'padala' => "Your parcel reached {$o->receiver_name}. Tap to rate your rider.",
                default => 'Enjoy your meal. Tap to rate the store.',
            }],
            'cancelled' => ['Order cancelled', $o->cancel_reason],
        ];
        if (isset($customer[$to]) && $by !== 'customer') $this->notifier->notify($o->customer_id, "food.{$to}", $customer[$to][0], $customer[$to][1], $data);

        if ($o->merchant?->owner_id && $by !== 'merchant' && in_array($to, ['cancelled', 'picked_up', 'delivered'], true)) {
            $this->notifier->notify($o->merchant->owner_id, "food.{$to}", ucfirst(str_replace('_', ' ', $to)).': '.$o->reference, $o->cancel_reason, $data);
        }
        if ($courierUser && ! in_array($by, ['driver', 'rider'], true) && in_array($to, ['ready', 'cancelled'], true)) {
            $this->notifier->notify($courierUser, "food.{$to}", $to === 'ready' ? 'Order ready for pickup' : 'Job cancelled',
                $to === 'ready' ? "{$o->reference} at {$name}" : $o->cancel_reason, $data);
        }
        // Accepted store orders go on the job board: nudge nearby free riders and tricycle drivers.
        if ($to === 'accepted' && ! $o->isErrand()) {
            $this->tellFreeRiders($o, 'Delivery job nearby', "{$name} · ₱".number_format($o->delivery_fee, 0).' delivery fee');
            $radius = $o->city->setting('food.job_radius_km') * 1000;
            Driver::available($o->city)->near($o->merchant->lat, $o->merchant->lng, $radius)->get()
                ->filter(fn ($d) => MapService::haversine($d->lat, $d->lng, $o->merchant->lat, $o->merchant->lng) <= $radius)
                ->take(8)
                ->each(fn ($d) => $this->notifier->notify($d->user_id, 'food.job', 'Delivery job nearby', "{$name} · ₱".number_format($o->delivery_fee, 0).' delivery fee', $data));
        }
    }
}
