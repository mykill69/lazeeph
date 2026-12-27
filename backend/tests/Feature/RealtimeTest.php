<?php

namespace Tests\Feature;

use App\Services\Notifier;
use App\Services\Realtime;
use Tests\TestCase;

/** Live updates: who gets a nudge, and that a ticket names only the caller's own channels. */
class RealtimeTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        config(['trike.realtime.key' => str_repeat('k', 48)]);
        Realtime::flush();
    }

    public function test_off_without_a_key(): void
    {
        config(['trike.realtime.key' => null]);
        $p = $this->passenger();
        $this->actingAs($p)->getJson('/api/v1/realtime/ticket')->assertOk()->assertJsonPath('enabled', false);
    }

    public function test_ticket_lists_only_own_channels_and_is_signed(): void
    {
        $p = $this->passenger();
        $r = $this->actingAs($p)->getJson('/api/v1/realtime/ticket')->assertOk()->assertJsonPath('enabled', true);
        [$payload, $sig] = explode('.', $r->json('ticket'));
        $data = json_decode(base64_decode(strtr($payload, '-_', '+/')), true);
        $this->assertSame(['user.'.$p->id], $data['c']);
        $this->assertGreaterThan(time(), $data['e']);
        $this->assertSame(rtrim(strtr(base64_encode(hash_hmac('sha256', $payload, str_repeat('k', 48), true)), '+/', '-_'), '='), $sig);
        $this->assertStringEndsWith('/ws', $r->json('url'));

        $d = $this->driver();
        $this->app['auth']->forgetGuards();
        $c = json_decode(base64_decode(strtr(explode('.', $this->actingAs($d->user)->getJson('/api/v1/realtime/ticket')->json('ticket'))[0], '-_', '+/')), true)['c'];
        $this->assertEqualsCanonicalizing(['user.'.$d->user_id, 'driver.'.$d->id, 'drivers.city.'.$d->city_id], $c);
    }

    public function test_a_notification_and_a_booking_change_nudge_the_right_people_without_personal_data(): void
    {
        $d = $this->driver();
        $p = $this->passenger();
        app(Notifier::class)->notify($p, 'booking.accepted', 'Driver on the way', 'Juan, plate ABC 123');
        $this->assertSame([['channels' => ['user.'.$p->id], 'event' => ['type' => 'notify', 'kind' => 'booking.accepted']]], Realtime::pending());
        Realtime::flush();

        // Sent to the relay in one call after the response.
        \Illuminate\Support\Facades\Http::swap(new \Illuminate\Http\Client\Factory);
        \Illuminate\Support\Facades\Http::fake(['127.0.0.1:6001/*' => \Illuminate\Support\Facades\Http::response(['delivered' => 1])]);
        $this->book($p)->assertCreated();
        $sent = null;
        \Illuminate\Support\Facades\Http::assertSent(function ($req) use (&$sent) {
            if (! str_ends_with($req->url(), '/publish') || $req->header('X-Realtime-Key')[0] !== str_repeat('k', 48)) return false;
            return (bool) ($sent = collect($req['events'])->firstWhere('event.type', 'booking'));
        });
        $ev = $sent;
        $this->assertContains('user.'.$p->id, $ev['channels']);
        $this->assertContains('driver.'.$d->id, $ev['channels'], 'the driver offered the trip is nudged');
        $this->assertSame(['type', 'id'], array_keys($ev['event']), 'only a type and an id leave the server');
    }
}
