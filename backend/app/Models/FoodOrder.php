<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class FoodOrder extends Model
{
    use InDomain;
    protected const DOMAIN = 'food';
    use BelongsToCity;

    public const OPEN = ['placed', 'accepted', 'ready', 'picked_up'];
    public const TERMINAL = ['delivered', 'rejected', 'cancelled', 'expired'];
    /** A rider may take the job once the kitchen has accepted it, and until pickup. */
    public const CLAIMABLE = ['accepted', 'ready'];

    protected $guarded = ['id'];
    protected $hidden = ['handover_code'];
    protected $casts = [
        'subtotal' => 'float', 'delivery_fee' => 'float', 'total' => 'float', 'budget' => 'float', 'items_total' => 'float',
        'store_lat' => 'float', 'store_lng' => 'float', 'declared_value' => 'float', 'discount' => 'float', 'purchased_at' => 'datetime', 'deliver_lat' => 'float', 'deliver_lng' => 'float',
        'accepted_at' => 'datetime', 'ready_at' => 'datetime', 'driver_assigned_at' => 'datetime', 'picked_up_at' => 'datetime',
        'delivered_at' => 'datetime', 'cancelled_at' => 'datetime',
        'extra_stores' => 'array', 'extra_store_fee' => 'float', 'list_version' => 'integer', 'list_lock_until' => 'datetime',
    ];

    protected static function booted(): void
    {
        // Live updates: the customer, the store, the rider or driver, and (while it waits for one) the city's riders.
        static::saved(function (FoodOrder $o) {
            if (! \App\Services\Realtime::enabled()) return;
            $ch = ['user.'.$o->customer_id, 'merchant.'.$o->merchant_id, 'rider.'.$o->rider_id, 'rider.'.$o->getOriginal('rider_id'), 'driver.'.$o->driver_id];
            if (! $o->rider_id || $o->wasChanged('rider_id') || $o->wasChanged('status')) $ch[] = 'riders.city.'.$o->city_id;
            \App\Services\Realtime::publish(array_filter($ch, fn ($c) => ! str_ends_with($c, '.')), 'order', ['id' => $o->id]);
        });
        // Food orders live in the food database, Pabakal and Padala in the Pasugo database.
        static::creating(function (FoodOrder $o) {
            if ($o->isErrand() !== $o instanceof PasugoOrder) {
                throw new \LogicException('Create Pabakal and Padala orders with PasugoOrder, store orders with FoodOrder.');
            }
        });
    }

    // ---------------------------------------------------------------- food and Pasugo orders together

    /** The class for a row: by its type, or by its id when the type wasn't selected. */
    public static function classFor(?string $type, $id = null): string
    {
        if ($type !== null) return in_array($type, PasugoOrder::TYPES, true) ? PasugoOrder::class : FoodOrder::class;
        return $id !== null && (int) $id >= PasugoOrder::ID_START ? PasugoOrder::class : FoodOrder::class;
    }

    /** Rows read through a union come back as the right class, so saving one writes to its own table. */
    public function newFromBuilder($attributes = [], $connection = null)
    {
        $a = (array) $attributes;
        $class = isset($a['type']) ? self::classFor($a['type']) : static::class;
        return $class === static::class ? parent::newFromBuilder($attributes, $connection) : (new $class)->newFromBuilder($attributes, $connection);
    }

    /** Find an order of either kind by id. */
    public static function locate($id): ?FoodOrder
    {
        if (! is_numeric($id)) return null;
        return (int) $id >= PasugoOrder::ID_START ? PasugoOrder::find($id) : (FoodOrder::query()->find($id) ?? PasugoOrder::find($id));
    }

    /** /orders/{order} finds a food or a Pasugo order. */
    public function resolveRouteBinding($value, $field = null)
    {
        return $field ? parent::resolveRouteBinding($value, $field) : self::locate($value);
    }

    /**
     * Both kinds, filtered the same way, as one query (UNION ALL of two indexed queries).
     * Use plain column names in $scope (no table prefix). Chain latest(), paginate(), get(), exists(), count().
     * For sum() or avg() use anyKind() (a union only sets the summed column on its first half).
     */
    public static function both(callable $scope): \Illuminate\Database\Eloquent\Builder
    {
        $food = FoodOrder::query();
        $pasugo = PasugoOrder::query();
        $scope($food);
        $scope($pasugo);
        return $food->unionAll($pasugo->toBase());
    }

    /** Both kinds as one table named food_orders, for reports that join or prefix columns (food_orders.city_id). */
    public static function anyKind(): \Illuminate\Database\Eloquent\Builder
    {
        $union = \Illuminate\Support\Facades\DB::table((new FoodOrder)->getTable())->unionAll(\Illuminate\Support\Facades\DB::table((new PasugoOrder)->getTable()));
        return FoodOrder::query()->fromSub($union, 'food_orders');
    }

    public function merchant() { return $this->belongsTo(Merchant::class); }
    public function customer() { return $this->belongsTo(User::class, 'customer_id'); }
    public function driver() { return $this->belongsTo(Driver::class); }
    public function items() { return $this->hasMany(FoodOrderItem::class, 'food_order_id'); }
    public function rider() { return $this->belongsTo(Rider::class); }
    public function riderGroup() { return $this->belongsTo(RiderGroup::class); }
    public function messages() { return $this->hasMany(OrderMessage::class, 'food_order_id'); }

    public function isPabakal(): bool { return $this->type === 'pabakal'; }
    public function isPadala(): bool { return $this->type === 'padala'; }
    /** Pabakal and Padala: no store account, a delivery rider does the whole job. */
    public function isErrand(): bool { return in_array($this->type, ['pabakal', 'padala'], true); }
    public function promo() { return $this->belongsTo(Promo::class); }
    public function prescription() { return $this->belongsTo(Prescription::class); }
    /** Someone (tricycle driver or delivery rider) is carrying it. */
    public function hasCourier(): bool { return (bool) ($this->active_driver_id || $this->active_rider_id); }
    /** Where the courier collects the goods. */
    public function pickupPoint(): array
    {
        return $this->isErrand() ? ['lat' => $this->store_lat, 'lng' => $this->store_lng, 'name' => $this->store_name, 'address' => $this->store_address]
            : ['lat' => $this->merchant?->lat, 'lng' => $this->merchant?->lng, 'name' => $this->merchant?->name, 'address' => $this->merchant?->address];
    }

    public function isOpen(): bool { return in_array($this->status, self::OPEN, true); }
}
