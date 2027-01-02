<?php

namespace App\Http\Presenters;

use App\Models\FoodOrder;

/**
 * One shape for every audience; contact details are shared only between the people on an open order.
 * $for: customer | merchant | driver | rider | admin
 * "driver" in the output is the courier (a delivery rider or an accredited tricycle driver), kind tells which.
 * For Pabakal orders, "merchant" describes the stall the customer named (it has no store account).
 */
class FoodOrderView
{
    public const LABEL = [
        'placed' => 'Waiting for the store', 'accepted' => 'Preparing', 'ready' => 'Ready for pickup', 'picked_up' => 'On the way',
        'delivered' => 'Delivered', 'rejected' => 'Declined by store', 'cancelled' => 'Cancelled', 'expired' => 'Not accepted',
    ];
    public const PABAKAL_LABEL = ['placed' => 'Finding a rider', 'accepted' => 'Rider is buying', 'picked_up' => 'On the way', 'expired' => 'No rider available'];
    /** Eager load these on a list of orders (with(FoodOrderView::WITH)): make() would otherwise query each row's relations. */
    public const WITH = ['merchant', 'items', 'customer', 'driver.user', 'driver.vehicle', 'rider.user', 'promo', 'city'];
    public const PADALA_LABEL = ['placed' => 'Finding a rider', 'accepted' => 'Rider is coming for the parcel', 'picked_up' => 'Parcel on the way', 'expired' => 'No rider available'];

    public static function make(FoodOrder $o, string $for): array
    {
        $o->loadMissing(['merchant', 'items', 'customer', 'driver.user', 'driver.vehicle', 'rider.user', 'promo']);
        $open = $o->isOpen();
        $pab = $o->isErrand();
        $m = $o->merchant;
        $courierView = $for === 'customer' || $for === 'admin' || $for === 'merchant';
        $labels = $o->isPadala() ? self::PADALA_LABEL : ($o->isPabakal() ? self::PABAKAL_LABEL : []);
        // Who funds the discount decides what the courier hands the store: a store promo lowers the store's take.
        $storeDiscount = $o->promo?->merchant_id ? (float) $o->discount : 0.0;

        return [
            'id' => $o->id, 'reference' => $o->reference, 'type' => $o->type, 'status' => $o->status,
            'status_label' => ($labels[$o->status] ?? null) ?? self::LABEL[$o->status] ?? $o->status,
            'discount' => (float) $o->discount,
            'promo' => $o->promo ? ['title' => $o->promo->title, 'code' => $o->promo->kind === 'referral' ? null : $o->promo->code,
                'funded_by' => $o->promo->isPlatform() ? 'lazee' : 'store'] : null,
            'pay_store' => $pab ? null : round((float) $o->subtotal - $storeDiscount, 2),
            'parcel' => $o->isPadala() ? [
                'description' => $o->request_text, 'size' => $o->parcel_size, 'kg' => $o->parcel_kg, 'declared_value' => $o->declared_value, 'fee_payer' => $o->fee_payer,
                'receiver_name' => $o->receiver_name,
                'receiver_phone' => ($open && in_array($for, ['customer', 'rider'], true)) || $for === 'admin' ? $o->receiver_phone : null,
                // Only the sender sees the code; they pass it to the receiver.
                'handover_code' => $for === 'customer' && $open ? $o->handover_code : null,
                'has_pickup_photo' => (bool) $o->pickup_photo_path,
            ] : null,
            'needs_prescription' => (bool) $o->prescription_id,
            'merchant' => $pab
                ? ['id' => null, 'name' => $o->store_name, 'address' => $o->store_address, 'lat' => $o->store_lat, 'lng' => $o->store_lng,
                    'brand_color' => '#C24B06', 'cover_url' => null, 'phone' => null]
                : ['id' => $m->id, 'name' => $m->name, 'address' => $m->address, 'lat' => $m->lat, 'lng' => $m->lng,
                    'brand_color' => $m->brand_color, 'cover_url' => $m->coverUrl(), 'phone' => $open && $for !== 'merchant' ? $m->phone : null],
            'items' => $o->items->map(fn ($i) => ['name' => $i->name, 'qty' => $i->qty, 'unit_price' => $i->unit_price, 'line_total' => $i->line_total, 'note' => $i->note])->values(),
            'list' => \App\Services\PabakalListService::state($o, $for),
            // Pabakal at more than one store: the stores after the first, and what they add to the fee.
            'extra_stores' => $o->isPabakal() ? \App\Services\PabakalListService::stores($o) : [], 'extra_store_fee' => (float) $o->extra_store_fee,
            'request_text' => $o->request_text, 'budget' => $o->budget, 'items_total' => $o->items_total, 'has_receipt' => (bool) $o->receipt_path,
            'items_count' => $o->items_count, 'subtotal' => $o->subtotal, 'delivery_fee' => $o->delivery_fee, 'total' => $o->total, 'distance_m' => $o->distance_m,
            'deliver' => ['lat' => $o->deliver_lat, 'lng' => $o->deliver_lng, 'address' => $o->deliver_address, 'note' => $o->deliver_note],
            'customer_note' => $o->customer_note,
            'lazeeph_fee' => $for === 'rider' ? \App\Services\EarningsService::riderFee($o) : null,
            'customer' => $for === 'customer' ? null : [
                'name' => $for === 'admin' ? $o->customer?->name : (strtok((string) $o->customer?->name, ' ') ?: 'Customer'),
                'phone' => ($open && in_array($for, ['merchant', 'driver', 'rider'], true)) || $for === 'admin' ? $o->customer?->phone : null,
            ],
            'driver' => self::courier($o, $for, $open, $courierView),
            'prep_minutes' => $o->prep_minutes,
            'placed_at' => $o->created_at?->toIso8601String(), 'accepted_at' => $o->accepted_at?->toIso8601String(),
            'ready_at' => $o->ready_at?->toIso8601String(), 'purchased_at' => $o->purchased_at?->toIso8601String(), 'picked_up_at' => $o->picked_up_at?->toIso8601String(),
            'delivered_at' => $o->delivered_at?->toIso8601String(), 'cancelled_at' => $o->cancelled_at?->toIso8601String(),
            'cancel_reason' => $o->cancel_reason, 'cancelled_by' => $o->cancelled_by,
            'my_rating' => $for === 'customer' ? ($pab ? $o->rider_rating : $o->customer_rating) : null,
        ];
    }

    private static function courier(FoodOrder $o, string $for, bool $open, bool $courierView): ?array
    {
        // The customer follows the courier live once the goods are on board (and a Pabakal rider from the moment they take it).
        $track = $for === 'customer' && ($o->status === 'picked_up' || ($o->isErrand() && $o->status === 'accepted'));
        if ($r = $o->rider) {
            return $r->publicCard() + [
                'kind' => 'rider', 'driver_code' => $r->rider_code, 'photo_url' => null,
                'phone' => $open && $courierView ? $r->user?->phone : null,
                'location' => $track && $r->hasFreshLocation() ? ['lat' => $r->lat, 'lng' => $r->lng, 'heading' => $r->heading] : null,
            ];
        }
        if ($d = $o->driver) {
            return [
                'kind' => 'driver', 'name' => $d->user?->name, 'driver_code' => $d->driver_code, 'plate_no' => $d->vehicle?->plate_no,
                'vehicle' => 'Tricycle', 'photo_url' => $d->photo_path ? url('api/v1/media/driver/'.$d->verify_token) : null,
                'phone' => $open && $courierView ? $d->user?->phone : null,
                'location' => $track && $d->hasFreshLocation() ? ['lat' => $d->lat, 'lng' => $d->lng, 'heading' => $d->heading] : null,
            ];
        }
        return null;
    }
}
