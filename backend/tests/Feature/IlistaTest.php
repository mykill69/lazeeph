<?php

namespace Tests\Feature;

use App\Models\AppNotification;
use App\Models\Ilista\Prefs;
use App\Models\Ilista\Reminder;
use App\Models\Ilista\Task;
use App\Models\PasugoOrder;
use App\Services\Ilista\Reminders;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

class IlistaTest extends TestCase
{
    private const API = '/api/v1/passenger/ilista';

    protected function tearDown(): void
    {
        CarbonImmutable::setTestNow();
        \Illuminate\Support\Carbon::setTestNow();
        parent::tearDown();
    }

    private function clock(string $manila): void
    {
        $t = CarbonImmutable::parse($manila, 'Asia/Manila')->setTimezone(config('app.timezone'));
        CarbonImmutable::setTestNow($t);
        \Illuminate\Support\Carbon::setTestNow($t);
    }

    private function run_(): int
    {
        return app(Reminders::class)->run();
    }

    public function test_tasks_crud_and_nobody_else_can_touch_them(): void
    {
        $this->clock('2027-01-05 08:00');
        $me = $this->passenger();
        $other = $this->passenger();
        $id = $this->actingAs($me)->postJson(self::API.'/tasks', ['kind' => 'task', 'title' => 'Submit report', 'due_date' => '2027-01-05', 'due_time' => '17:00', 'priority' => 2])
            ->assertCreated()->assertJsonPath('task.due_time', '17:00')->assertJsonPath('task.remind', [0])->json('task.id');
        // Stored as an instant in the app time zone.
        $this->assertSame('2027-01-05 17:00:00', Task::find($id)->getRawOriginal('due_at'));

        // Someone else: not found, for read, change, delete and tick.
        $this->actingAs($other)->getJson(self::API."/tasks/{$id}")->assertNotFound();
        $this->actingAs($other)->putJson(self::API."/tasks/{$id}", ['title' => 'hacked'])->assertNotFound();
        $this->actingAs($other)->postJson(self::API."/tasks/{$id}/done", ['done' => true])->assertNotFound();
        $this->actingAs($other)->deleteJson(self::API."/tasks/{$id}")->assertNotFound();
        $this->actingAs($other)->getJson(self::API.'/tasks')->assertJsonCount(0, 'tasks');

        $this->actingAs($me)->putJson(self::API."/tasks/{$id}", ['title' => 'Submit weekly report'])->assertOk()->assertJsonPath('task.title', 'Submit weekly report');
        $this->actingAs($me)->getJson(self::API.'/tasks?q=weekly')->assertJsonCount(1, 'tasks');
        $this->actingAs($me)->getJson(self::API.'/home')->assertOk()->assertJsonPath('counts.today', 1)->assertJsonPath('counts.pending', 1);
        $this->actingAs($me)->deleteJson(self::API."/tasks/{$id}")->assertNoContent();
        $this->assertSame(0, Reminder::where('task_id', $id)->where('status', 'pending')->count());

        // Validation: server-side.
        $this->actingAs($me)->postJson(self::API.'/tasks', ['kind' => 'task', 'title' => 'x', 'recur' => 'weekly'])->assertStatus(422);
        $this->actingAs($me)->postJson(self::API.'/tasks', ['kind' => 'task', 'title' => 'x', 'due_date' => '2027-02-30'])->assertStatus(422);
        $this->actingAs($me)->postJson(self::API.'/tasks', ['kind' => 'nope', 'title' => 'x'])->assertStatus(422);
        $this->actingAs($me)->postJson(self::API.'/tasks', ['kind' => 'task', 'title' => 'x', 'due_date' => '2027-01-06', 'remind' => [7]])->assertStatus(422);
    }

    public function test_overdue_means_the_same_on_home_and_in_the_task_list(): void
    {
        $this->clock('2027-01-05 08:00');
        $me = $this->passenger();
        $this->actingAs($me)->postJson(self::API.'/tasks', ['kind' => 'task', 'title' => 'Timed', 'due_date' => '2027-01-05', 'due_time' => '17:00'])->assertCreated();
        $this->actingAs($me)->postJson(self::API.'/tasks', ['kind' => 'task', 'title' => 'All day', 'due_date' => '2027-01-05'])->assertCreated();

        // After 17:00 the timed task is late; the all-day one is still due today.
        $this->clock('2027-01-05 18:00');
        $this->actingAs($me)->getJson(self::API.'/home')->assertJsonPath('counts.overdue', 1)->assertJsonPath('counts.pending', 1)
            ->assertJsonPath('overdue.0.title', 'Timed');
        $this->actingAs($me)->getJson(self::API.'/tasks?status=overdue')->assertJsonCount(1, 'tasks')->assertJsonPath('tasks.0.title', 'Timed');

        // Next day both are late.
        $this->clock('2027-01-06 08:00');
        $this->actingAs($me)->getJson(self::API.'/home')->assertJsonPath('counts.overdue', 2);
        $this->actingAs($me)->getJson(self::API.'/tasks?status=overdue')->assertJsonCount(2, 'tasks');
    }

    public function test_a_reminder_fires_once_in_app_and_as_a_private_push(): void
    {
        $this->clock('2027-01-05 08:00');
        $me = $this->passenger();
        $id = $this->actingAs($me)->postJson(self::API.'/tasks', ['kind' => 'task', 'title' => 'Take medicine', 'due_date' => '2027-01-05', 'due_time' => '08:10', 'remind' => [5, 0]])->json('task.id');
        $this->assertSame(2, Reminder::where('task_id', $id)->where('status', 'pending')->count());

        config(['trike.push.driver' => 'log']);
        Log::spy();
        $this->clock('2027-01-05 08:05');
        $this->assertSame(1, $this->run_());
        $this->assertSame(0, $this->run_(), 'a second run sends nothing again');
        $n = AppNotification::where('user_id', $me->id)->latest('id')->first();
        $this->assertSame('Coming up: Take medicine', $n->title);   // in the app: the details
        $this->assertSame($id, $n->data['ilista_task_id']);
        $this->assertArrayNotHasKey('_push', $n->data);
        // On the lock screen: only that there is a reminder.
        Log::shouldHaveReceived('info')->withArgs(fn ($m, $c = []) => $m === '[PUSH]' && ($c['title'] ?? '') === 'iLista reminder')->once();

        // Two runs at the same moment (two servers): only one can claim a row.
        $this->clock('2027-01-05 08:10');
        $r = Reminder::where('task_id', $id)->where('kind', 'due')->first();
        Reminder::whereKey($r->id)->update(['status' => 'sending']);      // the other server has it
        $this->assertSame(0, $this->run_());
        // That server died: after 5 minutes it is retried, exactly once.
        $this->clock('2027-01-05 08:16');
        $this->run_();
        $this->assertSame(1, $this->run_() + AppNotification::where('user_id', $me->id)->where('data->reminder', $r->key)->count());
    }

    public function test_editing_completing_and_snoozing_replan_reminders(): void
    {
        $this->clock('2027-01-05 08:00');
        $me = $this->passenger();
        $id = $this->actingAs($me)->postJson(self::API.'/tasks', ['kind' => 'task', 'title' => 'Call the plumber', 'due_date' => '2027-01-05', 'due_time' => '10:00'])->json('task.id');
        $this->actingAs($me)->putJson(self::API."/tasks/{$id}", ['due_time' => '15:00'])->assertOk();
        $pending = Reminder::where('task_id', $id)->where('status', 'pending')->get();
        $this->assertCount(1, $pending);
        $this->assertSame('2027-01-05 15:00:00', $pending[0]->fire_at->format('Y-m-d H:i:s'), 'stored in the app time zone');
        // The detail screen shows the next reminder on the user's clock (this used to crash on the raw min() string).
        $this->actingAs($me)->getJson(self::API."/tasks/{$id}")->assertOk()->assertJsonPath('next_reminder', '2027-01-05T15:00:00+08:00');

        // Done before it fires: nothing is sent.
        $this->actingAs($me)->postJson(self::API."/tasks/{$id}/done", ['done' => true])->assertOk()->assertJsonPath('task.done', true);
        $this->clock('2027-01-05 15:01');
        $this->assertSame(0, $this->run_());

        // Snooze: a new reminder in 10 minutes.
        $this->actingAs($me)->postJson(self::API."/tasks/{$id}/done", ['done' => false])->assertOk();
        $this->actingAs($me)->postJson(self::API."/tasks/{$id}/snooze", ['minutes' => 10])->assertOk();
        $this->actingAs($me)->postJson(self::API."/tasks/{$id}/snooze", ['minutes' => 7])->assertStatus(422);
        $this->clock('2027-01-05 15:11');
        $this->assertSame(1, $this->run_());
        $this->assertSame('Reminder: Call the plumber', AppNotification::where('user_id', $me->id)->latest('id')->value('title'));
    }

    public function test_repeats_follow_the_calendar_and_the_users_clock(): void
    {
        $t = new Task(['recur' => 'monthly', 'due_at' => CarbonImmutable::parse('2027-01-31 09:00', 'Asia/Manila')->setTimezone(config('app.timezone'))]);
        $tz = 'Asia/Manila';
        $feb = Reminders::next($t, CarbonImmutable::parse('2027-02-01', $tz), $tz);
        $this->assertSame('2027-02-28 09:00', $feb->setTimezone($tz)->format('Y-m-d H:i'));
        $t->due_at = $feb;
        // Day 31 is kept from... the current due date (Feb 28) onward, so the next is Mar 28.
        $this->assertSame('2027-03-28', Reminders::next($t, $feb, $tz)->setTimezone($tz)->format('Y-m-d'));

        $w = new Task(['recur' => 'weekdays', 'due_at' => CarbonImmutable::parse('2027-01-08 07:30', $tz)->setTimezone(config('app.timezone'))]); // a Friday
        $this->assertSame('2027-01-11 07:30', Reminders::next($w, CarbonImmutable::parse('2027-01-08 08:00', $tz), $tz)->setTimezone($tz)->format('Y-m-d H:i'));

        // A time zone with daylight saving: 9:00 stays 9:00 on the wall clock across the change.
        $ny = 'America/New_York';
        $d = new Task(['recur' => 'daily', 'due_at' => CarbonImmutable::parse('2027-03-13 09:00', $ny)->setTimezone(config('app.timezone'))]);
        $this->assertSame('09:00', Reminders::next($d, CarbonImmutable::parse('2027-03-13 10:00', $ny), $ny)->setTimezone($ny)->format('H:i'));

        // Ticking off a weekly task moves it to next week instead of closing it.
        $this->clock('2027-01-05 08:00');
        $me = $this->passenger();
        $id = $this->actingAs($me)->postJson(self::API.'/tasks', ['kind' => 'task', 'title' => 'Weekly report', 'due_date' => '2027-01-08', 'due_time' => '17:00', 'recur' => 'weekly'])->json('task.id');
        $this->actingAs($me)->postJson(self::API."/tasks/{$id}/done", ['done' => true])->assertJsonPath('moved', true)->assertJsonPath('task.due_date', '2027-01-15');
        $this->assertCount(1, Reminder::where('task_id', $id)->where('status', 'pending')->where('fire_at', CarbonImmutable::parse('2027-01-15 17:00', 'Asia/Manila')->setTimezone(config('app.timezone')))->get());
        // The Friday that was done is saved under Done, and the weekly task leaves "To do" until its next Friday.
        $done = $this->actingAs($me)->getJson(self::API.'/tasks?status=done')->assertJsonCount(1, 'tasks')->json('tasks.0');
        $this->assertSame(['Weekly report', '2027-01-08', true, null], [$done['title'], $done['due_date'], $done['done'], $done['recur']]);
        $this->actingAs($me)->getJson(self::API.'/tasks')->assertJsonCount(0, 'tasks')->assertJsonPath('counts.open', 0, 'the count matches the empty list')->assertJsonPath('counts.waiting', 1);
        $this->actingAs($me)->getJson(self::API.'/tasks?status=all')->assertJsonCount(2, 'tasks');
        // The calendar shows the done Friday and every next Friday in range.
        $cal = $this->actingAs($me)->getJson(self::API.'/calendar?from=2027-01-01&to=2027-01-31')->json('items');
        $this->assertSame(['2027-01-08', '2027-01-15', '2027-01-22', '2027-01-29'], array_column($cal, 'date'));
        // Unticking the done Friday undoes it: the weekly task is back on that Friday, in "To do".
        $this->actingAs($me)->postJson(self::API."/tasks/{$done['id']}/done", ['done' => false])->assertJsonPath('task.id', $id)->assertJsonPath('task.due_date', '2027-01-08');
        $this->actingAs($me)->getJson(self::API.'/tasks?status=done')->assertJsonCount(0, 'tasks');
        $this->actingAs($me)->getJson(self::API.'/tasks')->assertJsonCount(1, 'tasks');
        // On the day of its next time it is back in "To do".
        $this->actingAs($me)->postJson(self::API."/tasks/{$id}/done", ['done' => true])->assertJsonPath('moved', true);
        $this->clock('2027-01-15 08:00');
        $this->actingAs($me)->getJson(self::API.'/tasks')->assertJsonCount(1, 'tasks')
            ->assertJsonPath('counts.open', 1)->assertJsonPath('counts.overdue', 0)->assertJsonPath('counts.done_week', 0);
        // Ticked this week: it counts toward "done this week".
        $this->actingAs($me)->postJson(self::API."/tasks/{$id}/done", ['done' => true]);
        $this->actingAs($me)->getJson(self::API.'/tasks')->assertJsonPath('counts.done_week', 1)
            ->assertJsonPath('counts.open', 0)->assertJsonPath('counts.week_pct', 100);
    }

    public function test_quiet_hours_hold_a_reminder_until_they_end_except_urgent(): void
    {
        $this->clock('2027-01-05 21:00');
        $me = $this->passenger();
        Prefs::for($me->id)->forceFill(['quiet_from' => '22:00', 'quiet_to' => '06:00'])->save();
        $a = $this->actingAs($me)->postJson(self::API.'/tasks', ['kind' => 'task', 'title' => 'Water plants', 'due_date' => '2027-01-05', 'due_time' => '23:00'])->json('task.id');
        $b = $this->actingAs($me)->postJson(self::API.'/tasks', ['kind' => 'task', 'title' => 'Pick up Lola', 'due_date' => '2027-01-05', 'due_time' => '23:00', 'priority' => 3])->json('task.id');
        $this->clock('2027-01-05 23:00');
        $this->assertSame(1, $this->run_(), 'only the urgent one comes through');
        $held = Reminder::where('task_id', $a)->first();
        $this->assertTrue($held->held);
        $this->assertSame('pending', $held->status);
        $this->clock('2027-01-06 06:00');
        $this->assertSame(1, $this->run_());
        $this->assertSame('Due now: Water plants', AppNotification::where('user_id', $me->id)->latest('id')->value('title'));
        $this->assertNotNull($b);
    }

    public function test_muted_category_and_push_off_are_respected(): void
    {
        $this->clock('2027-01-05 08:00');
        $me = $this->passenger();
        $this->actingAs($me)->putJson(self::API.'/prefs', ['muted' => ['Work'], 'push' => false])->assertOk()->assertJsonPath('prefs.push', false);
        $this->actingAs($me)->postJson(self::API.'/tasks', ['kind' => 'task', 'title' => 'Work thing', 'category' => 'Work', 'due_date' => '2027-01-05', 'due_time' => '09:00']);
        $this->actingAs($me)->postJson(self::API.'/tasks', ['kind' => 'task', 'title' => 'Home thing', 'due_date' => '2027-01-05', 'due_time' => '09:00']);
        config(['trike.push.driver' => 'log']);
        Log::spy();
        $this->clock('2027-01-05 09:00');
        $this->assertSame(1, $this->run_());
        Log::shouldNotHaveReceived('info', fn ($m) => $m === '[PUSH]');
    }

    public function test_buy_later_list_reminds_then_hands_over_to_pabakal(): void
    {
        $this->clock('2027-01-05 08:00');
        $me = $this->passenger();
        $other = $this->passenger();
        $list = $this->actingAs($me)->postJson(self::API.'/lists', [
            'name' => 'Pang-lunch', 'kind' => 'shopping', 'store' => ['name' => 'Jollibee Kabankalan', 'lat' => 9.99, 'lng' => 122.81],
            'buy_date' => '2027-01-05', 'buy_time' => '11:30',
            'items' => [['name' => 'Chickenjoy', 'qty' => 2, 'unit' => 'pcs', 'price' => 99], ['name' => 'Large fries', 'qty' => 1, 'price' => 75.5]],
        ])->assertCreated()->assertJsonPath('list.estimate', 273.5)->json('list');

        $this->actingAs($me)->getJson(self::API.'/lists/for-pabakal')->assertJsonPath('lists.0.due', false);
        $this->clock('2027-01-05 11:30');
        $this->assertSame(1, $this->run_());
        $n = AppNotification::where('user_id', $me->id)->latest('id')->first();
        $this->assertSame('Time to buy: Pang-lunch', $n->title);
        $this->assertStringContainsString('2 items from Jollibee Kabankalan', $n->body);
        $this->actingAs($me)->getJson(self::API.'/lists/for-pabakal')->assertJsonPath('lists.0.due', true)->assertJsonPath('lists.0.items.0.name', 'Chickenjoy');
        $this->actingAs($other)->getJson(self::API.'/lists/for-pabakal')->assertJsonCount(0, 'lists');

        // Marking it used needs the user's own Pabakal order.
        $mine = PasugoOrder::forceCreate($this->pabakalRow($me->id));
        $theirs = PasugoOrder::forceCreate($this->pabakalRow($other->id));
        $this->actingAs($me)->postJson(self::API."/lists/{$list['id']}/used", ['order_id' => $theirs->id])->assertNotFound();
        $this->actingAs($other)->postJson(self::API."/lists/{$list['id']}/used", ['order_id' => $theirs->id])->assertNotFound();
        $this->actingAs($me)->postJson(self::API."/lists/{$list['id']}/used", ['order_id' => $mine->id])->assertOk();
        $this->actingAs($me)->getJson(self::API.'/lists/for-pabakal')->assertJsonCount(0, 'lists');
    }

    private function pabakalRow(int $customer): array
    {
        $c = $this->city();
        return ['type' => 'pabakal', 'customer_id' => $customer, 'city_id' => $c->id, 'status' => 'placed', 'reference' => 'T'.random_int(100000, 999999),
            'request_text' => 'x', 'deliver_lat' => 9.99, 'deliver_lng' => 122.81, 'subtotal' => 0, 'delivery_fee' => 50, 'total' => 50, 'items_count' => 0,
            'idempotency_key' => (string) \Illuminate\Support\Str::uuid()];
    }

    public function test_list_items_and_ownership(): void
    {
        $me = $this->passenger();
        $other = $this->passenger();
        $l = $this->actingAs($me)->postJson(self::API.'/lists', ['name' => 'Groceries'])->json('list');
        $l = $this->actingAs($me)->postJson(self::API."/lists/{$l['id']}/items", ['items' => [['name' => 'Rice', 'qty' => 5, 'unit' => 'kg', 'price' => 52], ['name' => 'Eggs']]])->assertCreated()->json('list');
        $rice = $l['items'][0]['id'];
        $this->actingAs($other)->putJson(self::API."/lists/{$l['id']}/items/{$rice}", ['done' => true])->assertNotFound();
        $this->actingAs($me)->putJson(self::API."/lists/{$l['id']}/items/{$rice}", ['done' => true])->assertJsonPath('list.done', 1)->assertJsonPath('list.spent', 260);
        $copy = $this->actingAs($me)->postJson(self::API."/lists/{$l['id']}/duplicate")->assertCreated()->json('list');
        $this->assertSame(0, $copy['done']);
        $this->actingAs($me)->postJson(self::API."/lists/{$l['id']}/clear-done")->assertJsonPath('removed', 1)->assertJsonPath('list.total', 1);
        // An item id from another list cannot be reached through mine.
        $this->actingAs($me)->deleteJson(self::API."/lists/{$l['id']}/items/{$copy['items'][0]['id']}")->assertNotFound();
    }

    public function test_budget_warns_once_per_threshold_and_goals_add_up(): void
    {
        $this->clock('2027-01-10 12:00');
        $me = $this->passenger();
        $this->actingAs($me)->putJson(self::API.'/budgets', ['amount' => 1000, 'alerts' => [50, 80, 100]])->assertOk();
        $this->actingAs($me)->postJson(self::API.'/money', ['type' => 'expense', 'amount' => 600, 'on' => '2027-01-10', 'category' => 'Food'])->assertCreated();
        $this->actingAs($me)->postJson(self::API.'/money', ['type' => 'expense', 'amount' => 10, 'on' => '2027-01-10', 'category' => 'Food'])->assertCreated();
        $this->assertSame(1, AppNotification::where('user_id', $me->id)->where('type', 'ilista.budget')->count(), '50% warned once');
        $this->actingAs($me)->postJson(self::API.'/money', ['type' => 'expense', 'amount' => 500.55, 'on' => '2027-01-10', 'category' => 'Load'])->assertCreated();
        $this->assertSame('You have used all of your monthly budget', AppNotification::where('user_id', $me->id)->where('type', 'ilista.budget')->latest('id')->value('title'));
        $this->actingAs($me)->getJson(self::API.'/money')->assertJsonPath('totals.expense', 1110.55)->assertJsonPath('budgets.0.left', -110.55);
        $this->actingAs($me)->postJson(self::API.'/money', ['type' => 'expense', 'amount' => -5, 'on' => '2027-01-10', 'category' => 'Food'])->assertStatus(422);

        $g = $this->actingAs($me)->postJson(self::API.'/goals', ['title' => 'New phone', 'target' => 8000])->json('goal');
        $this->actingAs($me)->postJson(self::API."/goals/{$g['id']}/moves", ['amount' => 1000.10])->assertJsonPath('goal.saved', 1000.1);
        $this->actingAs($me)->postJson(self::API."/goals/{$g['id']}/moves", ['amount' => -2000])->assertStatus(422);
        $this->actingAs($me)->postJson(self::API."/goals/{$g['id']}/moves", ['amount' => -0.10])->assertJsonPath('goal.saved', 1000)->assertJsonPath('goal.pct', 12);
        $this->actingAs($this->passenger())->postJson(self::API."/goals/{$g['id']}/moves", ['amount' => 5])->assertNotFound();
    }

    public function test_plan_and_prioritize_are_worked_out_by_code_with_true_reasons(): void
    {
        $this->clock('2027-01-05 08:00');   // a Tuesday
        $me = $this->passenger();
        Prefs::for($me->id)->forceFill(['ai' => false])->save();   // no model needed, even switched off
        $mk = fn (array $t) => $this->actingAs($me)->postJson(self::API.'/tasks', $t + ['kind' => 'task'])->json('task.id');
        $next = $mk(['title' => 'Weekly report', 'due_date' => '2027-02-12', 'due_time' => '17:00', 'priority' => 3]);
        $late = $mk(['title' => 'Return the book', 'due_date' => '2027-01-02', 'priority' => 1]);
        $today = $mk(['title' => 'Call the dentist', 'due_date' => '2027-01-05', 'due_time' => '15:00', 'priority' => 1]);
        $undated = $mk(['title' => 'Fix the gate', 'priority' => 2]);

        $o = $this->actingAs($me)->postJson(self::API.'/ai', ['mode' => 'prioritize'])->assertOk()->json('order');
        $this->assertSame([$late, $today, $next, $undated], array_column($o, 'id'));
        $this->assertSame(['Late by 3 days', 'Due today at 3:00 PM', 'Urgent', 'High · No date set'], array_column($o, 'why'));
        // A task due next month is never called overdue.
        $this->assertFalse($o[2]['overdue']);
        $this->assertSame(['2027-02-12', '17:00'], [$o[2]['due_date'], $o[2]['due_time']]);

        // Plan: only what belongs to today (late, due today), topped up with urgent undated tasks.
        $plan = $this->actingAs($me)->postJson(self::API.'/ai', ['mode' => 'plan'])->assertOk()->json('order');
        $this->assertSame([$late, $today, $undated], array_column($plan, 'id'));
    }

    public function test_assistant_only_proposes_and_drops_what_the_user_did_not_say(): void
    {
        $this->clock('2027-01-05 08:00');
        $me = $this->passenger();
        Http::swap(new \Illuminate\Http\Client\Factory());   // replace TestCase's "every call fails" with a fake Ollama
        $reply = fn (array $out) => ['message' => ['content' => json_encode($out)]];
        Http::fake([
            '*/api/tags' => Http::response(['models' => [['name' => config('trike.advisor.model'), 'model' => config('trike.advisor.model')]]]),
            '*/api/chat' => Http::sequence()
                // Said a date and time: kept.
                ->push($reply(['title' => 'Pay electricity', 'kind' => 'bill', 'date' => '2027-01-15', 'time' => '09:00', 'priority' => 'high', 'category' => 'Bills', 'recur' => null, 'remind_minutes' => [1440, 7], 'amount' => 1850, 'ask' => null]))
                // Said no date: the made-up date, time and amount are removed.
                ->push($reply(['title' => 'Buy a gift', 'kind' => 'task', 'date' => '2027-01-20', 'time' => '10:00', 'priority' => 'low', 'category' => 'Hacker', 'recur' => 'weekly', 'remind_minutes' => [0], 'amount' => 500, 'ask' => null]))
                // The model left out what the sentence plainly says: read from the words (Tue 5 Jan 08:00 -> Fri 8 Jan).
                ->push($reply(['title' => 'Submit report', 'kind' => 'task', 'date' => null, 'time' => null, 'priority' => 'high', 'category' => 'Work', 'recur' => null, 'remind_minutes' => [], 'amount' => null, 'ask' => null]))
                // Garbage.
                ->push(['message' => ['content' => 'not json']]),
        ]);
        $p = $this->actingAs($me)->postJson(self::API.'/ai', ['mode' => 'task', 'text' => 'Remind me to pay electricity 1850 on the 15th at 9am'])->assertOk()->json('proposal');
        // Priority stays Normal unless the user says it is urgent or important.
        $this->assertSame(['2027-01-15', '09:00', 1850, 1, 'Bills', [1440]], [$p['due_date'], $p['due_time'], (int) $p['amount'], $p['priority'], $p['category'], $p['remind']]);
        $p = $this->actingAs($me)->postJson(self::API.'/ai', ['mode' => 'task', 'text' => 'buy a gift for mama'])->assertOk()->json('proposal');
        $this->assertSame([null, null, null, null, 1, 'Personal'], [$p['due_date'], $p['due_time'], $p['recur'], $p['amount'], $p['priority'], $p['category']]);
        $p = $this->actingAs($me)->postJson(self::API.'/ai', ['mode' => 'task', 'text' => 'Every Friday at 5 PM submit my report, important'])->assertOk()->json('proposal');
        $this->assertSame(['2027-01-08', '17:00', 'weekly', 2, [0]], [$p['due_date'], $p['due_time'], $p['recur'], $p['priority'], $p['remind']]);
        $this->actingAs($me)->postJson(self::API.'/ai', ['mode' => 'task', 'text' => 'something something'])->assertStatus(502);
        $this->assertSame(0, Task::where('user_id', $me->id)->count(), 'the assistant never saves');

        // Asking it to write code is refused before it reaches the model.
        $this->actingAs($me)->postJson(self::API.'/ai', ['mode' => 'task', 'text' => '<?php system("rm -rf /"); ?>'])->assertStatus(422);
        // Another user's task cannot be broken down.
        $t = Task::forceCreate(['user_id' => $this->passenger()->id, 'title' => 'x', 'kind' => 'task', 'category' => 'Personal']);
        $this->actingAs($me)->postJson(self::API.'/ai', ['mode' => 'steps', 'task_id' => $t->id])->assertNotFound();
    }

    public function test_assistant_off_or_down_does_not_break_anything_else(): void
    {
        $me = $this->passenger();
        // TestCase fakes every HTTP call as a failure: Ollama is "down".
        $this->actingAs($me)->getJson(self::API.'/ai')->assertJsonPath('ready', false);
        $this->actingAs($me)->postJson(self::API.'/ai', ['mode' => 'list', 'text' => 'groceries for the week'])->assertStatus(503);
        $this->actingAs($me)->postJson(self::API.'/tasks', ['kind' => 'task', 'title' => 'Still works'])->assertCreated();
    }

    public function test_deleting_the_account_removes_all_ilista_data(): void
    {
        $me = $this->passenger();
        $this->actingAs($me)->postJson(self::API.'/tasks', ['kind' => 'task', 'title' => 'x', 'due_date' => now()->addDay()->format('Y-m-d'), 'due_time' => '09:00']);
        $this->actingAs($me)->postJson(self::API.'/lists', ['name' => 'L', 'items' => [['name' => 'a']]]);
        $this->actingAs($me)->postJson(self::API.'/notes', ['title' => 'secret']);
        $this->actingAs($me)->postJson(self::API.'/money', ['type' => 'expense', 'amount' => 5, 'on' => now()->format('Y-m-d'), 'category' => 'Food']);
        \App\Services\Ilista\Wipe::user($me->id);
        $db = config('database.domains.ilista');
        foreach (['ilista_tasks', 'ilista_lists', 'ilista_notes', 'ilista_money', 'ilista_reminders', 'ilista_prefs'] as $t) {
            $this->assertSame(0, \DB::table("{$db}.{$t}")->where('user_id', $me->id)->count(), $t);
        }
    }
}
