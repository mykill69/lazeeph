<?php

namespace App\Http\Controllers\Api\Ilista;

use App\Exceptions\DomainException;
use App\Models\FoodOrder;
use App\Models\Ilista\ListItem;
use App\Models\Ilista\TaskList;
use App\Models\PasugoOrder;
use App\Services\Ilista\Reminders;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Shopping lists and checklists. A shopping list can name a store and a time to buy ("buy for later"): at that
 * time the user is reminded, and Pabakal offers the list. Pabakal never orders on its own: the user reviews the
 * list there and taps "Send to riders" themselves. The list is then marked as used, with the order's number.
 */
class ListController extends Base
{
    public function __construct(private Reminders $reminders) {}

    public function index(Request $r)
    {
        $d = $r->validate(['q' => ['nullable', 'string', 'max:80'], 'archived' => ['nullable', 'boolean'], 'kind' => ['nullable', Rule::in(['shopping', 'checklist'])]]);
        $tz = $this->prefs($r)->tz;
        $q = TaskList::where('user_id', $r->user()->id)
            ->when(! empty($d['archived']), fn ($q) => $q->whereNotNull('archived_at'), fn ($q) => $q->whereNull('archived_at'))
            ->when($d['kind'] ?? null, fn ($q, $k) => $q->where('kind', $k))
            ->when($d['q'] ?? null, fn ($q, $s) => $q->where(fn ($w) => $w->where('name', 'like', '%'.addcslashes($s, '%_\\').'%')
                ->orWhereHas('items', fn ($i) => $i->where('name', 'like', '%'.addcslashes($s, '%_\\').'%'))))
            ->with('items')->latest('updated_at')->limit(100)->get();
        return ['lists' => $q->map(fn ($l) => $this->listView($l, $tz))];
    }

    public function show(Request $r, $id)
    {
        $l = $this->own($r, TaskList::class, $id)->load('items');
        return ['list' => $this->listView($l, $this->prefs($r)->tz, true)];
    }

    public function store(Request $r)
    {
        $this->cap($r, TaskList::class, 'lists');
        $d = $this->validated($r);
        $items = $this->itemRows($r);
        $l = new TaskList($d);
        $l->user_id = $r->user()->id;
        DB::transaction(function () use ($l, $items) {
            $l->save();
            foreach ($items as $i => $row) $l->items()->create($row + ['position' => $i]);
        });
        $this->reminders->planList($l);
        return response(['list' => $this->listView($l->load('items'), $this->prefs($r)->tz, true)], 201);
    }

    public function update(Request $r, $id)
    {
        $l = $this->own($r, TaskList::class, $id);
        $d = $this->validated($r, $l);
        if (array_key_exists('archived', $d)) { $d['archived_at'] = $d['archived'] ? now() : null; unset($d['archived']); }
        // A new time to buy makes the list usable in Pabakal again.
        if (array_key_exists('buy_at', $d) && $d['buy_at'] && (! $l->buy_at || ! CarbonImmutable::instance($l->buy_at)->equalTo($d['buy_at']))) { $d['used_at'] = null; $d['used_order_id'] = null; }
        $l->forceFill($d)->save();
        $this->reminders->planList($l);
        return ['list' => $this->listView($l->load('items'), $this->prefs($r)->tz, true)];
    }

    public function destroy(Request $r, $id)
    {
        $l = $this->own($r, TaskList::class, $id);
        $l->delete();
        $this->reminders->cancel(list: $l->id);
        return response()->noContent();
    }

    public function duplicate(Request $r, $id)
    {
        $this->cap($r, TaskList::class, 'lists');
        $src = $this->own($r, TaskList::class, $id)->load('items');
        $copy = DB::transaction(function () use ($src) {
            $c = $src->replicate(['buy_at', 'used_at', 'used_order_id', 'archived_at']);
            $c->user_id = $src->user_id;
            $c->name = mb_substr($src->name.' (copy)', 0, 80);
            $c->save();
            foreach ($src->items as $i) $c->items()->create(['name' => $i->name, 'qty' => $i->qty, 'unit' => $i->unit, 'price' => $i->price, 'note' => $i->note, 'done' => false, 'position' => $i->position]);
            return $c;
        });
        return response(['list' => $this->listView($copy->load('items'), $this->prefs($r)->tz, true)], 201);
    }

    public function clearDone(Request $r, $id)
    {
        $l = $this->own($r, TaskList::class, $id);
        $n = ListItem::where('list_id', $l->id)->where('done', true)->delete();
        $l->touch();
        return ['removed' => $n, 'list' => $this->listView($l->load('items'), $this->prefs($r)->tz, true)];
    }

    /** Add one item or several (`items`: the assistant's suggestions after the user kept them). */
    public function addItems(Request $r, $id)
    {
        $l = $this->own($r, TaskList::class, $id);
        $rows = $this->itemRows($r, true);
        if (ListItem::where('list_id', $l->id)->count() + count($rows) > config('trike.ilista.limits.items')) {
            throw new DomainException('This list is full. Start a new one.', 'ilista_limit', 422);
        }
        $pos = (int) ListItem::where('list_id', $l->id)->max('position') + 1;
        DB::transaction(function () use ($l, $rows, $pos) {
            foreach ($rows as $i => $row) $l->items()->create($row + ['position' => $pos + $i]);
        });
        return response(['list' => $this->listView($l->load('items'), $this->prefs($r)->tz, true)], 201);
    }

    public function updateItem(Request $r, $id, $item)
    {
        $l = $this->own($r, TaskList::class, $id);
        $i = ListItem::where('list_id', $l->id)->whereKey((int) $item)->firstOrFail();
        $i->fill($r->validate([
            'name' => ['sometimes', 'string', 'min:1', 'max:120'], 'qty' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:99999'],
            'unit' => ['sometimes', 'nullable', 'string', 'max:16'], 'price' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:9999999'],
            'note' => ['sometimes', 'nullable', 'string', 'max:160'], 'done' => ['sometimes', 'boolean'],
        ]))->save();
        return ['list' => $this->listView($l->load('items'), $this->prefs($r)->tz, true)];
    }

    public function deleteItem(Request $r, $id, $item)
    {
        $l = $this->own($r, TaskList::class, $id);
        ListItem::where('list_id', $l->id)->whereKey((int) $item)->firstOrFail()->delete();
        return ['list' => $this->listView($l->load('items'), $this->prefs($r)->tz, true)];
    }

    public function reorder(Request $r, $id)
    {
        $l = $this->own($r, TaskList::class, $id);
        $d = $r->validate(['ids' => ['required', 'array', 'max:300'], 'ids.*' => ['integer']]);
        DB::transaction(function () use ($l, $d) {
            foreach (array_values($d['ids']) as $pos => $itemId) ListItem::where('list_id', $l->id)->whereKey($itemId)->update(['position' => $pos]);
        });
        $l->touch();
        return ['list' => $this->listView($l->load('items'), $this->prefs($r)->tz, true)];
    }

    public function snooze(Request $r, $id)
    {
        $d = $r->validate(['minutes' => ['required', 'integer', Rule::in(Reminders::SNOOZE)]]);
        $l = $this->own($r, TaskList::class, $id);
        $rem = $this->reminders->snooze($l->user_id, $d['minutes'], list: $l->id);
        return ['at' => $this->local($rem->fire_at, $this->prefs($r)->tz)];
    }

    /** Shopping lists Pabakal can offer: those still to buy. `due` = its time to buy has come (offered first). */
    public function forPabakal(Request $r)
    {
        $tz = $this->prefs($r)->tz;
        $lists = TaskList::where('user_id', $r->user()->id)->where('kind', 'shopping')->whereNull('archived_at')->whereNull('used_at')
            ->whereHas('items', fn ($q) => $q->where('done', false))
            ->with(['items' => fn ($q) => $q->where('done', false)])->orderByRaw('buy_at IS NULL')->orderBy('buy_at')->latest('updated_at')->limit(20)->get();
        return ['lists' => $lists->map(fn ($l) => $this->listView($l, $tz, true) + ['due' => $l->buy_at !== null && ! $l->buy_at->isFuture()])];
    }

    /** After the user placed a Pabakal order from this list. The order must be theirs. */
    public function used(Request $r, $id)
    {
        $l = $this->own($r, TaskList::class, $id);
        $d = $r->validate(['order_id' => ['required', 'integer']]);
        $class = FoodOrder::classFor(null, $d['order_id']);
        $ok = $class === PasugoOrder::class && PasugoOrder::whereKey($d['order_id'])->where('customer_id', $r->user()->id)->where('type', 'pabakal')->exists();
        if (! $ok) throw new DomainException('That order was not found.', 'order_not_found', 404);
        $l->forceFill(['used_at' => now(), 'used_order_id' => $d['order_id']])->save();
        $this->reminders->cancel(list: $l->id);
        return ['list' => $this->listView($l->load('items'), $this->prefs($r)->tz, true)];
    }

    private function validated(Request $r, ?TaskList $l = null): array
    {
        $d = $r->validate([
            'name' => [$l ? 'sometimes' : 'required', 'string', 'min:1', 'max:80'], 'kind' => ['sometimes', Rule::in(['shopping', 'checklist'])],
            'note' => ['sometimes', 'nullable', 'string', 'max:200'], 'color' => ['sometimes', 'nullable', Rule::in(['sky', 'amber', 'rose', 'violet', 'teal', 'slate'])],
            'store' => ['sometimes', 'nullable', 'array'], 'store.name' => ['required_with:store', 'string', 'min:2', 'max:120'],
            'store.address' => ['nullable', 'string', 'max:200'], 'store.lat' => ['required_with:store', 'numeric', 'between:-90,90'], 'store.lng' => ['required_with:store', 'numeric', 'between:-180,180'],
            'buy_date' => ['sometimes', 'nullable', 'date_format:Y-m-d'], 'buy_time' => ['sometimes', 'nullable', 'regex:/^([01]\d|2[0-3]):[0-5]\d$/'],
            'archived' => [$l ? 'sometimes' : 'prohibited', 'boolean'],
        ]);
        if (isset($d['store'])) $d['store'] = ['name' => trim($d['store']['name']), 'address' => $d['store']['address'] ?? null, 'lat' => round((float) $d['store']['lat'], 6), 'lng' => round((float) $d['store']['lng'], 6)];
        if (array_key_exists('buy_date', $d)) {
            [$at] = $this->localToUtc($d['buy_date'], $d['buy_time'] ?? '09:00', $this->prefs($r)->tz);
            $d['buy_at'] = $at;
        }
        unset($d['buy_date'], $d['buy_time']);
        if (isset($d['name'])) $d['name'] = trim($d['name']);
        return $d;
    }

    private function itemRows(Request $r, bool $required = false): array
    {
        $d = $r->validate([
            'items' => [$required ? 'required_without:name' : 'sometimes', 'array', 'max:60'],
            'items.*.name' => ['required', 'string', 'min:1', 'max:120'], 'items.*.qty' => ['nullable', 'numeric', 'min:0', 'max:99999'],
            'items.*.unit' => ['nullable', 'string', 'max:16'], 'items.*.price' => ['nullable', 'numeric', 'min:0', 'max:9999999'], 'items.*.note' => ['nullable', 'string', 'max:160'],
        ] + ($required ? ['name' => ['required_without:items', 'string', 'min:1', 'max:120'], 'qty' => ['nullable', 'numeric', 'min:0', 'max:99999'],
            'unit' => ['nullable', 'string', 'max:16'], 'price' => ['nullable', 'numeric', 'min:0', 'max:9999999'], 'note' => ['nullable', 'string', 'max:160']] : []));
        $rows = $d['items'] ?? (isset($d['name']) ? [$d] : []);
        return array_map(fn ($x) => ['name' => trim($x['name']), 'qty' => $x['qty'] ?? null, 'unit' => isset($x['unit']) ? trim($x['unit']) ?: null : null,
            'price' => isset($x['price']) ? number_format((float) $x['price'], 2, '.', '') : null, 'note' => $x['note'] ?? null, 'done' => false], $rows);
    }
}
