<?php

namespace App\Http\Controllers\Api\Ilista;

use App\Exceptions\DomainException;
use App\Models\Ilista\Budget;
use App\Models\Ilista\Money;
use App\Models\Ilista\Prefs;
use App\Models\Ilista\Reminder;
use App\Models\Ilista\Task;
use App\Models\Ilista\TaskList;
use App\Services\Ilista\Reminders;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/** iLista tasks, bills and appointments; the home overview; the calendar; settings. */
class TaskController extends Base
{
    public function __construct(private Reminders $reminders) {}

    /** The overview: what to do next, not every number. */
    public function home(Request $r)
    {
        $u = $r->user()->id;
        $p = $this->prefs($r);
        $now = $p->now();
        [$start, $end] = [$now->startOfDay()->setTimezone(config('app.timezone')), $now->endOfDay()->setTimezone(config('app.timezone'))];
        $open = Task::where('user_id', $u)->whereNull('parent_id');

        $todayAll = (clone $open)->where('kind', '!=', 'event')->whereBetween('due_at', [$start, $end]);
        $upcoming = (clone $open)->whereNull('done_at')->where('due_at', '>=', now())->where('due_at', '<=', now()->addDays(7))
            ->orderBy('due_at')->limit(8)->get();
        $overdue = (clone $open)->overdue($start)->orderBy('due_at')->limit(5)->get();
        $lists = TaskList::where('user_id', $u)->whereNull('archived_at')->where('kind', 'shopping')
            ->withCount(['items', 'items as done_count' => fn ($q) => $q->where('done', true)])->latest('updated_at')->limit(3)->get();
        $recent = (clone $open)->latest('updated_at')->limit(5)->get();

        return [
            'today' => now()->setTimezone($p->tz)->toIso8601String(),
            'counts' => [
                'today' => (clone $todayAll)->count(),
                'done' => (clone $todayAll)->whereNotNull('done_at')->count(),
                'pending' => (clone $todayAll)->whereNull('done_at')->where(fn ($w) => $w->where('all_day', true)->orWhere('due_at', '>=', now()))->count(),
                'overdue' => (clone $open)->overdue($start)->count(),
            ],
            'upcoming' => $upcoming->map(fn ($t) => $this->taskView($t, $p->tz)),
            'overdue' => $overdue->map(fn ($t) => $this->taskView($t, $p->tz)),
            'lists' => $lists->map(fn ($l) => $this->listView($l, $p->tz)),
            'recent' => $recent->map(fn ($t) => $this->taskView($t, $p->tz)),
            'budget' => $this->budgetLine($u, $now),
            'pabakal' => TaskList::where('user_id', $u)->whereNull('archived_at')->whereNull('used_at')->whereNotNull('buy_at')->where('buy_at', '<=', now())
                ->whereHas('items', fn ($q) => $q->where('done', false))->count(),
        ];
    }

    private function budgetLine(int $u, CarbonImmutable $now): ?array
    {
        $b = Budget::where('user_id', $u)->where('category', '')->first();
        if (! $b) return null;
        $spent = (float) Money::where('user_id', $u)->where('type', 'expense')->whereBetween('on', [$now->startOfMonth()->toDateString(), $now->endOfMonth()->toDateString()])->sum('amount');
        return ['amount' => (float) $b->amount, 'spent' => round($spent, 2), 'left' => round((float) $b->amount - $spent, 2)];
    }

    public function index(Request $r)
    {
        $d = $r->validate([
            'status' => ['nullable', Rule::in(['open', 'done', 'overdue', 'all'])], 'kind' => ['nullable', Rule::in(Task::KINDS)],
            'category' => ['nullable', 'string', 'max:40'], 'q' => ['nullable', 'string', 'max:80'],
            'sort' => ['nullable', Rule::in(['due', 'priority', 'new'])], 'priority' => ['nullable', 'integer', 'between:0,3'],
        ]);
        $p = $this->prefs($r);
        $q = Task::where('user_id', $r->user()->id)->whereNull('parent_id')->with('steps');
        // "To do": not done, and a repeating task already ticked off for this time waits until its day.
        $due = fn ($w) => $w->whereNull('recur')
            ->orWhere('due_at', '<=', $p->now()->endOfDay()->setTimezone(config('app.timezone')))->orWhereDoesntHave('repeats');
        match ($d['status'] ?? 'open') {
            'open' => $q->whereNull('done_at')->where($due),
            'done' => $q->whereNotNull('done_at'),
            'overdue' => $q->overdue($p->now()->startOfDay()->setTimezone(config('app.timezone'))),
            'all' => null,
        };
        if (! empty($d['kind'])) $q->where('kind', $d['kind']);
        if (! empty($d['category'])) $q->where('category', $d['category']);
        if (isset($d['priority'])) $q->where('priority', $d['priority']);
        if (! empty($d['q'])) $q->where(fn ($w) => $w->where('title', 'like', '%'.addcslashes($d['q'], '%_\\').'%')->orWhere('notes', 'like', '%'.addcslashes($d['q'], '%_\\').'%'));
        match ($d['sort'] ?? 'due') {
            // Tasks with a date first, soonest first; then the rest, newest first.
            'due' => $q->orderByRaw('due_at IS NULL')->orderBy('due_at')->orderByDesc('priority')->orderByDesc('id'),
            'priority' => $q->orderByDesc('priority')->orderByRaw('due_at IS NULL')->orderBy('due_at'),
            'new' => $q->orderByDesc('id'),
        };
        $page = $q->paginate(30);
        $out = ['tasks' => collect($page->items())->map(fn ($t) => $this->taskView($t, $p->tz)), 'next' => $page->hasMorePages() ? $page->currentPage() + 1 : null,
            'categories' => $p->categoryList()];
        // The three numbers above the list (first page only): open, overdue, and done this week (Monday on the user's clock).
        if ($page->currentPage() === 1) {
            $mine = Task::where('user_id', $r->user()->id)->whereNull('parent_id')->where('kind', '!=', 'event');
            $week = $p->now()->startOfWeek()->setTimezone(config('app.timezone'));
            $doneWeek = (clone $mine)->where('done_at', '>=', $week)->count();
            $open = (clone $mine)->whereNull('done_at')->where($due)->count();   // the same rule as the To do list
            $all = (clone $mine)->whereNull('done_at')->count();
            $out['counts'] = ['open' => $open, 'waiting' => $all - $open, 'overdue' => (clone $mine)->overdue($p->now()->startOfDay()->setTimezone(config('app.timezone')))->count(),
                'done_week' => $doneWeek, 'week_pct' => $doneWeek + $open ? (int) round(100 * $doneWeek / ($doneWeek + $open)) : 0];
        }
        return $out;
    }

    public function show(Request $r, $id)
    {
        $t = $this->own($r, Task::class, $id)->load('steps');
        $p = $this->prefs($r);
        return ['task' => $this->taskView($t, $p->tz), 'categories' => $p->categoryList(),
            'next_reminder' => $this->local(Reminder::where('task_id', $t->id)->where('status', 'pending')->min('fire_at'), $p->tz)];
    }

    public function store(Request $r)
    {
        $this->cap($r, Task::class, 'tasks');
        $p = $this->prefs($r);
        $data = $this->validated($r, $p);
        if (! empty($data['parent_id'])) $this->own($r, Task::class, $data['parent_id']);
        $t = new Task($data);
        $t->user_id = $r->user()->id;
        DB::transaction(fn () => $t->save());
        $this->reminders->plan($t);
        return response(['task' => $this->taskView($t->load('steps'), $p->tz)], 201);
    }

    public function update(Request $r, $id)
    {
        $t = $this->own($r, Task::class, $id);
        $p = $this->prefs($r);
        $t->fill($this->validated($r, $p, $t))->save();
        $this->reminders->plan($t);   // date, repeat or reminders changed: the old reminders go, new ones are made
        return ['task' => $this->taskView($t->load('steps'), $p->tz)];
    }

    public function destroy(Request $r, $id)
    {
        $t = $this->own($r, Task::class, $id);
        DB::transaction(function () use ($t) {
            Task::where('user_id', $t->user_id)->where('parent_id', $t->id)->get()->each(function (Task $s) { $s->delete(); $this->reminders->cancel(task: $s->id); });
            $t->delete();
        });
        $this->reminders->cancel(task: $t->id);
        return response()->noContent();
    }

    /**
     * Tick off (or back on). Ticking off one time of a repeating task or bill saves that time as its own done row
     * (shown under Done) and moves the repeating task to its next time; it stays out of "To do" until that day.
     * Unticking that done row undoes it: the repeating task goes back to that time and the row goes.
     */
    public function done(Request $r, $id)
    {
        $d = $r->validate(['done' => ['required', 'boolean']]);
        $p = $this->prefs($r);
        $copy = null;
        $t = DB::transaction(function () use ($r, $id, $d, $p, &$copy) {
            $u = $r->user()->id;
            $t = Task::where('user_id', $u)->whereKey((int) $id)->lockForUpdate()->firstOrFail();
            if (! $d['done']) {
                $series = $t->repeat_of ? Task::where('user_id', $u)->whereKey($t->repeat_of)->lockForUpdate()->first() : null;
                if ($series && ! $series->done_at && $t->due_at && $series->due_at > $t->due_at) {
                    $series->forceFill(['due_at' => $t->due_at])->save();
                    $t->forceDelete();
                    return $series;
                }
                $t->forceFill(['done_at' => null])->save();
                return $t;
            }
            if ($t->done_at) return $t;   // a double tap changes nothing
            $next = $t->recur ? Reminders::next($t, CarbonImmutable::parse($t->due_at)->max(CarbonImmutable::now()), $p->tz) : null;
            if ($next) {
                $copy = new Task(['kind' => $t->kind, 'title' => $t->title, 'notes' => $t->notes, 'category' => $t->category, 'tags' => $t->tags,
                    'priority' => $t->priority, 'due_at' => $t->due_at, 'all_day' => $t->all_day, 'amount' => $t->amount, 'list_id' => $t->list_id]);
                $copy->forceFill(['user_id' => $u, 'repeat_of' => $t->id, 'done_at' => now()])->save();
                $t->forceFill(['due_at' => $next])->save();
                $old = Task::where('repeat_of', $t->id)->orderByDesc('due_at')->orderByDesc('id')->skip(50)->take(500)->pluck('id');
                if ($old->isNotEmpty()) Task::whereIn('id', $old)->forceDelete();
                Task::where('parent_id', $t->id)->update(['done_at' => null]);   // the steps start over for the next time
            } else {
                $t->forceFill(['done_at' => now()])->save();
            }
            return $t;
        });
        $this->reminders->plan($t);
        return ['task' => $this->taskView($t->load('steps'), $p->tz), 'moved' => $copy !== null,
            'copy' => $copy ? $this->taskView($copy, $p->tz) : null];
    }

    public function snooze(Request $r, $id)
    {
        $d = $r->validate(['minutes' => ['required', 'integer', Rule::in(Reminders::SNOOZE)]]);
        $t = $this->own($r, Task::class, $id);
        if ($t->done_at) throw new DomainException('This task is already done.', 'task_done', 409);
        $rem = $this->reminders->snooze($t->user_id, $d['minutes'], task: $t->id);
        return ['at' => $this->local($rem->fire_at, $this->prefs($r)->tz)];
    }

    /** Add several steps at once (the assistant's "break it down", after the user confirmed them). */
    public function steps(Request $r, $id)
    {
        $t = $this->own($r, Task::class, $id);
        $d = $r->validate(['titles' => ['required', 'array', 'min:1', 'max:15'], 'titles.*' => ['required', 'string', 'min:1', 'max:160']]);
        $this->cap($r, Task::class, 'tasks');
        DB::transaction(function () use ($t, $d) {
            foreach ($d['titles'] as $title) {
                $s = new Task(['title' => trim($title), 'kind' => 'task', 'category' => $t->category, 'priority' => $t->priority, 'parent_id' => $t->id]);
                $s->user_id = $t->user_id;
                $s->save();
            }
        });
        return ['task' => $this->taskView($t->load('steps'), $this->prefs($r)->tz)];
    }

    /** Everything with a date between two days, repeats expanded; lists to buy included. At most ~6 weeks. */
    public function calendar(Request $r)
    {
        $d = $r->validate(['from' => ['required', 'date_format:Y-m-d'], 'to' => ['required', 'date_format:Y-m-d', 'after_or_equal:from']]);
        $p = $this->prefs($r);
        $from = CarbonImmutable::parse($d['from'], $p->tz)->startOfDay();
        $to = CarbonImmutable::parse($d['to'], $p->tz)->endOfDay();
        if ($from->diffInDays($to) > 45) throw new DomainException('Pick a shorter range.', 'range_too_long', 422);
        [$fu, $tu] = [$from->setTimezone(config('app.timezone')), $to->setTimezone(config('app.timezone'))];
        $u = $r->user()->id;
        $tasks = Task::where('user_id', $u)->whereNull('parent_id')->whereNotNull('due_at')
            ->where(fn ($q) => $q->whereBetween('due_at', [$fu, $tu])
                ->orWhere(fn ($q) => $q->whereNotNull('recur')->where('due_at', '<', $fu)->whereNull('done_at')->where(fn ($q) => $q->whereNull('recur_until')->orWhere('recur_until', '>=', $from->toDateString()))))
            ->limit(500)->get();
        $items = [];
        foreach ($tasks as $t) {
            foreach (Reminders::occurrences($t, $fu, $tu, $p->tz) as $i => $at) {
                $v = $this->taskView($t, $p->tz);
                $local = $at->setTimezone($p->tz);
                $items[] = ['key' => "t{$t->id}-{$i}", 'type' => $t->kind, 'id' => $t->id, 'title' => $t->title, 'all_day' => $t->all_day,
                    'at' => $local->toIso8601String(), 'date' => $local->format('Y-m-d'), 'time' => $t->all_day ? null : $local->format('H:i'),
                    'done' => $i === 0 && $v['done'], 'priority' => $t->priority, 'amount' => $v['amount'], 'repeat' => $i > 0];
            }
        }
        // Done means everything on it is bought; a list handed to a Pabakal rider is "ordered", not done yet.
        TaskList::where('user_id', $u)->whereNull('archived_at')->whereBetween('buy_at', [$fu, $tu])
            ->withCount(['items', 'items as bought_count' => fn ($q) => $q->where('done', true)])->get()->each(function (TaskList $l) use (&$items, $p) {
            $local = CarbonImmutable::instance($l->buy_at)->setTimezone($p->tz);
            $items[] = ['key' => "l{$l->id}", 'type' => 'list', 'id' => $l->id, 'title' => 'Buy: '.$l->name.($l->used_at ? ' (ordered)' : ''), 'all_day' => false, 'at' => $local->toIso8601String(),
                'date' => $local->format('Y-m-d'), 'time' => $local->format('H:i'), 'done' => $l->items_count > 0 && $l->bought_count === $l->items_count, 'priority' => 1, 'amount' => null, 'repeat' => false];
        });
        usort($items, fn ($a, $b) => [$a['date'], $a['all_day'] ? 0 : 1, $a['time']] <=> [$b['date'], $b['all_day'] ? 0 : 1, $b['time']]);
        return ['items' => $items];
    }

    public function prefsShow(Request $r)
    {
        $p = $this->prefs($r);
        return ['prefs' => $this->prefsView($p)];
    }

    public function prefsUpdate(Request $r)
    {
        $p = $this->prefs($r);
        $hm = ['nullable', 'regex:/^([01]\d|2[0-3]):[0-5]\d$/'];
        $d = $r->validate([
            'tz' => ['sometimes', 'timezone:all'], 'push' => ['sometimes', 'boolean'], 'push_details' => ['sometimes', 'boolean'],
            'summary' => ['sometimes', 'boolean'], 'summary_at' => ['sometimes', 'required', 'regex:/^([01]\d|2[0-3]):[0-5]\d$/'],
            'quiet_from' => ['sometimes', ...$hm], 'quiet_to' => ['sometimes', ...$hm], 'nag_hours' => ['sometimes', 'integer', Rule::in([0, 1, 2, 3, 6, 12, 24])],
            'muted' => ['sometimes', 'array', 'max:30'], 'muted.*' => ['string', 'max:40'],
            'categories' => ['sometimes', 'array', 'max:20'], 'categories.*' => ['string', 'min:1', 'max:40'], 'ai' => ['sometimes', 'boolean'],
        ]);
        if (array_key_exists('categories', $d)) $d['categories'] = array_values(array_unique(array_map('trim', $d['categories'])));
        $p->fill($d);
        if (isset($d['summary_at']) || isset($d['tz']) || isset($d['summary'])) $p->next_summary_at = $p->nextSummary();
        $p->save();
        // A muted category or a new time zone changes when reminders fire: plan open tasks again.
        if (isset($d['muted']) || isset($d['tz'])) {
            Task::where('user_id', $p->user_id)->whereNull('done_at')->whereNotNull('due_at')->where('due_at', '>', now()->subDay())->limit(500)->get()->each(fn ($t) => $this->reminders->plan($t));
        }
        return ['prefs' => $this->prefsView($p)];
    }

    private function prefsView(Prefs $p): array
    {
        return ['tz' => $p->tz, 'push' => $p->push, 'push_details' => $p->push_details, 'summary' => $p->summary, 'summary_at' => $p->summary_at,
            'quiet_from' => $p->quiet_from, 'quiet_to' => $p->quiet_to, 'nag_hours' => $p->nag_hours, 'muted' => $p->muted ?? [],
            'categories' => $p->categories ?? [], 'all_categories' => $p->categoryList(), 'ai' => $p->ai,
            'ai_available' => (bool) config('trike.ilista.ai_enabled')];
    }

    private function validated(Request $r, Prefs $p, ?Task $t = null): array
    {
        $req = $t ? 'sometimes' : 'required';
        $d = $r->validate([
            'kind' => [$req, Rule::in(Task::KINDS)], 'title' => [$req, 'string', 'min:1', 'max:160'], 'notes' => ['sometimes', 'nullable', 'string', 'max:5000'],
            'category' => ['sometimes', 'string', 'min:1', 'max:40'], 'tags' => ['sometimes', 'nullable', 'array', 'max:8'], 'tags.*' => ['string', 'max:24'],
            'priority' => ['sometimes', 'integer', 'between:0,3'],
            'due_date' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'after:2000-01-01', 'before:2100-01-01'],
            'due_time' => ['sometimes', 'nullable', 'regex:/^([01]\d|2[0-3]):[0-5]\d$/'],
            'remind' => ['sometimes', 'nullable', 'array', 'max:5'], 'remind.*' => ['integer', Rule::in(Reminders::OFFSETS)],
            'recur' => ['sometimes', 'nullable', Rule::in(Task::RECUR)], 'recur_until' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'nag' => ['sometimes', 'boolean'], 'amount' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:9999999'],
            'list_id' => ['sometimes', 'nullable', 'integer'], 'parent_id' => [$t ? 'prohibited' : 'sometimes', 'nullable', 'integer'],
        ]);
        if (array_key_exists('due_date', $d) || array_key_exists('due_time', $d)) {
            $date = array_key_exists('due_date', $d) ? $d['due_date'] : ($t?->due_at ? CarbonImmutable::instance($t->due_at)->setTimezone($p->tz)->format('Y-m-d') : null);
            [$d['due_at'], $d['all_day']] = $this->localToUtc($date, $d['due_time'] ?? null, $p->tz);
            unset($d['due_date'], $d['due_time']);
        }
        $recur = array_key_exists('recur', $d) ? $d['recur'] : $t?->recur;
        $due = array_key_exists('due_at', $d) ? $d['due_at'] : $t?->due_at;
        if ($recur && ! $due) throw new DomainException('A repeating item needs a date.', 'recur_needs_date', 422);
        if (! empty($d['remind']) && ! $due) throw new DomainException('Set a date to get a reminder.', 'remind_needs_date', 422);
        if (! empty($d['list_id'])) $this->own($r, TaskList::class, $d['list_id']);
        if (isset($d['amount'])) $d['amount'] = number_format((float) $d['amount'], 2, '.', '');
        if (isset($d['title'])) $d['title'] = trim($d['title']);
        // A new category the user typed becomes one of theirs.
        if (isset($d['category']) && ! in_array($d['category'] = trim($d['category']), $p->categoryList(), true)) {
            if (count($p->categories ?? []) >= 20) throw new DomainException('You have 20 of your own categories already.', 'too_many_categories', 422);
            $p->categories = [...($p->categories ?? []), $d['category']];
            $p->save();
        }
        if (! $t && ! isset($d['category'])) $d['category'] = ($d['kind'] ?? 'task') === 'bill' ? 'Bills' : 'Personal';
        if (! $t && ! array_key_exists('remind', $d) && $due && ! ($d['all_day'] ?? false)) $d['remind'] = [0];   // a timed task reminds at its time unless told otherwise
        return $d;
    }
}
