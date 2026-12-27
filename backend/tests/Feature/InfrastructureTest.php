<?php

namespace Tests\Feature;

use App\Jobs\SendPush;
use App\Models\FoodOrder;
use App\Models\PasugoOrder;
use App\Models\PushSubscription;
use App\Services\MapService;
use App\Services\Notifier;
use App\Support\CircuitBreaker;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestCase;

/** One database per service, the circuit breaker, the health check and the push queue. */
class InfrastructureTest extends TestCase
{
    private function order(string $class, string $type): FoodOrder
    {
        $c = $this->city();
        return $class::create(['reference' => 'T-'.Str::random(8), 'type' => $type, 'city_id' => $c->id, 'customer_id' => $this->passenger()->id,
            'status' => 'placed', 'subtotal' => 0, 'delivery_fee' => 40, 'total' => 40, 'items_count' => 1, 'store_name' => 'Stall',
            'deliver_lat' => $c->map_center_lat, 'deliver_lng' => $c->map_center_lng, 'idempotency_key' => Str::random(20)]);
    }

    public function test_each_service_keeps_its_own_database_and_orders_never_share_an_id(): void
    {
        $db = config('database.domains');
        $this->assertSame("{$db['rides']}.bookings", (new \App\Models\Booking)->getTable());
        $this->assertSame("{$db['pasugo']}.riders", (new \App\Models\Rider)->getTable());
        $this->assertSame("{$db['food']}.merchants", (new \App\Models\Merchant)->getTable());
        $this->assertSame('users', (new \App\Models\User)->getTable());

        $pabakal = $this->order(PasugoOrder::class, 'pabakal');
        $this->assertGreaterThanOrEqual(PasugoOrder::ID_START, $pabakal->id);
        $this->assertSame(1, DB::table("{$db['pasugo']}.pasugo_orders")->where('id', $pabakal->id)->count());
        $this->assertSame(0, DB::table("{$db['food']}.food_orders")->where('id', $pabakal->id)->count());
        // Wrong table for the kind is refused.
        $this->expectException(\LogicException::class);
        $this->order(FoodOrder::class, 'padala');
    }

    public function test_orders_of_both_kinds_read_together_come_back_as_the_right_class(): void
    {
        $p = $this->order(PasugoOrder::class, 'padala');
        $this->assertInstanceOf(PasugoOrder::class, FoodOrder::locate($p->id));
        $all = FoodOrder::both(fn ($q) => $q->where('id', $p->id))->get();
        $this->assertInstanceOf(PasugoOrder::class, $all->first());
        // Saving a row read through the union writes to its own table.
        $all->first()->update(['status' => 'cancelled']);
        $this->assertSame('cancelled', PasugoOrder::find($p->id)->status);
        $this->assertSame(1, FoodOrder::anyKind()->where('food_orders.id', $p->id)->count());
    }

    public function test_circuit_breaker_stops_calling_a_failing_service_then_recovers(): void
    {
        $calls = 0;
        $failing = function () use (&$calls) { $calls++; throw new \RuntimeException('down'); };
        for ($i = 0; $i < 5; $i++) $this->assertSame('fallback', CircuitBreaker::call('demo', $failing, fn () => 'fallback'));
        $this->assertSame(5, $calls);
        $this->assertTrue(CircuitBreaker::isOpen('demo'));
        // Open: answered by the fallback, the service is not called at all.
        $this->assertSame('fallback', CircuitBreaker::call('demo', $failing, fn () => 'fallback'));
        $this->assertSame(5, $calls);
        // After the cool-down one probe goes through; it fails, so the breaker opens again at once.
        $this->travel(61)->seconds();
        $this->assertSame('fallback', CircuitBreaker::call('demo', $failing, fn () => 'fallback'));
        $this->assertSame(6, $calls);
        $this->assertSame('fallback', CircuitBreaker::call('demo', fn () => 'live', fn () => 'fallback'));
        // Next cool-down: the probe succeeds and closes it.
        $this->travel(61)->seconds();
        $this->assertSame('live', CircuitBreaker::call('demo', fn () => 'live', fn () => 'fallback'));
        $this->assertFalse(CircuitBreaker::isOpen('demo'));
        $this->assertSame('live', CircuitBreaker::call('demo', fn () => 'live', fn () => 'fallback'));
    }

    public function test_a_down_routing_server_falls_back_without_caching_the_estimate(): void
    {
        Http::fake(['*' => Http::response('', 503)]);
        $maps = app(MapService::class);
        for ($i = 0; $i < 6; $i++) $r = $maps->route(9.98, 122.81, 9.99 + $i / 1000, 122.82);
        $this->assertTrue($r['approximate']);
        $this->assertTrue(CircuitBreaker::isOpen('maps.route'));
        Http::assertSentCount(5); // the 6th call never waited on the dead server
    }

    public function test_health_check_reports_every_database(): void
    {
        // The public sees only ok / degraded; the details need the monitoring key.
        $this->getJson('/api/v1/health')->assertOk()->assertJsonPath('status', 'ok')->assertJsonMissingPath('databases');
        config(['trike.security.health_key' => 'monitor-key-123']);
        $this->getJson('/api/v1/health?key=wrong')->assertOk()->assertJsonMissingPath('databases');
        $this->getJson('/api/v1/health?key=monitor-key-123')->assertOk()->assertJsonPath('status', 'ok')
            ->assertJsonPath('databases.rides', 'ok')->assertJsonPath('databases.pasugo', 'ok')->assertJsonPath('databases.food', 'ok')
            ->assertJsonPath('cache', 'ok');
    }

    public function test_push_goes_through_the_queue_when_a_worker_runs(): void
    {
        config(['queue.default' => 'redis', 'trike.push.driver' => 'webpush', 'trike.push.vapid.public' => 'x', 'trike.push.vapid.private' => 'y']);
        Queue::fake();
        $u = $this->passenger();
        PushSubscription::create(['user_id' => $u->id, 'endpoint' => 'https://push.example/1', 'endpoint_hash' => hash('sha256', 'https://push.example/1'), 'p256dh' => 'k', 'auth' => 'a']);
        app(Notifier::class)->notify($u, 'food.rider', 'Rider assigned', 'On the way');
        Queue::assertPushedOn('push', SendPush::class);
        $this->assertDatabaseHas('app_notifications', ['user_id' => $u->id, 'title' => 'Rider assigned']); // Inbox copy saved at once
    }
}
