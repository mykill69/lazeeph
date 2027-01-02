<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** LazeePH's share of one delivered order. Written once at delivery, with the rate used then; never edited. */
class LedgerEntry extends Model
{
    public const UPDATED_AT = null;
    public const KINDS = ['store_commission' => 'Store commission', 'job_fee' => 'Delivery job fee'];

    protected $guarded = ['id'];
    protected $casts = ['base' => 'float', 'rate' => 'float', 'amount' => 'float', 'earned_at' => 'datetime'];

    // Only Pabakal and Padala need the order itself (their store name); a store order shows the merchant.
    public function order() { return $this->belongsTo(PasugoOrder::class, 'food_order_id'); }
    public function rider() { return $this->belongsTo(Rider::class); }
    public function merchant() { return $this->belongsTo(Merchant::class); }
    public function statement() { return $this->belongsTo(Statement::class); }

    /** One row of a ledger, as stores, riders and staff see it. No customer details. */
    public function view(): array
    {
        return [
            'id' => $this->id, 'at' => $this->earned_at->toIso8601String(), 'reference' => $this->reference,
            'type' => $this->order_type, 'kind' => $this->kind,
            'rider' => $this->rider_id ? ['id' => $this->rider_id, 'name' => $this->rider?->user?->name, 'code' => $this->rider?->rider_code] : null,
            'store' => $this->merchant?->name ?? $this->order?->store_name,
            'earned' => $this->base, 'rate' => $this->rate, 'fee' => $this->amount, 'promo_credit' => (float) $this->promo_credit,
            'statement' => $this->statement?->number, 'billed' => (bool) $this->statement_id,
        ];
    }
}
