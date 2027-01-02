<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DomainException;
use App\Http\Presenters\FoodOrderView;
use App\Models\FoodOrder;
use App\Models\Merchant;
use App\Models\Prescription;
use App\Models\Promo;
use App\Services\FoodService;
use App\Services\MapService;
use App\Services\PromoService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** Kaon for customers (passenger accounts). */
class FoodController extends Controller
{
    public function __construct(private FoodService $food, private PromoService $promos) {}

    /**
     * Every active store in the city. Stores beyond the delivery radius are still listed (and searchable),
     * flagged deliverable=false, so a customer far from town sees what exists instead of an empty screen.
     * Order: open and deliverable first, then by distance.
     */
    public function merchants(Request $request)
    {
        $d = $request->validate(['lat' => 'nullable|numeric|between:-90,90', 'lng' => 'nullable|numeric|between:-180,180',
            'q' => 'nullable|string|max:60', 'category' => 'nullable|string|max:30', 'type' => 'nullable|in:food,grocery,pharmacy']);
        $city = $request->user()->city;
        $max = $city->setting('food.max_km') * 1000;
        $type = $d['type'] ?? 'food';
        if (! in_array($type, $city->storeTypes(), true)) $type = 'food';   // paused kinds (grocery, pharmacy) show the food list
        $q = Merchant::where('city_id', $city->id)->where('status', 'active')->where('store_type', $type);
        if (! empty($d['category'])) $q->where('category', $d['category']);
        // Every word must appear somewhere (name, category, tagline or a dish), so "kan-an ni inday" finds "Kan-anan ni Inday"
        // and "adobo inday" finds the store that sells adobo. Hyphens and apostrophes split words.
        if (! empty($d['q'])) {
            $words = array_slice(array_filter(preg_split("/[\s\-'’.,]+/u", mb_strtolower($d['q']))), 0, 6);
            foreach ($words as $word) {
                $like = '%'.str_replace(['\\', '%', '_'], ['\\\\', '\%', '\_'], $word).'%';
                $q->where(fn ($w) => $w->where('name', 'like', $like)->orWhere('category', 'like', $like)->orWhere('tagline', 'like', $like)
                    ->orWhereHas('items', fn ($i) => $i->where('name', 'like', $like)->orWhere('description', 'like', $like)));
            }
        }
        $hasPos = isset($d['lat'], $d['lng']);
        // The plain list (no search words) is shared by everyone in the city for a few seconds: one query, not one per phone.
        $stores = empty($d['q']) && empty($d['category'])
            ? Cache::remember("stores:{$city->id}:{$type}", 15, fn () => $q->get())
            : $q->get();
        $list = $stores->map(function (Merchant $m) use ($d, $hasPos, $city, $max) {
            $dist = $hasPos ? MapService::haversine($d['lat'], $d['lng'], $m->lat, $m->lng) : null;
            $card = $m->card($dist, $dist !== null ? $this->food->estimateFee($city, $dist) : null);
            return $card + ['deliverable' => $dist === null || $dist <= $max];
        })->sortBy(fn ($c) => [($c['is_open'] && $c['deliverable']) ? 0 : ($c['deliverable'] ? 1 : 2), $c['distance_m'] ?? 0])->values();

        // Stores with a live promo get a "deal" badge on their card.
        $deals = Cache::remember("store-deals:{$city->id}", 30, fn () => Promo::where('city_id', $city->id)->where('kind', 'code')->where('active', true)->whereNotNull('merchant_id')
            ->where(fn ($w) => $w->whereNull('ends_at')->orWhere('ends_at', '>', now()))->where(fn ($w) => $w->whereNull('starts_at')->orWhere('starts_at', '<=', now()))
            ->get()->filter->isLive()->groupBy('merchant_id')->map(fn ($g) => $g->first()->describe())->all());
        $list = $list->map(fn ($c) => $c + ['deal' => $deals[$c['id']] ?? null]);

        return [
            'merchants' => $list,
            'type' => $type,
            'types' => Merchant::TYPES,
            // Only show the Grocery / Pharmacy tabs once the city has such stores.
            'types_available' => Cache::remember("store-types:{$city->id}", 60, fn () => Merchant::where('city_id', $city->id)->where('status', 'active')->whereIn('store_type', $city->storeTypes())->distinct()->pluck('store_type')->values()->all()),
            'categories' => Cache::remember("store-cats:{$city->id}:{$type}", 60, fn () => Merchant::where('city_id', $city->id)->where('status', 'active')->where('store_type', $type)->distinct()->orderBy('category')->pluck('category')->all()),
            'enabled' => (bool) $city->setting('food.enabled'),
            'max_km' => (float) $city->setting('food.max_km'),
        ];
    }

    public function merchant(Request $request, Merchant $merchant)
    {
        if ($merchant->city_id !== $request->user()->city_id || $merchant->status !== 'active' || ! in_array($merchant->store_type ?? 'food', $request->user()->city->storeTypes(), true)) abort(404);
        $merchant->setRelation('city', $request->user()->city);   // the same city (checked above): no second read
        // The menu is the same for every customer: cached briefly, cleared when the store changes it (MenuItem, MenuCategory,
        // MerchantPhoto). The TTL covers servings handed back by a cancelled order (a plain UPDATE, no model event).
        $menu = Cache::remember(Merchant::menuKey($merchant->id), 30, function () use ($merchant) {
            $merchant->load(['categories', 'items', 'photos']);
            return [
                'photos' => $merchant->photos->map->view()->values()->all(),
                'categories' => $merchant->categories->map->only(['id', 'name'])->values()->all(),
                // Customers see "only N left" when it runs low, not the owner's stock figures.
                'items' => $merchant->items->map(function ($i) {
                    $v = $i->view();
                    $v['left'] = $v['stock'] !== null && $v['stock'] <= 10 ? $v['stock'] : null;
                    unset($v['stock'], $v['daily_stock'], $v['switched_on']);
                    return $v;
                })->values()->all(),
            ];
        });
        $lat = $request->query('lat');
        $lng = $request->query('lng');
        $dist = is_numeric($lat) && is_numeric($lng) ? MapService::haversine((float) $lat, (float) $lng, $merchant->lat, $merchant->lng) : null;
        return [
            'merchant' => $merchant->card($dist, $dist !== null ? $this->food->estimateFee($merchant->city, $dist) : null) + ['phone' => $merchant->phone,
                'deliverable' => $dist === null || $dist <= $merchant->city->setting('food.max_km') * 1000,
                'photos' => $menu['photos']],
            'max_km' => (float) $merchant->city->setting('food.max_km'),
            'promos' => $this->promos->publicFor(['type' => 'store', 'merchant_id' => $merchant->id])->map->view()->values(),
            'categories' => $menu['categories'],
            'items' => $menu['items'],
        ];
    }

    public function quote(Request $request)
    {
        $d = $this->validateCart($request) + $request->validate(['promo_code' => 'nullable|string|max:20']);
        $merchant = $this->merchantFor($request, $d);
        $q = $this->food->quote($request->user()->city, $merchant, $d['items'], $d['lat'], $d['lng']);
        $promo = null;
        if (filled($d['promo_code'] ?? null)) {
            $p = $this->promos->evaluate($request->user(), $request->user()->city, $d['promo_code'],
                ['type' => 'store', 'merchant_id' => $merchant->id, 'subtotal' => $q['subtotal'], 'delivery_fee' => $q['delivery_fee']]);
            $promo = ['label' => $p['label'], 'discount' => $p['discount']];
            $q['total'] = round($q['total'] - $p['discount'], 2);
        }
        $rx = \App\Models\MenuItem::whereIn('id', array_column($q['lines'], 'menu_item_id'))->where('requires_rx', true)->pluck('name');
        return ['subtotal' => $q['subtotal'], 'delivery_fee' => $q['delivery_fee'], 'total' => $q['total'], 'promo' => $promo,
            'needs_prescription' => $merchant->isPharmacy() && $rx->isNotEmpty(), 'rx_items' => $rx,
            'distance_m' => $q['distance_m'], 'approximate' => $q['approximate'], 'items_count' => $q['items_count'],
            'lines' => collect($q['lines'])->map(fn ($l) => ['id' => $l['menu_item_id'], 'name' => $l['name'], 'qty' => $l['qty'], 'unit_price' => $l['unit_price'], 'line_total' => $l['line_total']])];
    }

    public function store(Request $request)
    {
        $user = $request->user();
        if (! $user->name) throw new DomainException('Add your name in Account before ordering.', 'profile_incomplete');
        // Anti-spoofing: no orders from a phone faking its location or a rooted phone (fake addresses waste riders' trips).
        app(\App\Services\PassengerReliability::class)->assertTrustedDevice($user, $request, (int) $user->city_id);
        $key = (string) $request->header('Idempotency-Key');
        if (! preg_match('/^[A-Za-z0-9-]{16,64}$/', $key)) throw new DomainException('Missing or invalid Idempotency-Key header.', 'idempotency_key_required', 400);
        $d = $this->validateCart($request) + $request->validate([
            'address' => 'nullable|string|max:200', 'deliver_note' => 'nullable|string|max:200', 'customer_note' => 'nullable|string|max:200',
            'promo_code' => 'nullable|string|max:20', 'prescription_id' => 'nullable|integer',
        ]);
        // Keep the number of open orders sane (a household can still order from two stores at once).
        if (FoodOrder::where('customer_id', $user->id)->where('type', 'store')->whereIn('status', FoodOrder::OPEN)->count() >= 3) {
            throw new DomainException('You already have 3 orders in progress. Wait for one to arrive first.', 'too_many_open_orders', 409);
        }
        [$order, $created] = $this->food->place($user, $user->city, $this->merchantFor($request, $d), $d, $key);
        return response()->json(['order' => FoodOrderView::make($order, 'customer'), 'created' => $created], $created ? 201 : 200);
    }

    // ---------- Pabakal: "buy it for me" from any stall ----------

    /** More stores on one Pabakal (the service caps how many). */
    private const EXTRA_STORE_RULES = [
        'extra_stores' => 'nullable|array|max:5', 'extra_stores.*.name' => 'required|string|min:2|max:120', 'extra_stores.*.address' => 'nullable|string|max:200',
        'extra_stores.*.lat' => 'required|numeric|between:-90,90', 'extra_stores.*.lng' => 'required|numeric|between:-180,180',
        'extra_stores.*.items' => 'nullable|string|max:1000',   // what to buy at that store
    ];

    public function pabakalQuote(Request $request)
    {
        $d = $request->validate(['store_lat' => 'required|numeric|between:-90,90', 'store_lng' => 'required|numeric|between:-180,180',
            'lat' => 'required|numeric|between:-90,90', 'lng' => 'required|numeric|between:-180,180'] + self::EXTRA_STORE_RULES);
        return $this->food->pabakalQuote($request->user()->city, $d['store_lat'], $d['store_lng'], $d['lat'], $d['lng'], $d['extra_stores'] ?? []);
    }

    /** How many free riders are near the store (counts only). */
    public function pabakalRiders(Request $request)
    {
        $d = $request->validate(['lat' => 'required|numeric|between:-90,90', 'lng' => 'required|numeric|between:-180,180']);
        return $this->food->ridersNear($request->user()->city, (float) $d['lat'], (float) $d['lng']);
    }

    public function storePabakal(Request $request)
    {
        $user = $request->user();
        if (! $user->name) throw new DomainException('Add your name in Account before ordering.', 'profile_incomplete');
        // Anti-spoofing: no orders from a phone faking its location or a rooted phone (fake addresses waste riders' trips).
        app(\App\Services\PassengerReliability::class)->assertTrustedDevice($user, $request, (int) $user->city_id);
        $key = (string) $request->header('Idempotency-Key');
        if (! preg_match('/^[A-Za-z0-9-]{16,64}$/', $key)) throw new DomainException('Missing or invalid Idempotency-Key header.', 'idempotency_key_required', 400);
        $d = $request->validate([
            'store_name' => 'required|string|min:2|max:120', 'store_address' => 'nullable|string|max:200',
            'store_lat' => 'required|numeric|between:-90,90', 'store_lng' => 'required|numeric|between:-180,180',
            'request_text' => 'required|string|min:3|max:1000', 'budget' => 'nullable|numeric|min:20',
            'lat' => 'required|numeric|between:-90,90', 'lng' => 'required|numeric|between:-180,180',
            'address' => 'nullable|string|max:200', 'deliver_note' => 'nullable|string|max:200',
            'promo_code' => 'nullable|string|max:20',
        ] + self::EXTRA_STORE_RULES);
        $d['store_name'] = strip_tags($d['store_name']);
        $d['request_text'] = strip_tags($d['request_text']);
        [$order, $created] = $this->food->placePabakal($user, $user->city, $d, $key);
        return response()->json(['order' => FoodOrderView::make($order, 'customer'), 'created' => $created], $created ? 201 : 200);
    }

    // ---------- Padala: send a parcel with a rider ----------

    public function padalaQuote(Request $request)
    {
        $d = $request->validate(['pickup_lat' => 'required|numeric|between:-90,90', 'pickup_lng' => 'required|numeric|between:-180,180',
            'lat' => 'required|numeric|between:-90,90', 'lng' => 'required|numeric|between:-180,180', 'parcel_size' => 'required|string|max:10',
            'promo_code' => 'nullable|string|max:20']);
        $city = $request->user()->city;
        $q = $this->food->padalaQuote($city, $d['pickup_lat'], $d['pickup_lng'], $d['lat'], $d['lng'], $d['parcel_size']);
        $q['promo'] = null;
        if (filled($d['promo_code'] ?? null)) {
            $p = $this->promos->evaluate($request->user(), $city, $d['promo_code'],
                ['type' => 'padala', 'subtotal' => 0, 'delivery_fee' => $q['delivery_fee']]);
            $q['promo'] = ['label' => $p['label'], 'discount' => $p['discount']];
        }
        $q['total'] = round($q['delivery_fee'] - ($q['promo']['discount'] ?? 0), 2);
        return $q;
    }

    public function storePadala(Request $request)
    {
        $user = $request->user();
        if (! $user->name) throw new DomainException('Add your name in Account before sending.', 'profile_incomplete');
        // Anti-spoofing: no orders from a phone faking its location or a rooted phone (fake addresses waste riders' trips).
        app(\App\Services\PassengerReliability::class)->assertTrustedDevice($user, $request, (int) $user->city_id);
        $key = (string) $request->header('Idempotency-Key');
        if (! preg_match('/^[A-Za-z0-9-]{16,64}$/', $key)) throw new DomainException('Missing or invalid Idempotency-Key header.', 'idempotency_key_required', 400);
        $d = $request->validate([
            'pickup_name' => 'required|string|min:2|max:120', 'pickup_address' => 'nullable|string|max:200',
            'pickup_lat' => 'required|numeric|between:-90,90', 'pickup_lng' => 'required|numeric|between:-180,180',
            'description' => 'required|string|min:3|max:300', 'parcel_size' => 'required|in:small,medium,large',
            'declared_value' => 'nullable|numeric|min:0', 'fee_payer' => 'required|in:sender,receiver', 'weight_kg' => 'required|numeric|gt:0|max:100',
            'receiver_name' => 'required|string|min:2|max:80', 'receiver_phone' => 'required|string|max:20',
            'lat' => 'required|numeric|between:-90,90', 'lng' => 'required|numeric|between:-180,180',
            'address' => 'nullable|string|max:200', 'deliver_note' => 'nullable|string|max:200',
            'promo_code' => 'nullable|string|max:20',
            // The sender confirms the parcel holds nothing the riders are not allowed to carry.
            'no_prohibited_items' => 'accepted',
        ]);
        $phone = \App\Services\OtpService::normalizePhone($d['receiver_phone']);
        if (! $phone) throw new DomainException('Enter the receiver\'s mobile number, e.g. 09171234567.', 'invalid_phone');
        $d['receiver_phone'] = $phone;
        foreach (['pickup_name', 'description', 'receiver_name'] as $f) $d[$f] = strip_tags($d[$f]);
        [$order, $created] = $this->food->placePadala($user, $user->city, $d, $key);
        return response()->json(['order' => FoodOrderView::make($order, 'customer'), 'created' => $created], $created ? 201 : 200);
    }

    /** Pabakal: raise the budget so the rider may spend more (prices were higher than expected). */
    public function raiseBudget(Request $request, FoodOrder $order)
    {
        $this->own($request, $order);
        $budget = (float) $request->validate(['budget' => 'required|integer|min:1|max:100000'])['budget'];
        return ['order' => FoodOrderView::make($this->food->raiseBudget($order, $request->user(), $budget), 'customer')];
    }

    /** The sender confirms the receiver got the parcel (when the code can't be used). */
    public function confirmReceived(Request $request, FoodOrder $order)
    {
        $this->own($request, $order);
        if (! $order->isPadala()) abort(404);
        return ['order' => FoodOrderView::make($this->food->transition($order, 'delivered', $request->user(), 'customer'), 'customer')];
    }

    // ---------- Pharmacy prescriptions ----------

    /** Upload a prescription photo first; the order then points at it. Kept private and deleted after 30 days. */
    public function uploadPrescription(Request $request)
    {
        $request->validate(['photo' => 'required|image|mimes:jpg,jpeg,png,webp|max:8192']);
        $user = $request->user();
        if (Prescription::where('user_id', $user->id)->where('created_at', '>', now()->subDay())->count() >= 10) {
            throw new DomainException('Too many prescription uploads today.', 'too_many_uploads', 429);
        }
        $file = $request->file('photo');
        $path = \App\Support\SecureFile::put($file, 'prescriptions');
        $rx = Prescription::create(['user_id' => $user->id, 'path' => $path]);
        return response()->json(['prescription_id' => $rx->id], 201);
    }

    // ---------- Promos ----------

    /** Check a code before placing (also used for Pabakal; Padala checks in its own quote). Throttled. */
    public function checkPromo(Request $request)
    {
        $d = $request->validate(['code' => 'required|string|max:20', 'type' => 'required|in:store,pabakal,padala',
            'merchant_id' => 'nullable|integer', 'subtotal' => 'required|numeric|min:0|max:100000',
            'delivery_fee' => 'required|numeric|min:0|max:10000']);
        $p = $this->promos->evaluate($request->user(), $request->user()->city, $d['code'], $d);
        return ['label' => $p['label'], 'discount' => $p['discount'], 'summary' => $p['promo']->describe(), 'owner' => $p['promo']->ownerName()];
    }

    /** The LazeePH promo this order gets by itself (e.g. free delivery on a first order), or null. Placing applies it too. */
    public function autoPromo(Request $request)
    {
        $d = $request->validate(['type' => 'required|in:store,pabakal,padala', 'subtotal' => 'required|numeric|min:0|max:100000',
            'delivery_fee' => 'required|numeric|min:0|max:10000']);
        $p = $this->promos->best($request->user(), $request->user()->city, $d);
        return ['promo' => $p ? ['code' => $p['promo']->code, 'label' => $p['label'], 'discount' => $p['discount'],
            'summary' => $p['promo']->describe(), 'owner' => 'LazeePH'] : null];
    }

    /** Checkout voucher list: what each promo saves on this order, best first (see PromoService::available). */
    public function availablePromos(Request $request)
    {
        $d = $request->validate(['type' => 'required|in:store,pabakal,padala', 'merchant_id' => 'nullable|integer',
            'subtotal' => 'required|numeric|min:0|max:100000', 'delivery_fee' => 'required|numeric|min:0|max:10000']);
        return $this->promos->available($request->user(), $request->user()->city, $d);
    }

    /** My vouchers (referral rewards) and my personal referral code. */
    public function vouchers(Request $request)
    {
        $user = $request->user();
        $vouchers = Promo::with('merchant')->where('kind', 'voucher')->where('user_id', $user->id)
            ->where('active', true)->latest()->limit(50)->get()->filter->isLive()->map->view()->values();
        $programmes = Promo::with('merchant')->where('city_id', $user->city_id)->where('kind', 'referral')->where('active', true)
            ->get()->filter->isLive()->map(fn ($p) => ['owner' => $p->ownerName(), 'friend_gets' => $p->describe(), 'you_get' => '₱'.number_format($p->reward_value, 0)])->values();
        return ['referral_code' => $this->promos->referralCode($user), 'vouchers' => $vouchers, 'programmes' => $programmes];
    }

    public function active(Request $request)
    {
        // Food orders and Pabakal / Padala together (two databases).
        $orders = FoodOrder::both(fn ($o) => $o->where('customer_id', $request->user()->id)
            ->where(fn ($q) => $q->whereIn('status', FoodOrder::OPEN)
                // Show a just-finished order once more so the customer sees the outcome (and can rate).
                ->orWhere(fn ($r) => $r->whereIn('status', FoodOrder::TERMINAL)->where('updated_at', '>=', now()->subMinutes(30))->whereNull('customer_rating')->whereNull('rider_rating'))))
            ->with(FoodOrderView::WITH)->latest()->limit(5)->get()->map(fn ($o) => $this->food->expireIfDue($o));
        return ['orders' => $orders->map(fn ($o) => FoodOrderView::make($o, 'customer'))->values()];
    }

    public function history(Request $request)
    {
        return FoodOrder::both(fn ($q) => $q->where('customer_id', $request->user()->id))->with(FoodOrderView::WITH)->latest()->paginate(15)
            ->through(fn ($o) => FoodOrderView::make($o, 'customer'));
    }

    public function show(Request $request, FoodOrder $order)
    {
        $this->own($request, $order);
        return ['order' => FoodOrderView::make($this->food->expireIfDue($order->load('city')), 'customer')];
    }

    public function cancel(Request $request, FoodOrder $order)
    {
        $this->own($request, $order);
        $reason = $request->validate(['reason' => 'nullable|string|max:200'])['reason'] ?? 'Cancelled by customer';
        return ['order' => FoodOrderView::make($this->food->transition($order, 'cancelled', $request->user(), 'customer', $reason), 'customer')];
    }

    public function rate(Request $request, FoodOrder $order)
    {
        $this->own($request, $order);
        $stars = (int) $request->validate(['stars' => 'required|integer|between:1,5'])['stars'];
        if ($order->status !== 'delivered') throw new DomainException('You can rate an order after it is delivered.', 'not_delivered');
        if ($order->customer_rating || $order->rider_rating) throw new DomainException('You already rated this order.', 'already_rated', 409);
        // Pabakal has no store account: the rating is for the rider.
        // Claimed in one step: a double tap can't count the rating twice.
        $col = $order->isErrand() ? 'rider_rating' : 'customer_rating';
        if (! $order::whereKey($order->id)->whereNull('customer_rating')->whereNull('rider_rating')->update([$col => $stars])) {
            throw new DomainException('You already rated this order.', 'already_rated', 409);
        }
        if ($order->isErrand()) {
            DB::transaction(function () use ($order, $stars) {
                $r = \App\Models\Rider::whereKey($order->rider_id)->lockForUpdate()->first();
                if ($r) $r->update(['rating_avg' => ($r->rating_avg * $r->rating_count + $stars) / ($r->rating_count + 1), 'rating_count' => $r->rating_count + 1]);
            });
            return ['order' => FoodOrderView::make($order->fresh(), 'customer')];
        }
        DB::transaction(function () use ($order, $stars) {
            $m = Merchant::whereKey($order->merchant_id)->lockForUpdate()->first();
            $m->update(['rating_avg' => ($m->rating_avg * $m->rating_count + $stars) / ($m->rating_count + 1), 'rating_count' => $m->rating_count + 1]);
        });
        return ['order' => FoodOrderView::make($order->fresh(), 'customer')];
    }

    private function validateCart(Request $request): array
    {
        return $request->validate([
            'merchant_id' => 'required|integer', 'lat' => 'required|numeric|between:-90,90', 'lng' => 'required|numeric|between:-180,180',
            'items' => 'required|array|min:1|max:60', 'items.*.id' => 'required|integer', 'items.*.qty' => 'required|integer|min:1|max:99',
            'items.*.note' => 'nullable|string|max:120',
        ]);
    }

    private function merchantFor(Request $request, array $d): Merchant
    {
        $m = Merchant::find($d['merchant_id']);
        if (! $m || $m->city_id !== $request->user()->city_id || $m->status !== 'active' || ! in_array($m->store_type ?? 'food', $request->user()->city->storeTypes(), true)) {
            throw new DomainException('This store is not available.', 'merchant_not_found', 404);
        }
        return $m;
    }

    private function own(Request $request, FoodOrder $order): void
    {
        if ($order->customer_id !== $request->user()->id) abort(404);
    }
}
