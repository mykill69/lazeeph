<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Cash a rider handed to their group owner for the group's share. A mistake is voided, never deleted. */
class GroupRemittance extends Model
{
    use InDomain;
    protected const DOMAIN = 'pasugo';
    public const UPDATED_AT = null;

    protected $guarded = ['id'];
    protected $casts = ['amount' => 'float', 'received_at' => 'datetime', 'voided_at' => 'datetime'];

    public function rider() { return $this->belongsTo(Rider::class); }
    public function receiver() { return $this->belongsTo(User::class, 'received_by'); }
    public function scopeValid($q) { return $q->whereNull('voided_at'); }

    public function view(): array
    {
        return ['id' => $this->id, 'at' => $this->received_at->toIso8601String(), 'amount' => $this->amount,
            'rider' => ['id' => $this->rider_id, 'name' => $this->rider?->user?->name, 'code' => $this->rider?->rider_code],
            'receipt_no' => $this->receipt_no, 'note' => $this->note, 'by' => $this->receiver?->name,
            'voided' => $this->voided_at !== null, 'void_reason' => $this->void_reason];
    }
}
