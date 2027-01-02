<?php

namespace App\Services;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Live updates: tells the signed-in apps that something of theirs changed, so they reload it at once instead of at
 * their next timed check. Only a "nudge" goes out (a type and an id, never personal data); the app then reads the
 * real data through the normal API with its own access checks. The relay is realtime/server.mjs.
 *
 * Channels (the relay lets a connection listen only to the ones in its signed ticket, see ticket()):
 *   user.{id}  rider.{id}  driver.{id}  merchant.{id}  riders.city.{id}  drivers.city.{id}
 *
 * If the relay is down nothing breaks: the apps keep their timed checks.
 */
class Realtime
{
    private static array $queue = [];
    private static bool $hooked = false;

    public static function enabled(): bool
    {
        return (bool) config('trike.realtime.key');
    }

    /** Queue a nudge; all nudges of a request go out in one call after the response is sent. */
    public static function publish(array $channels, string $type, array $extra = []): void
    {
        $channels = array_values(array_unique(array_filter($channels)));
        if (! $channels || ! self::enabled()) return;
        self::$queue[] = ['channels' => $channels, 'event' => ['type' => $type] + $extra];
        // Queue workers, scheduler: send once the database change is committed, so an app that reloads sees it.
        if (app()->runningInConsole() && ! app()->runningUnitTests()) { \Illuminate\Support\Facades\DB::afterCommit(fn () => self::flush()); return; }
        if (! self::$hooked) { self::$hooked = true; app()->terminating(fn () => self::flush()); }
    }

    public static function flush(): void
    {
        $batch = self::$queue; self::$queue = []; self::$hooked = false;
        if (! $batch) return;
        try {
            Http::timeout(1)->connectTimeout(0.3)->withHeaders(['X-Realtime-Key' => config('trike.realtime.key')])
                ->post(rtrim(config('trike.realtime.url'), '/').'/publish', ['events' => $batch]);
        } catch (\Throwable $e) {
            Log::debug('Realtime relay unreachable', ['error' => $e->getMessage()]);
        }
    }

    /** A signed, short-lived ticket naming the channels this user may listen to. */
    public static function ticket(array $channels, int $userId, int $ttl = 600): string
    {
        $b64 = fn (string $s) => rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
        $payload = $b64(json_encode(['u' => $userId, 'c' => array_values(array_unique($channels)), 'e' => time() + $ttl]));
        return $payload.'.'.$b64(hash_hmac('sha256', $payload, (string) config('trike.realtime.key'), true));
    }

    /** Test helper: what was queued in this request. */
    public static function pending(): array
    {
        return self::$queue;
    }
}
