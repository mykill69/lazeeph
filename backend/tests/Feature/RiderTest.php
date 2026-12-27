<?php

namespace Tests\Feature;

use App\Models\FoodOrder;
use App\Models\Rider;
use App\Models\RiderGroup;
use App\Models\User;
use App\Services\OtpService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class RiderTest extends TestCase
{
    private function rider(string $status = 'active', ?RiderGroup $group = null): Rider
    {
        $c = $this->city();
        $u = User::create(['phone' => '0921'.random_int(1000000, 9999999), 'name' => 'Rider '.Str::random(4), 'role' => 'rider', 'city_id' => $c->id]);
        return Rider::create(['city_id' => $c->id, 'user_id' => $u->id, 'rider_group_id' => $group?->id, 'status' => $status,
            'rider_code' => $status === 'active' ? 'T-R'.random_int(10000, 99999) : null, 'vehicle_type' => 'motorcycle', 'plate_no' => 'ABC 123',
            'id_type' => 'Postal ID', 'id_number' => 'SECRET-123'])->load('user');
    }

    private function online(Rider $r): void
    {
        $c = $this->city();
        $this->actingAs($r->user)->postJson('/api/v1/rider/availability', ['online' => true, 'lat' => $c->map_center_lat, 'lng' => $c->map_center_lng])->assertOk();
    }

    private function pabakal(User $p, array $extra = [])
    {
        $c = $this->city();
        return $this->actingAs($p)->withHeader('Idempotency-Key', Str::uuid()->toString())->postJson('/api/v1/passenger/food/pabakal', array_merge([
            'store_name' => 'Jollibee Kabankalan', 'store_lat' => $c->map_center_lat + 0.002, 'store_lng' => $c->map_center_lng,
            'request_text' => "1 Chickenjoy with rice\n1 Coke float", 'budget' => 250,
            'lat' => $c->map_center_lat + 0.01, 'lng' => $c->map_center_lng + 0.005, 'address' => 'Purok 3, Brgy. Tampalon', 'deliver_note' => 'Blue gate',
        ], $extra));
    }

    public function test_fake_gps_or_rooted_phone_cannot_order_pabakal(): void
    {
        \Illuminate\Support\Facades\Cache::flush();
        $p = $this->passenger();
        $this->pabakal($p, ['mocked' => true])->assertStatus(422)->assertJsonPath('code', 'fake_location');
        $this->pabakal($p, ['rooted' => true])->assertStatus(403)->assertJsonPath('code', 'rooted_device');
        $this->assertSame(0, \App\Models\PasugoOrder::where('customer_id', $p->id)->count());
        $this->pabakal($p)->assertSuccessful();
    }

    public function test_pabakal_first_rider_wins_and_settles_through_chat(): void
    {
        Storage::fake('local');
        $p = $this->passenger();
        $group = RiderGroup::create(['city_id' => $this->city()->id, 'name' => 'Pasugo', 'color' => '#DC2626']);
        [$r1, $r2] = [$this->rider('active', $group), $this->rider()];
        $this->online($r1);
        $this->online($r2);

        $r = $this->pabakal($p, ['request_text' => '<b>1 Chickenjoy</b>'])->assertCreated()
            ->assertJsonPath('order.type', 'pabakal')->assertJsonPath('order.status', 'placed')->assertJsonPath('order.request_text', '1 Chickenjoy');
        $id = $r->json('order.id');
        $this->assertGreaterThan(20, $r->json('order.delivery_fee'));

        // The board shows the job without customer identity or exact address.
        $job = $this->actingAs($r1->user)->getJson('/api/v1/rider/jobs')->assertOk()->assertJsonPath('jobs.0.id', $id)->json('jobs.0');
        $this->assertArrayNotHasKey('customer', $job);
        $this->assertStringNotContainsString($p->phone, json_encode($job));
        $this->assertEquals(round($this->city()->map_center_lat + 0.01, 3), $job['drop']['lat']);

        // Chat is closed until someone takes it; tricycle drivers cannot take Pabakal jobs.
        $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/messages", ['body' => 'hello'])->assertStatus(409);
        $d = $this->driver();
        $this->actingAs($d->user)->postJson("/api/v1/driver/deliveries/{$id}/claim")->assertForbidden();

        // First tap wins.
        $this->actingAs($r1->user)->postJson("/api/v1/rider/jobs/{$id}/claim")->assertOk()->assertJsonPath('order.status', 'accepted');
        $this->actingAs($r2->user)->postJson("/api/v1/rider/jobs/{$id}/claim")->assertStatus(409)->assertJsonPath('code', 'job_taken');
        $this->actingAs($r2->user)->getJson('/api/v1/rider/jobs')->assertOk()->assertJsonCount(0, 'jobs');

        // Customer sees the rider and their group; the rider sees the customer to deliver.
        $this->actingAs($p)->getJson("/api/v1/passenger/food/orders/{$id}")->assertOk()
            ->assertJsonPath('order.driver.kind', 'rider')->assertJsonPath('order.driver.group', 'Pasugo');
        $this->actingAs($r1->user)->getJson('/api/v1/rider/jobs')->assertJsonPath('current.customer.phone', $p->phone);

        // Chat: only the two of them.
        $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/messages", ['body' => 'No ice please <script>x</script>'])->assertCreated()
            ->assertJsonPath('message.body', 'No ice please x');
        $this->actingAs($r1->user)->getJson("/api/v1/rider/jobs/{$id}/messages")->assertOk()->assertJsonPath('messages.0.mine', false)->assertJsonPath('can_send', true);
        $this->actingAs($r1->user)->postJson("/api/v1/rider/jobs/{$id}/messages", ['body' => 'Copy, on the way'])->assertCreated();
        $this->actingAs($r2->user)->getJson("/api/v1/rider/jobs/{$id}/messages")->assertNotFound();
        $this->actingAs($this->passenger())->getJson("/api/v1/passenger/food/orders/{$id}/messages")->assertNotFound();

        // Must record the purchase before pickup; the other rider cannot act on it.
        $this->actingAs($r1->user)->postJson("/api/v1/rider/jobs/{$id}/pickup")->assertStatus(422);
        $this->actingAs($r2->user)->postJson("/api/v1/rider/jobs/{$id}/purchase", ['items_total' => 1])->assertNotFound();
        $receipt = UploadedFile::fake()->image('r.jpg', 400, 600);
        $o = $this->actingAs($r1->user)->post("/api/v1/rider/jobs/{$id}/purchase", ['items_total' => 238.5, 'receipt' => $receipt], ['Accept' => 'application/json'])
            ->assertOk()->assertJsonPath('order.status', 'picked_up')->json('order');
        $this->assertEquals(238.5, $o['items_total']);
        $this->assertEquals(238.5 + $o['delivery_fee'], $o['total']);
        $this->actingAs($p)->get("/api/v1/passenger/food/orders/{$id}/receipt")->assertOk();
        $this->actingAs($r2->user)->get("/api/v1/rider/jobs/{$id}/receipt")->assertNotFound();

        // Customer cannot cancel once bought; rider delivers and is free again.
        $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/cancel")->assertStatus(409);
        $this->actingAs($r1->user)->postJson('/api/v1/rider/availability', ['online' => false])->assertStatus(409);
        $this->actingAs($r1->user)->postJson("/api/v1/rider/jobs/{$id}/deliver")->assertOk()->assertJsonPath('order.status', 'delivered');
        $this->assertNull(FoodOrder::locate($id)->active_rider_id);
        $this->assertEquals(1, $r1->fresh()->jobs_count);
        $this->actingAs($r1->user)->postJson("/api/v1/rider/jobs/{$id}/messages", ['body' => 'late'])->assertStatus(409);

        $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/rating", ['stars' => 5])->assertOk();
        $this->assertEquals(1, $r1->fresh()->rating_count);
    }

    public function test_new_rider_takes_big_jobs_only_after_a_staff_spot_check(): void
    {
        $p = $this->passenger();
        $id = $this->pabakal($p, ['budget' => 2500])->assertCreated()->json('order.id');
        $r = $this->rider();   // approved automatically: nobody has looked yet
        $r->update(['face_status' => 'passed']);
        $this->online($r);
        $this->actingAs($r->user)->getJson('/api/v1/rider/me')->assertJsonPath('rider.probation_max', 1000);
        $this->actingAs($r->user)->getJson('/api/v1/rider/jobs')->assertOk()->assertJsonMissing(['id' => $id]);
        $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$id}/claim")->assertForbidden()->assertJsonPath('code', 'rider_probation');

        $admin = $this->staff('super_admin', $r->city);
        $this->actingAs($admin)->getJson("/api/v1/admin/riders?status=check&city_id={$r->city_id}")->assertOk()->assertJsonPath('riders.0.id', $r->id)->assertJsonPath('counts.check', 1);
        $this->actingAs($admin)->postJson("/api/v1/admin/riders/{$r->id}/decide", ['decision' => 'confirm'])->assertOk()->assertJsonPath('rider.needs_check', false);
        $this->actingAs($admin)->postJson("/api/v1/admin/riders/{$r->id}/decide", ['decision' => 'confirm'])->assertStatus(409);

        $this->app['auth']->forgetGuards();
        $this->actingAs($r->user)->getJson('/api/v1/rider/me')->assertJsonPath('rider.probation_max', null);
        $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$id}/claim")->assertOk();
    }

    public function test_pabakal_without_budget_uses_the_receipt_amount(): void
    {
        Storage::fake('local');
        $p = $this->passenger();
        $o = $this->pabakal($p, ['budget' => null])->assertCreated()->json('order');
        $this->assertNull($o['budget']);
        $r = $this->rider();
        $this->online($r);
        $this->actingAs($r->user)->getJson('/api/v1/rider/jobs')->assertOk()->assertJsonFragment(['id' => $o['id']]);
        $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$o['id']}/claim")->assertOk();
        $order = FoodOrder::locate($o['id']);
        $this->assertNull($order->rider_group_id);
        $this->assertEquals((float) $order->delivery_fee - (float) $order->discount, (float) $order->total);
    }

    public function test_pabakal_list_is_edited_one_person_at_a_time(): void
    {
        $p = $this->passenger();
        $id = $this->pabakal($p, ['request_text' => "1 large fries\n1 yum burger"])->assertCreated()->json('order.id');
        $r = $this->rider();
        $this->online($r);
        $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$id}/claim")->assertOk();
        $c = "/api/v1/passenger/food/orders/{$id}/list";
        $j = "/api/v1/rider/jobs/{$id}/list";

        // The customer opens the editor; the rider cannot open it at the same time.
        $v = $this->actingAs($p)->postJson("{$c}/lock")->assertOk()->assertJsonPath('order.list.locked_by', 'you')->json('order.list.version');
        $this->actingAs($r->user)->postJson("{$j}/lock")->assertStatus(409)->assertJsonPath('code', 'list_locked');
        // Nor save over it.
        $this->actingAs($r->user)->putJson($j, ['request_text' => 'x y z', 'version' => $v])->assertStatus(409);

        $this->actingAs($p)->putJson($c, ['request_text' => "1 large fries\n1 yum burger\n1 large Coke", 'version' => $v])
            ->assertOk()->assertJsonPath('order.list.version', $v + 1)->assertJsonPath('order.list.locked_by', null);
        // The rider is told: a list note in the chat and a notification.
        $msgs = $this->actingAs($r->user)->getJson("/api/v1/rider/jobs/{$id}/messages")->assertOk()->json('messages');
        $this->assertSame('list', end($msgs)['kind']);
        // The order itself is the first message: both can scroll back to the details and notes.
        $this->assertSame('order', $msgs[0]['kind']);
        $this->assertStringContainsString('1 yum burger', $msgs[0]['body']);
        $this->assertStringContainsString('Deliver to:', $msgs[0]['body']);
        $this->assertStringContainsString('+ 1 large Coke', end($msgs)['body']);
        $this->assertDatabaseHas('app_notifications', ['user_id' => $r->user_id, 'type' => 'order.list']);

        // Now the rider substitutes an item. An editor opened on an old version cannot save.
        $this->actingAs($r->user)->postJson("{$j}/lock")->assertOk();
        $this->actingAs($r->user)->putJson($j, ['request_text' => 'anything', 'version' => $v])->assertStatus(409)->assertJsonPath('code', 'list_changed');
        $this->actingAs($r->user)->putJson($j, ['request_text' => "1 large fries\n1 cheeseburger (no yum burger)\n1 large Coke", 'version' => $v + 1, 'note' => 'Yum burger is out'])
            ->assertOk()->assertJsonPath('order.list.version', $v + 2);
        $this->assertStringContainsString('cheeseburger', FoodOrder::locate($id)->request_text);

        // A lock left open runs out, so the other person is never stuck.
        $this->actingAs($p)->postJson("{$c}/lock")->assertOk();
        $this->travel(3)->minutes();
        $this->actingAs($r->user)->postJson("{$j}/lock")->assertOk();
        $this->actingAs($p)->putJson($c, ['request_text' => 'late edit', 'version' => $v + 2])->assertStatus(409)->assertJsonPath('code', 'list_lock_expired');
        $this->actingAs($r->user)->deleteJson("{$j}/lock")->assertNoContent();

        // Once the items are bought, the list is closed. Strangers never see it.
        $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$id}/purchase", ['items_total' => 250])->assertOk();
        $this->actingAs($p)->postJson("{$c}/lock")->assertStatus(409)->assertJsonPath('code', 'list_closed');
        $this->actingAs($this->passenger())->postJson("{$c}/lock")->assertNotFound();
    }

    public function test_rider_moves_items_to_another_store_and_the_customer_oks_the_fee(): void
    {
        $p = $this->passenger();
        $c = $this->city();
        // One store, but the customer also wants something from McDo.
        $o = $this->pabakal($p, ['request_text' => "1 large fries\n1 McFloat from McDo"])->assertCreated()->json('order');
        $id = $o['id'];
        $fee = $o['delivery_fee'];
        $r = $this->rider();
        $this->online($r);
        $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$id}/claim")->assertOk();
        $j = "/api/v1/rider/jobs/{$id}/list";
        $mcdo = ['name' => 'McDonald\'s', 'lat' => $c->map_center_lat + 0.003, 'lng' => $c->map_center_lng, 'items' => '1 McFloat from McDo'];

        // The rider adds McDo and moves the McFloat there. It waits for the customer's OK: no fee yet.
        $v = $this->actingAs($r->user)->postJson("{$j}/lock")->assertOk()->json('order.list.version');
        $after = $this->actingAs($r->user)->putJson($j, ['request_text' => '1 large fries', 'version' => $v, 'stores' => [$mcdo]])->assertOk()->json('order');
        $this->assertSame('pending', $after['extra_stores'][0]['status']);
        $this->assertSame('1 McFloat from McDo', $after['extra_stores'][0]['items']);
        $this->assertEquals($fee, $after['delivery_fee']);
        $msgs = $this->actingAs($p)->getJson("/api/v1/passenger/food/orders/{$id}/messages")->assertOk()->json('messages');
        $this->assertStringContainsString("1 McFloat from McDo → moved to McDonald's", end($msgs)['body']);
        $this->assertStringContainsString('if you OK it', end($msgs)['body']);

        // Only the customer answers. They OK it: the ₱20 goes on the fee and the total.
        $key = $after['extra_stores'][0]['key'];
        $this->actingAs($r->user)->postJson("/api/v1/passenger/food/orders/{$id}/stores/{$key}", ['accept' => true])->assertStatus(403);
        $ok = $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/stores/{$key}", ['accept' => true])->assertOk()->json('order');
        $this->assertEquals([$fee + 20, 20], [$ok['delivery_fee'], $ok['extra_store_fee']]);
        $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/stores/{$key}", ['accept' => true])->assertStatus(409);

        // A second store the customer says no to: no fee, and its items go back to the first store.
        $v = $this->actingAs($r->user)->postJson("{$j}/lock")->assertOk()->json('order.list.version');
        $keep = ['key' => $key, 'items' => '1 McFloat from McDo'];
        $drug = ['name' => 'Mercury Drug', 'lat' => $c->map_center_lat + 0.001, 'lng' => $c->map_center_lng, 'items' => 'Biogesic'];
        $k2 = $this->actingAs($r->user)->putJson($j, ['request_text' => '1 large fries', 'version' => $v, 'stores' => [$keep, $drug]])->assertOk()->json('order.extra_stores.1.key');
        $no = $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/stores/{$k2}", ['accept' => false])->assertOk()->json('order');
        $this->assertCount(1, $no['extra_stores']);
        $this->assertEquals($fee + 20, $no['delivery_fee']);
        $this->assertStringContainsString('Biogesic', $no['request_text']);

        // The customer adds a store themselves: it counts at once. Store limit still applies.
        $v = $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/list/lock")->assertOk()->json('order.list.version');
        $mine = $this->actingAs($p)->putJson("/api/v1/passenger/food/orders/{$id}/list", ['request_text' => '1 large fries', 'version' => $v,
            'stores' => [$keep, $drug + ['items' => 'Biogesic']]])->assertOk()->json('order');
        $this->assertEquals([$fee + 40, 'ok'], [$mine['delivery_fee'], $mine['extra_stores'][1]['status']]);
        $v = $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/list/lock")->assertOk()->json('order.list.version');
        $this->actingAs($p)->putJson("/api/v1/passenger/food/orders/{$id}/list", ['request_text' => 'x y z', 'version' => $v,
            'stores' => [$keep, $drug, $drug, $drug]])->assertStatus(422)->assertJsonPath('code', 'too_many_stores');
    }

    public function test_pabakal_at_more_than_one_store_adds_a_fee_per_store(): void
    {
        $p = $this->passenger();
        $c = $this->city();
        $one = $this->pabakal($p)->assertCreated()->json('order');
        $stores = [['name' => 'McDonald\'s', 'lat' => $c->map_center_lat + 0.003, 'lng' => $c->map_center_lng, 'items' => "1 McFloat\n1 large fries"],
            ['name' => 'Mercury Drug', 'lat' => $c->map_center_lat + 0.001, 'lng' => $c->map_center_lng + 0.002]];
        $two = $this->pabakal($p, ['extra_stores' => $stores])->assertCreated()->json('order');
        $this->assertEquals(40, $two['extra_store_fee']);
        $this->assertEquals($one['delivery_fee'] + 40, $two['delivery_fee']);
        $this->assertCount(2, $two['extra_stores']);
        $this->assertSame('Mercury Drug', $two['extra_stores'][1]['name']);
        // Riders see every store on the map; the customer only as an area (~100 m) until they take the job.
        $r = $this->rider();
        $this->online($r);
        $job = collect($this->actingAs($r->user)->getJson('/api/v1/rider/jobs')->assertOk()->json('jobs'))->firstWhere('id', $two['id']);
        $this->assertCount(2, $job['stops']);
        // Each store keeps its own list.
        $this->assertSame("1 McFloat\n1 large fries", $two['extra_stores'][0]['items']);
        $this->assertSame("1 McFloat\n1 large fries", $job['stops'][0]['items']);
        $this->assertNull($job['stops'][1]['items']);
        $this->assertSame(round($job['drop']['lat'], 3), $job['drop']['lat']);
        $this->assertArrayNotHasKey('customer', $job);
        // A job alert opens that job.
        $this->assertStringEndsWith("/rider?job={$two['id']}", app(\App\Services\Notifier::class)->urlFor($r->user, 'food.job', ['food_order_id' => $two['id']]));
        // Up to 4 stores in all.
        $five = array_fill(0, 4, $stores[0]);
        $this->actingAs($p)->postJson('/api/v1/passenger/food/pabakal/quote', ['store_lat' => $c->map_center_lat, 'store_lng' => $c->map_center_lng,
            'lat' => $c->map_center_lat + 0.01, 'lng' => $c->map_center_lng, 'extra_stores' => $five])->assertStatus(422)->assertJsonPath('code', 'too_many_stores');
    }

    public function test_pabakal_limits_and_release(): void
    {
        $p = $this->passenger();
        $this->pabakal($p, ['budget' => 999999])->assertStatus(422);
        $id = $this->pabakal($p)->assertCreated()->json('order.id');
        $r = $this->rider();
        $this->online($r);
        $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$id}/claim")->assertOk();
        // Release puts it back on the board for others.
        $this->actingAs($r->user)->postJson("/api/v1/rider/jobs/{$id}/release")->assertOk();
        $this->assertEquals('placed', FoodOrder::locate($id)->status);
        $this->assertNull(FoodOrder::locate($id)->active_rider_id);
        // Customer can still cancel before purchase.
        $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/cancel")->assertOk();
    }

    public function test_unapproved_riders_see_nothing_and_staff_approve(): void
    {
        Storage::fake('local');
        $c = $this->city();
        // Sign up via OTP as a rider.
        $phone = '09215550001';
        $this->postJson('/api/v1/auth/otp/request', ['phone' => $phone, 'role' => 'rider'])->assertOk();
        $code = app(OtpService::class)->issue($phone);
        $token = $this->postJson('/api/v1/auth/otp/verify', ['phone' => $phone, 'code' => $code, 'role' => 'rider', 'city' => 'testcity'])->assertOk()->json('token');
        $this->assertNotEmpty($token);
        $user = User::where('role', 'rider')->latest('id')->first();
        $this->actingAs($user)->getJson('/api/v1/rider/jobs')->assertStatus(403)->assertJsonPath('code', 'not_applied');
        $this->actingAs($user)->getJson('/api/v1/passenger/food/merchants')->assertForbidden();

        $apply = fn (array $over = []) => $this->actingAs($user)->post('/api/v1/rider/apply', $over + [
            'name' => 'Juan Rider', 'privacy_consent' => '1', 'vehicle_type' => 'motorcycle', 'plate_no' => 'xyz 987',
            'id_number' => 'n01 23 456789', 'licence_class' => 'non_professional', 'licence_expires_on' => now()->addYears(3)->toDateString(),
            'id_photo' => UploadedFile::fake()->image('id.jpg'), 'or_photo' => UploadedFile::fake()->image('or.jpg'), 'cr_photo' => UploadedFile::fake()->image('cr.jpg'),
            'registration_expires_on' => now()->addMonths(6)->toDateString(), 'selfie' => UploadedFile::fake()->image('me.jpg'),
        ], ['Accept' => 'application/json']);
        // Motorcycle riders need an LTO-format licence number, and an unexpired licence and registration.
        $apply(['id_number' => '12345'])->assertStatus(422)->assertJsonValidationErrors('id_number');
        $apply(['licence_expires_on' => now()->subDay()->toDateString()])->assertStatus(422)->assertJsonValidationErrors('licence_expires_on');
        $apply(['registration_expires_on' => now()->subDay()->toDateString()])->assertStatus(422)->assertJsonValidationErrors('registration_expires_on');
        $apply(['or_photo' => null])->assertStatus(422)->assertJsonValidationErrors('or_photo');
        $apply(['cr_photo' => null])->assertStatus(422)->assertJsonValidationErrors('cr_photo');
        $apply()->assertCreated()->assertJsonPath('rider.status', 'pending');
        $rider = Rider::where('user_id', $user->id)->first();
        $this->assertSame('N01-23-456789', $rider->id_number);
        $this->assertSame("Driver's license", $rider->id_type);
        $this->assertNull($rider->rider_group_id);
        $this->actingAs($user)->getJson('/api/v1/rider/jobs')->assertStatus(403)->assertJsonPath('code', 'rider_pending');
        $jobId = $this->pabakal($this->passenger())->json("order.id");
        $this->actingAs($user)->postJson("/api/v1/rider/jobs/{$jobId}/claim")->assertStatus(403);

        // CTRAMO cannot see riders. Platform staff with riders.manage review and approve (no rider groups any more).
        $this->actingAs($this->staff('ctramo_admin'))->getJson('/api/v1/admin/riders')->assertForbidden();
        $admin = $this->staff('commerce_admin');
        $this->actingAs($admin)->getJson('/api/v1/admin/riders?status=pending')->assertOk()->assertJsonPath('riders.0.id_number', 'N01-23-456789')
            ->assertJsonPath('riders.0.has_or', true)->assertJsonPath('riders.0.licence_class', 'non_professional');
        $this->actingAs($admin)->get("/api/v1/admin/riders/{$rider->id}/files/or")->assertOk();
        $this->actingAs($admin)->postJson("/api/v1/admin/riders/{$rider->id}/decide", ['decision' => 'approve'])->assertOk();
        $this->assertStringStartsWith(strtoupper($c->code).'-R', $rider->fresh()->rider_code);
        $this->actingAs($user)->getJson('/api/v1/rider/jobs')->assertOk();

        // Staff suspend and reactivate.
        $this->actingAs($admin)->postJson("/api/v1/admin/riders/{$rider->id}/decide", ['decision' => 'suspend', 'note' => 'Complaint under review'])->assertOk();
        $this->actingAs($admin)->postJson("/api/v1/admin/riders/{$rider->id}/decide", ['decision' => 'reactivate'])->assertOk();

        // An expired licence keeps the rider offline.
        $rider->update(['licence_expires_on' => now()->subDay()]);
        $this->actingAs($user)->postJson('/api/v1/rider/availability', ['online' => true, 'lat' => $c->center_lat ?? 10.0, 'lng' => $c->center_lng ?? 122.8])
            ->assertStatus(409)->assertJsonPath('code', 'documents_expired');

        // Customer-facing card never carries ID details.
        $this->assertArrayNotHasKey('id_number', $rider->fresh()->publicCard());
        // A rider number cannot be used to sign in as a passenger.
        $code = app(OtpService::class)->issue($phone);
        $this->postJson('/api/v1/auth/otp/verify', ['phone' => $phone, 'code' => $code, 'role' => 'passenger'])->assertStatus(422);
    }

    public function test_customer_can_send_to_one_group_then_open_to_all(): void
    {
        $c = $this->city();
        $pasugo = RiderGroup::create(['city_id' => $c->id, 'name' => 'Pasugo']);
        $kfd = RiderGroup::create(['city_id' => $c->id, 'name' => 'KFD']);
        [$mine, $other] = [$this->rider('active', $pasugo), $this->rider('active', $kfd)];
        $this->online($mine);
        $this->online($other);
        $p = $this->passenger();

        // Counts only: no rider names or positions leak to customers.
        $near = $this->actingAs($p)->getJson("/api/v1/passenger/food/pabakal/riders?lat={$c->map_center_lat}&lng={$c->map_center_lng}")->assertOk()->assertJsonPath('nearby', 2)->json();
        $this->assertStringNotContainsString($mine->user->name, json_encode($near));
        $this->assertEquals(1, collect($near['groups'])->firstWhere('name', 'Pasugo')['online_nearby']);

        $this->pabakal($p, ['rider_group_id' => 999999])->assertStatus(422);
        $id = $this->pabakal($p, ['rider_group_id' => $pasugo->id])->assertCreated()->assertJsonPath('order.rider_group.name', 'Pasugo')->json('order.id');

        // Only Pasugo riders see and can take it.
        $this->actingAs($other->user)->getJson('/api/v1/rider/jobs')->assertJsonCount(0, 'jobs');
        $this->actingAs($other->user)->postJson("/api/v1/rider/jobs/{$id}/claim")->assertForbidden()->assertJsonPath('code', 'group_only');
        $this->actingAs($mine->user)->getJson('/api/v1/rider/jobs')->assertJsonPath('jobs.0.for_my_group', true);

        // Nobody from Pasugo answered: the customer opens it to everyone.
        $this->actingAs($this->passenger())->postJson("/api/v1/passenger/food/orders/{$id}/open-to-all")->assertNotFound();
        $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/open-to-all")->assertOk()->assertJsonPath('order.rider_group', null);
        $this->actingAs($other->user)->postJson("/api/v1/rider/jobs/{$id}/claim")->assertOk();
        $this->actingAs($p)->postJson("/api/v1/passenger/food/orders/{$id}/open-to-all")->assertStatus(409);
    }
}
