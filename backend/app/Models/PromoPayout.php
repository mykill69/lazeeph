<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * LazeePH owes a rider (or a tricycle driver) the discount of a LazeePH promo: the customer paid them that much less
 * cash. Written once when the order is delivered. A freelance rider is paid back by having their next LazeePH job fees
 * covered (used_amount); whatever is left (or all of it, for group riders and tricycle drivers) staff pay in cash.
 */
class PromoPayout extends Model
{
    protected $guarded = ['id'];
    protected $casts = ['amount' => 'float', 'used_amount' => 'float', 'earned_at' => 'datetime', 'paid_at' => 'datetime'];

    public function promo() { return $this->belongsTo(Promo::class); }

    public function view(): array
    {
        return [
            'id' => $this->id, 'reference' => $this->reference, 'type' => $this->order_type,
            'payee_type' => $this->payee_type, 'payee_id' => $this->payee_id, 'payee' => $this->payee_name,
            'amount' => $this->amount, 'used_for_fees' => $this->used_amount, 'left' => round($this->amount - $this->used_amount, 2), 'status' => $this->status, 'promo' => $this->promo?->title,
            'at' => $this->earned_at->toIso8601String(), 'paid_at' => $this->paid_at?->toIso8601String(), 'payment_ref' => $this->payment_ref,
        ];
    }
}
