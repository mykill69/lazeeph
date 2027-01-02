<?php

namespace App\Models\Ilista;

use App\Models\InDomain;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

/** A task, a bill or an appointment (kind). Owned by one user; every query is scoped by user_id. */
class Task extends Model
{
    use InDomain, SoftDeletes;

    protected const DOMAIN = 'ilista';
    protected $table = 'ilista_tasks';
    protected $guarded = ['id', 'user_id'];
    protected $casts = ['due_at' => 'datetime', 'done_at' => 'datetime', 'recur_until' => 'date', 'all_day' => 'boolean',
        'nag' => 'boolean', 'remind' => 'array', 'tags' => 'array', 'amount' => 'decimal:2', 'priority' => 'integer'];

    public const KINDS = ['task', 'bill', 'event'];
    public const RECUR = ['daily', 'weekdays', 'weekly', 'monthly', 'yearly'];
    public const PRIORITY = ['Low', 'Normal', 'High', 'Urgent'];

    public function steps() { return $this->hasMany(self::class, 'parent_id')->orderBy('id'); }

    /** The done times of a repeating task (each one its own done row). */
    public function repeats() { return $this->hasMany(self::class, 'repeat_of'); }

    /** The query form of isOverdue(): a timed task past its time, an all-day task past its day ($dayStart = start of the user's today). */
    public function scopeOverdue($q, $dayStart)
    {
        return $q->whereNull('done_at')->where('kind', '!=', 'event')->where(fn ($w) => $w
            ->where(fn ($t) => $t->where('all_day', false)->where('due_at', '<', now()))
            ->orWhere(fn ($a) => $a->where('all_day', true)->where('due_at', '<', $dayStart)));
    }

    public function isOverdue(): bool
    {
        return ! $this->done_at && $this->due_at && $this->kind !== 'event'
            && ($this->all_day ? $this->due_at->copy()->endOfDay()->isPast() : $this->due_at->isPast());
    }
}
