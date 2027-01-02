<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** A weekly bill from LazeePH to a store or a rider. Paid outside the app; staff mark it paid. */
class Statement extends Model
{
    use BelongsToCity;

    public const PAYERS = ['merchant' => 'Store', 'rider' => 'Rider'];
    /** Old bills of payers that no longer exist (history only). */
    public const PAST_PAYERS = ['rider_group' => 'Rider group (removed)'];

    protected $guarded = ['id'];
    protected $casts = ['gross' => 'float', 'amount_due' => 'float', 'period_start' => 'date', 'period_end' => 'date', 'due_on' => 'date',
        'reminded_at' => 'datetime', 'paid_at' => 'datetime'];

    public function entries() { return $this->hasMany(LedgerEntry::class); }
    public function settledBy() { return $this->belongsTo(User::class, 'settled_by'); }

    public function isOverdue(): bool { return $this->status === 'open' && $this->due_on->lt(today()); }

    public function view(): array
    {
        return [
            'id' => $this->id, 'number' => $this->number, 'payer_type' => $this->payer_type, 'payer_id' => $this->payer_id, 'payer_name' => $this->payer_name,
            'period_start' => $this->period_start->toDateString(), 'period_end' => $this->period_end->toDateString(),
            'jobs' => $this->jobs, 'gross' => $this->gross, 'amount_due' => $this->amount_due,
            'status' => $this->isOverdue() ? 'overdue' : $this->status, 'due_on' => $this->due_on->toDateString(),
            'paid_at' => $this->paid_at?->toIso8601String(), 'payment_ref' => $this->payment_ref, 'note' => $this->note,
            'settled_by' => $this->settledBy?->name,
        ];
    }
}
