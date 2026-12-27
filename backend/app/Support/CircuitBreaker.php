<?php

namespace App\Support;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;

/**
 * Circuit breaker for outside services (maps, SMS, Google, push).
 *
 * Closed:    calls go through. Each failure is counted; after FAILS failures within WINDOW seconds it opens.
 * Open:      for COOL seconds no call is made; the fallback answers at once (no 6-second timeouts piling up
 *            while a provider is down, so PHP workers stay free for everyone else).
 * Half-open: after COOL seconds one request is let through as a probe. Success closes it; failure opens it again.
 *
 * State lives in the cache (Redis in production), so every app server shares it.
 */
final class CircuitBreaker
{
    private const FAILS = 5;
    private const WINDOW = 60;
    private const COOL = 60;

    /**
     * @template T
     * @param callable(): T $call      Throws on failure (use ->throw() on HTTP responses).
     * @param callable(\Throwable|null): T $fallback  Gets the error, or null when the circuit was open.
     * @return T
     */
    public static function call(string $service, callable $call, callable $fallback)
    {
        $until = (int) Cache::get("cb:{$service}:open_until", 0);
        if ($until > now()->getTimestamp()) return $fallback(null);                                       // open: skip
        if ($until && ! Cache::add("cb:{$service}:probe", 1, 10)) return $fallback(null);  // half-open: one probe at a time
        try {
            $result = $call();
            self::succeeded($service);
            return $result;
        } catch (\Throwable $e) {
            self::failed($service, $e);
            return $fallback($e);
        }
    }

    public static function isOpen(string $service): bool
    {
        return (int) Cache::get("cb:{$service}:open_until", 0) > now()->getTimestamp();
    }

    /** For the health check: which services are being skipped right now. */
    public static function openCircuits(array $services): array
    {
        return array_values(array_filter($services, fn ($s) => self::isOpen($s)));
    }

    private static function succeeded(string $service): void
    {
        if (Cache::get("cb:{$service}:open_until")) Log::info("Circuit closed: {$service} is answering again");
        Cache::forget("cb:{$service}:open_until");
        Cache::forget("cb:{$service}:fails");
        Cache::forget("cb:{$service}:probe");
    }

    private static function failed(string $service, \Throwable $e): void
    {
        Cache::add("cb:{$service}:fails", 0, self::WINDOW);
        $fails = Cache::increment("cb:{$service}:fails");
        Cache::forget("cb:{$service}:probe");
        // Too many failures, or the half-open probe failed: open (again). The key outlives the cool-down
        // so that, once it passes, the breaker knows it is half-open and lets only one probe through.
        if ($fails >= self::FAILS || Cache::has("cb:{$service}:open_until")) {
            Cache::put("cb:{$service}:open_until", now()->getTimestamp() + self::COOL, self::COOL * 30);
            Cache::forget("cb:{$service}:fails");
            Log::warning("Circuit open: {$service} skipped for ".self::COOL.'s', ['error' => mb_strimwidth($e->getMessage(), 0, 200)]);
        }
    }
}
