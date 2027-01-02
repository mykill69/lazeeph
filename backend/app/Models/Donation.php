<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** One Support LazeePH donation, recorded by the super admin from LazeePH's own account (see the create_donations migration). */
class Donation extends Model
{
    public const CHANNELS = ['gcash' => 'GCash', 'bank' => 'Bank transfer', 'cash' => 'Cash', 'other' => 'Other'];

    protected $guarded = ['id'];
    protected $casts = ['amount' => 'float', 'received_on' => 'date', 'voided_at' => 'datetime'];

    public function recorder() { return $this->belongsTo(User::class, 'recorded_by'); }
    public function voider() { return $this->belongsTo(User::class, 'voided_by'); }

    /** Partners see amounts and dates only; who gave, the reference and notes stay with the super admin. */
    public function view(bool $full): array
    {
        return [
            'id' => $this->id, 'received_on' => $this->received_on->toDateString(), 'amount' => $this->amount,
            'channel' => $this->channel, 'channel_label' => self::CHANNELS[$this->channel] ?? $this->channel,
            'void' => $this->voided_at !== null,
        ] + ($full ? [
            'reference' => $this->reference, 'donor_name' => $this->donor_name, 'note' => $this->note,
            'recorded_by' => $this->recorder?->name, 'recorded_at' => $this->created_at?->toIso8601String(),
            'voided_by' => $this->voider?->name, 'void_reason' => $this->void_reason,
        ] : []);
    }
}
