<?php

namespace App\Services\Ilista;

use App\Models\AppNotification;
use App\Models\Ilista\Prefs;
use App\Models\Ilista\Reminder;
use App\Models\Ilista\Task;
use App\Models\Ilista\TaskList;
use App\Services\Notifier;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * The iLista reminder engine. The server, not the phone, owns every reminder:
 *
 * - plan(): whenever a task changes, its pending reminders are cancelled and made again from its current
 *   due time, repeat rule and offsets. Only the NEXT occurrence is planned (no endless future rows).
 * - run() (every minute, `ilista:remind`): claims due rows one by one (pending → sending, a conditional update,
 *   so two schedulers can never both send one), respects quiet hours and muted categories, then sends through
 *   Notifier: an in-app notification (live via the relay) plus phone / browser push.
 * - Each row has a unique key (task + kind + occurrence time): the same occurrence can never be queued twice.
 *
 * Repeat policy: an appointment (event) moves on to its next time by itself once it has passed. A task or bill
 * that repeats stays due (and overdue) until it is ticked off; ticking it off moves it to the next time.
 * Quiet hours: a reminder that falls inside them waits until they end (the row is kept, marked held), unless the
 * task is Urgent.
 */
class Reminders
{
    public const SNOOZE = [5, 10, 30, 60];
    public const OFFSETS = [0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10080];
    private const NAG_MAX = 3;          // at most three "still open" nudges per occurrence
    private const BATCH = 300;

    public function __construct(private Notifier $notifier) {}

    // ------------------------------------------------------------------ repeat rules

    /** The occurrence after $from, in the user's time zone so "9:00 every Monday" stays 9:00. */
    public static function next(Task $t, CarbonImmutable $from, string $tz): ?CarbonImmutable
    {
        if (! $t->recur || ! $t->due_at) return null;
        $at = CarbonImmutable::parse($t->due_at)->setTimezone($tz);
        $limit = $t->recur_until ? CarbonImmutable::parse($t->recur_until->format('Y-m-d'), $tz)->endOfDay() : null;
        $fromLocal = $from->setTimezone($tz);
        // Day-of-month and time come from the ORIGINAL due date, so Jan 31 → Feb 28 → Mar 31, not Mar 28.
        $day = $at->day;
        for ($i = 0; $i < 800; $i++) {
            $at = match ($t->recur) {
                'daily' => $at->addDay(),
                'weekdays' => $at->addDay()->isWeekend() ? $at->addDay()->next(CarbonImmutable::MONDAY)->setTimeFrom($at) : $at->addDay(),
                'weekly' => $at->addWeek(),
                'monthly' => ($m = $at->startOfMonth()->addMonthNoOverflow())->setDay(min($day, $m->daysInMonth))->setTimeFrom($at),
                'yearly' => $at->addYearNoOverflow(),
            };
            if ($limit && $at->greaterThan($limit)) return null;
            if ($at->greaterThan($fromLocal)) return $at->setTimezone(config('app.timezone'));
        }
        return null;
    }

    /** All occurrences of $t between two instants (for the calendar). Capped. */
    public static function occurrences(Task $t, CarbonImmutable $from, CarbonImmutable $to, string $tz, int $cap = 62): array
    {
        if (! $t->due_at) return [];
        $out = [];
        $at = CarbonImmutable::parse($t->due_at);
        if ($at->betweenIncluded($from, $to)) $out[] = $at;
        if (! $t->recur) return $out;
        $cursor = $at->lessThan($from) ? $from->subSecond() : $at;
        while (count($out) < $cap && ($n = self::next($t, $cursor, $tz)) && $n->lessThanOrEqualTo($to)) {
            $out[] = $n;
            $cursor = $n;
        }
        return $out;
    }

    // ------------------------------------------------------------------ planning

    /** Cancel and re-make a task's pending reminders from its current state. Call after every change. */
    public function plan(Task $t): void
    {
        $this->cancel(task: $t->id);
        if ($t->trashed() || $t->done_at || ! $t->due_at) return;
        $due = CarbonImmutable::parse($t->due_at);
        $prefs = Prefs::for($t->user_id);
        if (in_array($t->category, $prefs->muted ?? [], true)) return;
        // An all-day item has no clock time: "at the time" means 8:00 that morning, offsets count from there.
        $anchor = $t->all_day ? $due->setTimezone($prefs->tz)->setTime(8, 0)->setTimezone(config('app.timezone')) : $due;
        $now = CarbonImmutable::now();
        $rows = [];
        foreach (array_unique(array_map('intval', $t->remind ?? [])) as $min) {
            $at = $anchor->subMinutes($min);
            if ($at->greaterThan($now)) $rows[] = ['kind' => $min === 0 ? 'due' : 'before', 'at' => $at];
        }
        // Nudge once after it is due, if it should nag and is not an appointment.
        if ($t->nag && $t->kind !== 'event' && $prefs->nag_hours > 0) {
            $at = $anchor->addHours($prefs->nag_hours);
            if ($at->greaterThan($now)) $rows[] = ['kind' => 'overdue', 'at' => $at];
        }
        // An appointment with no reminder of its own still needs a row to move it on after it passes.
        if ($t->kind === 'event' && $t->recur && ! $rows) $rows[] = ['kind' => 'roll', 'at' => $anchor->addMinute()];
        foreach ($rows as $r) $this->queue($t->user_id, $r['kind'], $r['at'], task: $t->id);
    }

    /** A "buy this later" shopping list: one reminder at buy_at. */
    public function planList(TaskList $l): void
    {
        $this->cancel(list: $l->id);
        if ($l->trashed() || $l->archived_at || $l->used_at || ! $l->buy_at || $l->buy_at->isPast()) return;
        $this->queue($l->user_id, 'list', CarbonImmutable::parse($l->buy_at), list: $l->id);
    }

    public function snooze(int $userId, int $minutes, ?int $task = null, ?int $list = null): Reminder
    {
        return $this->queue($userId, 'snooze', CarbonImmutable::now()->addMinutes($minutes)->startOfMinute(), task: $task, list: $list);
    }

    public function cancel(?int $task = null, ?int $list = null): void
    {
        Reminder::where('status', 'pending')
            ->when($task, fn ($q) => $q->where('task_id', $task))
            ->when($list, fn ($q) => $q->where('list_id', $list))
            ->when(! $task && ! $list, fn ($q) => $q->whereRaw('1 = 0'))
            ->update(['status' => 'cancelled', 'updated_at' => now()]);
    }

    private function queue(int $userId, string $kind, CarbonImmutable $at, ?int $task = null, ?int $list = null): Reminder
    {
        $at = $at->setTimezone(config('app.timezone'))->startOfMinute();
        $key = ($task ? "t{$task}" : "l{$list}").":{$kind}:".$at->format('YmdHi');
        // insertOrIgnore on the unique key: planning twice (or two requests at once) cannot double a reminder.
        // A cancelled row with the same key is revived (the user moved it away and back).
        $r = Reminder::firstOrNew(['key' => $key]);
        if ($r->exists && $r->status !== 'cancelled') return $r;
        $r->fill(['user_id' => $userId, 'task_id' => $task, 'list_id' => $list, 'kind' => $kind, 'fire_at' => $at,
            'status' => 'pending', 'held' => false, 'attempts' => 0, 'error' => null]);
        try {
            $r->save();
        } catch (\Illuminate\Database\QueryException $e) {
            if (! str_contains($e->getMessage(), 'Duplicate')) throw $e;
            $r = Reminder::where('key', $key)->firstOrFail();
        }
        return $r;
    }

    // ------------------------------------------------------------------ sending

    /** Send everything due. Returns how many notifications went out. */
    public function run(?CarbonImmutable $now = null): int
    {
        $now ??= CarbonImmutable::now();
        // A row stuck in "sending" (the worker died mid-way) goes back to pending, unless its notification exists.
        Reminder::where('status', 'sending')->where('updated_at', '<', $now->subMinutes(5))->limit(100)->get()->each(function (Reminder $r) {
            $sent = AppNotification::where('user_id', $r->user_id)->where('data->reminder', $r->key)->exists();
            $r->forceFill($sent ? ['status' => 'sent', 'sent_at' => now()] : ['status' => $r->attempts >= 3 ? 'cancelled' : 'pending', 'error' => 'retried after a stalled run'])->save();
        });

        $sent = 0;
        $due = Reminder::where('status', 'pending')->where('fire_at', '<=', $now)->orderBy('fire_at')->limit(self::BATCH)->get();
        foreach ($due as $r) {
            // Claim it: only one runner can move it from pending to sending.
            $claimed = Reminder::whereKey($r->id)->where('status', 'pending')->update(['status' => 'sending', 'attempts' => DB::raw('attempts + 1'), 'updated_at' => now()]);
            if (! $claimed) continue;
            try {
                $out = $this->deliver($r->refresh(), $now);
                if ($out === 'held') continue;
                $r->forceFill(['status' => $out === 'sent' ? 'sent' : 'cancelled', 'sent_at' => $out === 'sent' ? now() : null, 'error' => $out === 'sent' ? null : $out])->save();
                if ($out === 'sent') $sent++;
            } catch (\Throwable $e) {
                Log::warning('iLista reminder failed', ['reminder' => $r->id, 'error' => $e->getMessage()]);
                $r->forceFill(['status' => $r->attempts >= 3 ? 'cancelled' : 'pending', 'fire_at' => $now->addMinutes(2 ** $r->attempts), 'error' => mb_substr($e->getMessage(), 0, 160)])->save();
            }
        }
        $sent += $this->summaries($now);
        return $sent;
    }

    /** 'sent', 'held' (moved to after quiet hours) or the reason it was dropped. */
    private function deliver(Reminder $r, CarbonImmutable $now): string
    {
        $prefs = Prefs::for($r->user_id);
        $task = $r->task_id ? Task::where('user_id', $r->user_id)->find($r->task_id) : null;
        $list = $r->list_id ? TaskList::where('user_id', $r->user_id)->find($r->list_id) : null;
        if ($r->task_id && ! $task) return 'task gone';
        if ($r->list_id && ! $list) return 'list gone';

        if ($r->kind === 'roll') { $this->rollEvent($task, $prefs); return 'rolled'; }
        if ($task && $task->done_at && $r->kind !== 'summary') return 'already done';
        if ($task && in_array($task->category, $prefs->muted ?? [], true)) return 'category muted';
        if ($list && ($list->used_at || $list->archived_at)) return 'list used';

        // Quiet hours: wait until they end. Urgent tasks still come through.
        if (! $r->held && ($end = $prefs->quietEnd($now)) && ! ($task && $task->priority >= 3)) {
            $r->forceFill(['status' => 'pending', 'held' => true, 'fire_at' => $end])->save();
            return 'held';
        }

        [$type, $title, $body, $data] = $this->message($r, $task, $list, $prefs);
        $data['reminder'] = $r->key;
        // Lock-screen privacy: unless the user chose otherwise, the push says only that there is a reminder.
        $data['_push'] = $prefs->push_details ? null : ['title' => 'iLista reminder', 'body' => 'You have a reminder. Open LazeePH to see it.'];
        if (! $prefs->push) $data['_nopush'] = true;
        $this->notifier->notify($r->user_id, $type, $title, $body, $data);

        // After the due reminder: an appointment moves on; a nagging task gets its next nudge.
        if ($task && $task->kind === 'event' && $task->recur && in_array($r->kind, ['due', 'before'], true) && ! $this->hasLater($task, $r)) $this->rollEvent($task, $prefs);
        if ($task && $r->kind === 'overdue' && $task->nag && $prefs->nag_hours > 0) {
            $n = Reminder::where('task_id', $task->id)->where('kind', 'overdue')->where('status', 'sent')->where('fire_at', '>=', CarbonImmutable::parse($task->due_at))->count();
            if ($n + 1 < self::NAG_MAX) $this->queue($task->user_id, 'overdue', $now->addHours($prefs->nag_hours), task: $task->id);
        }
        return 'sent';
    }

    private function hasLater(Task $t, Reminder $r): bool
    {
        return Reminder::where('task_id', $t->id)->where('status', 'pending')->where('id', '!=', $r->id)->exists();
    }

    /** An appointment that has passed moves to its next time (or ends). */
    private function rollEvent(?Task $t, Prefs $prefs): void
    {
        if (! $t || ! $t->recur) return;
        $next = self::next($t, CarbonImmutable::now(), $prefs->tz);
        $next ? $t->forceFill(['due_at' => $next])->save() : $t->forceFill(['recur' => null])->save();
        if ($next) $this->plan($t);
    }

    private function message(Reminder $r, ?Task $t, ?TaskList $l, Prefs $prefs): array
    {
        if ($l) {
            $n = $l->items()->where('done', false)->count();
            $where = $l->store['name'] ?? null;
            return ['ilista.list', $r->kind === 'snooze' ? "Reminder: {$l->name}" : "Time to buy: {$l->name}",
                $n.' item'.($n === 1 ? '' : 's').($where ? " from {$where}" : '').'. Open Pabakal and a rider buys them for you.',
                ['ilista_list_id' => $l->id]];
        }
        $when = $this->when($t, $prefs);
        $label = ['task' => 'Task', 'bill' => 'Bill', 'event' => 'Appointment'][$t->kind] ?? 'Task';
        $amount = $t->amount ? ' · ₱'.number_format((float) $t->amount, 2) : '';
        [$type, $title, $body] = match ($r->kind) {
            'before' => ["ilista.{$t->kind}", ($t->kind === 'bill' ? 'Bill due soon: ' : 'Coming up: ').$t->title, "{$label} {$when}{$amount}"],
            'due' => ["ilista.{$t->kind}", ($t->kind === 'bill' ? 'Bill due today: ' : ($t->kind === 'event' ? 'Now: ' : 'Due now: ')).$t->title, "{$label} {$when}{$amount}"],
            'overdue' => ['ilista.overdue', 'Still open: '.$t->title, "Was due {$when}. Tick it off or snooze it."],
            default => ["ilista.{$t->kind}", 'Reminder: '.$t->title, "{$label} {$when}{$amount}"],
        };
        return [$type, $title, $body, ['ilista_task_id' => $t->id]];
    }

    private function when(Task $t, Prefs $prefs): string
    {
        if (! $t->due_at) return '';
        $at = CarbonImmutable::parse($t->due_at)->setTimezone($prefs->tz);
        $today = $prefs->now()->startOfDay();
        $day = $at->isSameDay($today) ? 'today' : ($at->isSameDay($today->addDay()) ? 'tomorrow' : ($at->isSameDay($today->subDay()) ? 'yesterday' : $at->format('D, M j')));
        return $t->all_day ? $day : $day.' at '.$at->format('g:i A');
    }

    /** The morning summary: what is due today and what is overdue. One per user per day (unique key). */
    private function summaries(CarbonImmutable $now): int
    {
        $sent = 0;
        Prefs::where('summary', true)->where('next_summary_at', '<=', $now)->limit(self::BATCH)->get()->each(function (Prefs $p) use ($now, &$sent) {
            $day = $now->setTimezone($p->tz);
            $claimed = Prefs::whereKey($p->user_id)->where('next_summary_at', $p->next_summary_at)->update(['next_summary_at' => $p->nextSummary()]);
            if (! $claimed) return;
            $end = $day->endOfDay()->setTimezone(config('app.timezone'));
            $open = Task::where('user_id', $p->user_id)->whereNull('done_at')->whereNull('parent_id')->where('kind', '!=', 'event')->whereNotNull('due_at');
            $today = (clone $open)->whereBetween('due_at', [$day->startOfDay()->setTimezone(config('app.timezone')), $end])->count();
            $late = (clone $open)->where('due_at', '<', $day->startOfDay()->setTimezone(config('app.timezone')))->count();
            $events = Task::where('user_id', $p->user_id)->where('kind', 'event')->whereBetween('due_at', [$now, $end])->count();
            if (! $today && ! $late && ! $events) return;
            $key = "s{$p->user_id}:summary:".$day->format('Ymd');
            $r = Reminder::firstOrCreate(['key' => $key], ['user_id' => $p->user_id, 'kind' => 'summary', 'fire_at' => $now, 'status' => 'sending']);
            if (! $r->wasRecentlyCreated) return;
            $parts = array_filter([$today ? "{$today} due today" : null, $late ? "{$late} overdue" : null, $events ? "{$events} appointment".($events > 1 ? 's' : '') : null]);
            $this->notifier->notify($p->user_id, 'ilista.summary', 'Your day in iLista', ucfirst(implode(', ', $parts)).'.',
                ['reminder' => $key, '_push' => $p->push_details ? null : ['title' => 'iLista', 'body' => 'Your day is ready. Open LazeePH to see it.'], ...($p->push ? [] : ['_nopush' => true])]);
            $r->forceFill(['status' => 'sent', 'sent_at' => now()])->save();
            $sent++;
        });
        return $sent;
    }
}
