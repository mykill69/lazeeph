<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

/** One change of LazeePH's charge rates for a city, in force from effective_at (see App\Services\Rates). */
class RateChange extends Model
{
    protected $guarded = ['id'];
    protected $casts = ['rates' => 'array', 'previous' => 'array', 'effective_at' => 'datetime', 'cancelled_at' => 'datetime'];

    public function creator() { return $this->belongsTo(User::class, 'created_by'); }
    public function canceller() { return $this->belongsTo(User::class, 'cancelled_by'); }

    public function scopeLive(Builder $q): Builder { return $q->whereNull('cancelled_at'); }

    public function view(?int $currentId = null): array
    {
        $status = match (true) {
            $this->cancelled_at !== null => 'cancelled',
            $this->effective_at->isFuture() => 'scheduled',
            $this->id === $currentId => 'in_effect',
            default => 'replaced',
        };
        return ['id' => $this->id, 'rates' => $this->rates, 'previous' => $this->previous, 'effective_at' => $this->effective_at->toIso8601String(),
            'note' => $this->note, 'status' => $status, 'by' => $this->creator?->name, 'created_at' => $this->created_at?->toIso8601String(),
            'cancelled_at' => $this->cancelled_at?->toIso8601String(), 'cancelled_by' => $this->canceller?->name];
    }
}
