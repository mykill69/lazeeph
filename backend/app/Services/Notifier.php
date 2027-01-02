<?php

namespace App\Services;

use App\Models\AppNotification;
use App\Models\PushSubscription;
use App\Models\User;
use Illuminate\Support\Facades\Log;

/**
 * Stores an in-app notification (shown by the apps via polling) and forwards a push copy.
 * Push text must not carry sensitive personal data (no coordinates, no passenger identity to staff).
 * Push drivers: "webpush" (standard Web Push with VAPID keys) or "log" (development: log only).
 */
class Notifier
{

    public function notify(User|int $user, string $type, string $title, ?string $body = null, array $data = []): void
    {
        $userId = $user instanceof User ? $user->id : $user;
        // _push: a different (less revealing) text for the lock screen; _nopush: in-app only (the user turned push off).
        $pushText = $data['_push'] ?? null;
        $noPush = ! empty($data['_nopush']);
        unset($data['_push'], $data['_nopush']);
        try {
            AppNotification::create(['user_id' => $userId, 'type' => $type, 'title' => $title, 'body' => $body, 'data' => $data]);
            Realtime::publish(['user.'.$userId], 'notify', ['kind' => $type]);
            if (! $noPush) $this->push($user instanceof User ? $user : User::find($userId), $type, $pushText['title'] ?? $title, $pushText ? ($pushText['body'] ?? null) : $body, $data);
        } catch (\Throwable $e) {
            Log::error('Notification failed', ['user_id' => $userId, 'type' => $type, 'error' => $e->getMessage()]);
        }
    }

    /** Notify every staff member of a city that holds $permission. */
    public function notifyStaff(int $cityId, string $permission, string $type, string $title, ?string $body = null, array $data = []): void
    {
        User::staff()->where('status', 'active')
            ->where(fn ($q) => $q->where('city_id', $cityId)->orWhere('role', 'super_admin'))
            ->get()
            ->filter(fn (User $u) => $u->hasPermission($permission))
            ->each(fn (User $u) => $this->notify($u, $type, $title, $body, $data));
    }

    private function push(?User $user, string $type, string $title, ?string $body, array $data): void
    {
        if (! $user) return;
        $driver = config('trike.push.driver');
        if ($driver === 'log') {
            Log::info('[PUSH]', ['user_id' => $user->id, 'type' => $type, 'title' => $title]);
            return;
        }
        // Browsers get Web Push (VAPID); the Play Store / App Store apps get native push (FCM).
        $subs = $driver === 'webpush' && WebPush::configured() ? PushSubscription::where('user_id', $user->id)->pluck('id')->all() : [];
        $devices = FcmPush::configured() ? \App\Models\DeviceToken::where('user_id', $user->id)->pluck('id')->all() : [];
        if (! $subs && ! $devices) return;

        $payload = [
            'title' => $title,
            'body' => $body ? mb_strimwidth($body, 0, 180, '…') : '',
            'type' => $type,
            'url' => $this->urlFor($user, $type, $data),
            // Same tag replaces the previous notification instead of stacking (e.g. one per booking).
            'tag' => isset($data['reminder']) ? 'ilista-'.($data['ilista_task_id'] ?? $data['ilista_list_id'] ?? 'day') : (isset($data['food_order_id']) ? 'food-'.$data['food_order_id'] : (isset($data['booking_id']) ? ($type === 'message.new' ? 'chat-' : 'booking-').$data['booking_id']
                : (isset($data['sos_id']) ? 'sos-'.$data['sos_id'] : $type))),
            'urgent' => str_starts_with($type, 'sos.') || $type === 'booking.request',
            'data' => $data,
        ];
        // Message queue (Redis in production): a worker sends it, with retries, so the request never waits on
        // push servers. Without a queue worker (local XAMPP, QUEUE_CONNECTION=sync) it runs right after the response.
        $job = new \App\Jobs\SendPush($subs, $payload, $devices);
        config('queue.default') === 'sync' ? dispatch($job)->afterResponse() : dispatch($job);
    }

    /** Where tapping the notification takes the user. */
    public function urlFor(User $user, string $type, array $data): string
    {
        $base = rtrim(parse_url(config('app.url'), PHP_URL_PATH) ?? '', '/');
        if ($user->isStaff()) {
            return $base.'/admin'.(isset($data['sos_id']) ? '/sos/'.$data['sos_id'] : (isset($data['page']) ? '/'.$data['page'] : ''));
        }
        if ($user->role === 'merchant') return $base.'/store';
        // A rider tapping a job or message alert lands on that job (its details, or the take-it sheet).
        if ($user->role === 'rider') return $base.'/rider'.(isset($data['food_order_id']) ? '?job='.(int) $data['food_order_id'] : '');
        if ($user->role === 'driver') return $base.'/drive'.($type === 'message.new' ? '?chat=1' : '');
        if (isset($data['food_order_id'])) return $base.'/ride/food/orders/'.$data['food_order_id'];
        // iLista: a task opens that task; a "buy this later" list opens Pabakal with the list ready to use.
        if (isset($data['ilista_task_id'])) return $base.'/ride/ilista/tasks/'.(int) $data['ilista_task_id'];
        if (isset($data['ilista_list_id'])) return $base.'/ride/food/pabakal?list='.(int) $data['ilista_list_id'];
        if (str_starts_with($type, 'ilista.')) return $base.'/ride/ilista'.(isset($data['ilista_page']) ? '/'.preg_replace('/[^a-z]/', '', (string) $data['ilista_page']) : '');
        // A ride a trusted contact shared with you (or their SOS) opens the live view; a contact request opens Account.
        if (str_starts_with($type, 'trip.') && isset($data['booking_id'])) return $base.'/ride?follow='.(int) $data['booking_id'];
        if (str_starts_with($type, 'trusted.')) return $base.'/ride/account';
        return $base.'/ride'.($type === 'message.new' ? '/book?chat=1' : '');
    }
}
