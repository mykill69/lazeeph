<?php

namespace App\Http\Controllers\Api\Ilista;

use App\Exceptions\DomainException;
use App\Models\Ilista\Budget;
use App\Models\Ilista\Goal;
use App\Models\Ilista\GoalMove;
use App\Models\Ilista\Money;
use App\Services\Notifier;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Money the user writes down by hand: income and expenses, a monthly budget (overall or per category) with
 * warnings at the percentages they pick, and savings goals. No bank links, no payments: tracking only.
 * Totals are added up by the database as DECIMAL; PHP only formats them.
 */
class MoneyController extends Base
{
    public const CATEGORIES = ['Food', 'Groceries', 'Transport', 'Bills', 'Load', 'Rent', 'School', 'Health', 'Family', 'Shopping', 'Fun', 'Savings', 'Salary', 'Business', 'Other'];

    public function __construct(private Notifier $notifier) {}

    /** One month (default: this one): entries, totals by day and category, budgets used. */
    public function index(Request $r)
    {
        $d = $r->validate(['month' => ['nullable', 'date_format:Y-m'], 'category' => ['nullable', 'string', 'max:40'], 'type' => ['nullable', Rule::in(['expense', 'income'])]]);
        $p = $this->prefs($r);
        $m = isset($d['month']) ? CarbonImmutable::createFromFormat('Y-m-d', $d['month'].'-01', $p->tz) : $p->now();
        [$from, $to] = [$m->startOfMonth()->toDateString(), $m->endOfMonth()->toDateString()];
        $u = $r->user()->id;
        $base = Money::where('user_id', $u)->whereBetween('on', [$from, $to]);
        $rows = (clone $base)->when($d['category'] ?? null, fn ($q, $c) => $q->where('category', $c))->when($d['type'] ?? null, fn ($q, $t) => $q->where('type', $t))
            ->orderByDesc('on')->orderByDesc('id')->limit(500)->get();
        $byCat = (clone $base)->where('type', 'expense')->groupBy('category')->selectRaw('category, SUM(amount) total')->orderByDesc('total')->get();
        $expense = (float) (clone $base)->where('type', 'expense')->sum('amount');
        $income = (float) (clone $base)->where('type', 'income')->sum('amount');
        $today = $p->now();
        $weekFrom = $today->startOfWeek(CarbonImmutable::MONDAY)->toDateString();
        return [
            'month' => $m->format('Y-m'),
            'entries' => $rows->map(fn ($x) => $this->view($x)),
            'totals' => [
                'expense' => round($expense, 2), 'income' => round($income, 2), 'net' => round($income - $expense, 2),
                'today' => round((float) Money::where('user_id', $u)->where('type', 'expense')->where('on', $today->toDateString())->sum('amount'), 2),
                'week' => round((float) Money::where('user_id', $u)->where('type', 'expense')->whereBetween('on', [$weekFrom, $today->toDateString()])->sum('amount'), 2),
            ],
            'by_category' => $byCat->map(fn ($c) => ['category' => $c->category, 'total' => round((float) $c->total, 2)]),
            'budgets' => $this->budgets($u, $m),
            'categories' => self::CATEGORIES,
            'methods' => Money::METHODS,
        ];
    }

    public function store(Request $r)
    {
        $d = $this->validated($r);
        $u = $r->user()->id;
        $month = substr($d['on'], 0, 7);
        if (Money::where('user_id', $u)->where('on', 'like', $month.'-%')->count() >= config('trike.ilista.limits.money_per_month')) {
            throw new DomainException('Too many entries this month.', 'ilista_limit', 422);
        }
        $x = new Money($d);
        $x->user_id = $u;
        $x->save();
        if ($x->type === 'expense') $this->checkBudgets($u, CarbonImmutable::parse($x->on));
        return response(['entry' => $this->view($x)], 201);
    }

    public function update(Request $r, $id)
    {
        $x = $this->own($r, Money::class, $id);
        $x->fill($this->validated($r, $x))->save();
        if ($x->type === 'expense') $this->checkBudgets($x->user_id, CarbonImmutable::parse($x->on));
        return ['entry' => $this->view($x)];
    }

    public function destroy(Request $r, $id)
    {
        $this->own($r, Money::class, $id)->delete();
        return response()->noContent();
    }

    /** Set (or change) a monthly budget: category '' = all spending. */
    public function saveBudget(Request $r)
    {
        $d = $r->validate([
            'category' => ['nullable', 'string', 'max:40'], 'amount' => ['required', 'numeric', 'min:1', 'max:9999999'],
            'alerts' => ['nullable', 'array', 'max:4'], 'alerts.*' => ['integer', Rule::in([50, 80, 90, 100])],
        ]);
        $u = $r->user()->id;
        if (Budget::where('user_id', $u)->count() >= 20 && ! Budget::where('user_id', $u)->where('category', $d['category'] ?? '')->exists()) {
            throw new DomainException('You have 20 budgets already.', 'ilista_limit', 422);
        }
        $b = Budget::firstOrNew(['user_id' => $u, 'category' => trim($d['category'] ?? '')]);
        $b->user_id = $u;
        $b->fill(['amount' => number_format((float) $d['amount'], 2, '.', ''), 'alerts' => array_values(array_unique($d['alerts'] ?? [80, 100]))]);
        $b->alerted = null;   // a new amount: the warnings can come again
        $b->save();
        $this->checkBudgets($u, $this->prefs($r)->now());
        return ['budgets' => $this->budgets($u, $this->prefs($r)->now())];
    }

    public function deleteBudget(Request $r, $id)
    {
        $this->own($r, Budget::class, $id)->delete();
        return response()->noContent();
    }

    public function goals(Request $r)
    {
        $goals = Goal::where('user_id', $r->user()->id)->orderByRaw('archived_at IS NOT NULL')->orderBy('target_date')->with(['moves' => fn ($q) => $q->limit(200)])->limit(60)->get();
        return ['goals' => $goals->map(fn ($g) => $this->goalView($g))];
    }

    public function storeGoal(Request $r)
    {
        $this->cap($r, Goal::class, 'goals');
        $g = new Goal($this->goalData($r));
        $g->user_id = $r->user()->id;
        $g->save();
        return response(['goal' => $this->goalView($g->load('moves'))], 201);
    }

    public function updateGoal(Request $r, $id)
    {
        $g = $this->own($r, Goal::class, $id);
        $d = $this->goalData($r, $g);
        if (array_key_exists('archived', $d)) { $g->archived_at = $d['archived'] ? now() : null; unset($d['archived']); }
        $g->fill($d)->save();
        return ['goal' => $this->goalView($g->load('moves'))];
    }

    public function deleteGoal(Request $r, $id)
    {
        $this->own($r, Goal::class, $id)->delete();
        return response()->noContent();
    }

    /** Put money in (or take some out, negative). The goal's total is kept in step in the same transaction. */
    public function move(Request $r, $id)
    {
        $d = $r->validate(['amount' => ['required', 'numeric', 'not_in:0', 'between:-9999999,9999999'], 'on' => ['nullable', 'date_format:Y-m-d'], 'note' => ['nullable', 'string', 'max:120']]);
        $g = DB::transaction(function () use ($r, $id, $d) {
            $g = Goal::where('user_id', $r->user()->id)->whereKey((int) $id)->lockForUpdate()->firstOrFail();
            $amount = number_format((float) $d['amount'], 2, '.', '');
            if (bccomp(bcadd((string) $g->saved, $amount, 2), '0', 2) < 0) throw new DomainException('You cannot take out more than you saved.', 'goal_negative', 422);
            $g->moves()->create(['amount' => $amount, 'on' => $d['on'] ?? $this->prefs($r)->now()->toDateString(), 'note' => $d['note'] ?? null]);
            $g->forceFill(['saved' => GoalMove::where('goal_id', $g->id)->sum('amount')])->save();
            return $g;
        });
        return ['goal' => $this->goalView($g->load('moves'))];
    }

    private function goalData(Request $r, ?Goal $g = null): array
    {
        $d = $r->validate([
            'title' => [$g ? 'sometimes' : 'required', 'string', 'min:1', 'max:80'], 'target' => [$g ? 'sometimes' : 'required', 'numeric', 'min:1', 'max:99999999'],
            'target_date' => ['sometimes', 'nullable', 'date_format:Y-m-d'], 'archived' => [$g ? 'sometimes' : 'prohibited', 'boolean'],
        ]);
        if (isset($d['target'])) $d['target'] = number_format((float) $d['target'], 2, '.', '');
        return $d;
    }

    private function goalView(Goal $g): array
    {
        $saved = (float) $g->saved;
        $target = (float) $g->target;
        return ['id' => $g->id, 'title' => $g->title, 'target' => $target, 'saved' => $saved, 'left' => max(0, round($target - $saved, 2)),
            'pct' => $target > 0 ? min(100, (int) floor($saved / $target * 100)) : 0, 'target_date' => $g->target_date?->format('Y-m-d'), 'archived' => $g->archived_at !== null,
            'moves' => $g->relationLoaded('moves') ? $g->moves->take(20)->map(fn ($m) => ['id' => $m->id, 'amount' => (float) $m->amount, 'on' => $m->on->format('Y-m-d'), 'note' => $m->note])->values() : []];
    }

    private function budgets(int $u, CarbonImmutable $m): array
    {
        [$from, $to] = [$m->startOfMonth()->toDateString(), $m->endOfMonth()->toDateString()];
        $spent = Money::where('user_id', $u)->where('type', 'expense')->whereBetween('on', [$from, $to])->groupBy('category')->selectRaw('category, SUM(amount) t')->pluck('t', 'category');
        $all = (float) $spent->sum();
        return Budget::where('user_id', $u)->orderBy('category')->get()->map(function (Budget $b) use ($spent, $all) {
            $used = $b->category === '' ? $all : (float) ($spent[$b->category] ?? 0);
            $amount = (float) $b->amount;
            return ['id' => $b->id, 'category' => $b->category ?: null, 'amount' => $amount, 'spent' => round($used, 2), 'left' => round($amount - $used, 2),
                'pct' => $amount > 0 ? (int) floor($used / $amount * 100) : 0, 'alerts' => $b->alerts ?? []];
        })->all();
    }

    /** After an expense: warn once per month at each percentage the user chose. Locked, so two saves cannot both warn. */
    private function checkBudgets(int $u, CarbonImmutable $day): void
    {
        $month = $day->format('Y-m');
        $warn = DB::transaction(function () use ($u, $day, $month) {
            $out = [];
            foreach ($this->budgets($u, $day) as $b) {
                $row = Budget::whereKey($b['id'])->lockForUpdate()->first();
                $sent = $row->alerted[$month] ?? [];
                $hit = array_values(array_filter($row->alerts ?? [], fn ($pct) => $b['pct'] >= $pct && ! in_array($pct, $sent, true)));
                if (! $hit) continue;
                $row->alerted = [$month => [...$sent, ...$hit]];   // only this month is kept
                $row->save();
                $out[] = [$b, max($hit)];
            }
            return $out;
        });
        foreach ($warn as [$b, $pct]) {
            $name = $b['category'] ? "{$b['category']} budget" : 'monthly budget';
            $this->notifier->notify($u, 'ilista.budget', $pct >= 100 ? "You have used all of your {$name}" : "You have used {$pct}% of your {$name}",
                '₱'.number_format($b['spent'], 2).' of ₱'.number_format($b['amount'], 2).' spent this month.',
                ['ilista_page' => 'money', '_push' => ['title' => 'iLista budget', 'body' => 'A budget needs your attention.']]);
        }
    }

    private function validated(Request $r, ?Money $x = null): array
    {
        $req = $x ? 'sometimes' : 'required';
        $d = $r->validate([
            'type' => [$req, Rule::in(['expense', 'income'])], 'amount' => [$req, 'numeric', 'min:0.01', 'max:9999999'],
            'on' => [$req, 'date_format:Y-m-d', 'after:2000-01-01', 'before:2100-01-01'], 'category' => [$req, 'string', 'min:1', 'max:40'],
            'method' => ['sometimes', Rule::in(Money::METHODS)], 'note' => ['sometimes', 'nullable', 'string', 'max:160'],
        ]);
        if (isset($d['amount'])) $d['amount'] = number_format((float) $d['amount'], 2, '.', '');
        if (isset($d['category'])) $d['category'] = trim($d['category']);
        return $d;
    }

    private function view(Money $x): array
    {
        return ['id' => $x->id, 'type' => $x->type, 'amount' => (float) $x->amount, 'on' => CarbonImmutable::parse($x->on)->format('Y-m-d'), 'category' => $x->category, 'method' => $x->method, 'note' => $x->note];
    }
}
