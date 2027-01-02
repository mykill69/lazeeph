<?php

namespace App\Http\Controllers\Api\Ilista;

use App\Exceptions\DomainException;
use App\Http\Controllers\Controller;
use App\Models\Ilista\Prefs;
use App\Models\Ilista\Task;
use App\Models\Ilista\TaskList;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;

/**
 * Shared by the iLista controllers. Every record is looked up WITH the signed-in user's id, so a guessed id of
 * someone else's record is simply "not found" (404), never shown or changed.
 */
abstract class Base extends Controller
{
    /** @template T of Model @param class-string<T> $class @return T */
    protected function own(Request $r, string $class, $id): Model
    {
        return $class::where('user_id', $r->user()->id)->whereKey((int) $id)->firstOrFail();
    }

    protected function prefs(Request $r): Prefs
    {
        return Prefs::for($r->user()->id);
    }

    /** A cap per user, so one account cannot fill the database. */
    protected function cap(Request $r, string $class, string $what): void
    {
        $max = (int) config("trike.ilista.limits.{$what}", 1000);
        // Done times of a repeating task are history, not new tasks: they don't count (and only the last 50 are kept).
        $q = $class::where('user_id', $r->user()->id);
        if ($class === Task::class) $q->whereNull('repeat_of');
        if ($q->count() >= $max) {
            throw new DomainException("You have reached the limit of {$max} {$what}. Delete some old ones first.", 'ilista_limit', 422);
        }
    }

    /** A local date (+ optional time) on the user's clock → the stored instant (app time zone). No time = all day (stored as local midnight). */
    protected function localToUtc(?string $date, ?string $time, string $tz): array
    {
        if (! $date) return [null, false];
        $at = CarbonImmutable::createFromFormat('Y-m-d H:i', $date.' '.($time ?: '00:00'), $tz);
        if (! $at) throw new DomainException('That date is not valid.', 'invalid_date', 422);
        return [$at->setTimezone(config('app.timezone')), ! $time];
    }

    /** A stored UTC time (a Carbon, or the raw string an aggregate like min() returns) on the user's clock. */
    protected function local(\DateTimeInterface|string|null $at, string $tz): ?string
    {
        if (! $at) return null;
        $at = is_string($at) ? CarbonImmutable::parse($at, config('app.timezone')) : CarbonImmutable::instance($at);
        return $at->setTimezone($tz)->toIso8601String();
    }

    protected function taskView(Task $t, string $tz): array
    {
        $due = $t->due_at ? CarbonImmutable::instance($t->due_at)->setTimezone($tz) : null;
        return [
            'id' => $t->id, 'kind' => $t->kind, 'title' => $t->title, 'notes' => $t->notes, 'category' => $t->category,
            'tags' => $t->tags ?? [], 'priority' => $t->priority, 'all_day' => $t->all_day,
            'due_at' => $due?->toIso8601String(), 'due_date' => $due?->format('Y-m-d'), 'due_time' => $due && ! $t->all_day ? $due->format('H:i') : null,
            'remind' => array_values($t->remind ?? []), 'recur' => $t->recur, 'recur_until' => $t->recur_until?->format('Y-m-d'), 'nag' => $t->nag,
            'amount' => $t->amount !== null ? (float) $t->amount : null, 'list_id' => $t->list_id, 'parent_id' => $t->parent_id,
            'done' => $t->done_at !== null, 'done_at' => $this->local($t->done_at, $tz), 'overdue' => $t->isOverdue(),
            'steps' => $t->relationLoaded('steps') ? $t->steps->map(fn (Task $s) => ['id' => $s->id, 'title' => $s->title, 'done' => $s->done_at !== null])->values() : null,
            'updated_at' => $this->local($t->updated_at, $tz),
        ];
    }

    protected function listView(TaskList $l, string $tz, bool $items = false): array
    {
        $all = $l->relationLoaded('items') ? $l->items : null;
        $cents = fn ($rows) => $rows->sum(fn ($i) => $i->price !== null ? (int) round((float) $i->price * 100) * ($i->qty !== null ? (float) $i->qty : 1) : 0);
        return [
            'id' => $l->id, 'name' => $l->name, 'kind' => $l->kind, 'note' => $l->note, 'color' => $l->color, 'store' => $l->store,
            'buy_at' => $this->local($l->buy_at, $tz), 'used_at' => $this->local($l->used_at, $tz), 'used_order_id' => $l->used_order_id,
            'archived' => $l->archived_at !== null,
            'total' => $all ? $all->count() : (int) ($l->items_count ?? 0),
            'done' => $all ? $all->where('done', true)->count() : (int) ($l->done_count ?? 0),
            // Estimates in pesos, worked out in centavos (no float money): qty × unit price of what is still to buy / bought.
            'estimate' => $all ? round($cents($all->where('done', false)) / 100, 2) : null,
            'spent' => $all ? round($cents($all->where('done', true)) / 100, 2) : null,
            'items' => $items && $all ? $all->map(fn ($i) => [
                'id' => $i->id, 'name' => $i->name, 'qty' => $i->qty !== null ? (float) $i->qty : null, 'unit' => $i->unit,
                'price' => $i->price !== null ? (float) $i->price : null, 'note' => $i->note, 'done' => $i->done, 'position' => $i->position,
            ])->values() : null,
            'updated_at' => $this->local($l->updated_at, $tz),
        ];
    }
}
