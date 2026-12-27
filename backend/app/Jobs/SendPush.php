<?php

namespace App\Jobs;

use App\Models\DeviceToken;
use App\Models\PushSubscription;
use App\Services\FcmPush;
use App\Services\WebPush;
use App\Support\CircuitBreaker;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Support\Facades\Log;

/**
 * One notification to one person's devices: browsers (Web Push) and the store apps (FCM: Android, and iPhone via APNs).
 * Sent by a queue worker (message queue), so the request that caused it never waits on push servers.
 * Each push service sits behind its own circuit breaker; the in-app Inbox copy is already saved.
 */
class SendPush implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable;

    public int $tries = 3;
    public array $backoff = [5, 30];
    public int $timeout = 30;

    public function __construct(public array $subscriptionIds, public array $payload, public array $deviceIds = [])
    {
        $this->onQueue('push');
        $this->afterCommit();
    }

    public function handle(WebPush $web, FcmPush $fcm): void
    {
        $urgent = (bool) ($this->payload['urgent'] ?? false);
        foreach (PushSubscription::whereIn('id', $this->subscriptionIds)->get() as $sub) {
            $this->deliver('webpush', fn () => $web->send($sub, $this->payload, $urgent ? 600 : 3600, $urgent ? 'high' : 'normal'), $sub);
        }
        foreach (DeviceToken::whereIn('id', $this->deviceIds)->get() as $device) {
            $this->deliver('fcm', fn () => $fcm->send($device, $this->payload), $device);
        }
    }

    private function deliver(string $service, callable $send, $target): void
    {
        CircuitBreaker::call($service, function () use ($send, $target) {
            $status = $send();
            if (in_array($status, [404, 410], true)) $target->delete();                 // app removed / unsubscribed
            elseif ($status >= 500 || $status === 429) throw new \RuntimeException("push service {$status}");
            elseif ($status >= 400) Log::warning('Push rejected', ['status' => $status, 'target' => class_basename($target).':'.$target->id]);
        }, fn (?\Throwable $e) => Log::warning('Push skipped', ['service' => $service, 'error' => $e?->getMessage() ?? 'circuit open']));
    }
}
