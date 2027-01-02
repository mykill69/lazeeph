<?php

namespace App\Http\Controllers\Api;

use App\Models\PushSubscription;
use App\Services\Notifier;
use App\Services\WebPush;
use Illuminate\Http\Request;

/** Browser push subscriptions for passengers, drivers and staff. */
class PushController extends Controller
{
    /** Public key the browser needs to subscribe; null when push is not set up on this server. */
    public function key()
    {
        $on = config('trike.push.driver') === 'webpush' && WebPush::configured();
        return ['enabled' => $on, 'public_key' => $on ? config('trike.push.vapid.public') : null];
    }

    public function subscribe(Request $request)
    {
        $d = $request->validate([
            // Only real browser push services: any other address would make this server call it (blind SSRF).
            'endpoint' => ['required', 'url', 'starts_with:https://', 'max:1000', function ($attr, $v, $fail) {
                $host = strtolower((string) parse_url((string) $v, PHP_URL_HOST));
                $ok = preg_match('/(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com|web\.push\.apple\.com)$/', $host);
                if (! $ok) $fail('This push address is not supported.');
            }],
            'keys.p256dh' => 'required|string|max:120',
            'keys.auth' => 'required|string|max:40',
        ]);
        PushSubscription::updateOrCreate(
            ['user_id' => $request->user()->id, 'endpoint_hash' => hash('sha256', $d['endpoint'])],
            ['endpoint' => $d['endpoint'], 'p256dh' => $d['keys']['p256dh'], 'auth' => $d['keys']['auth'],
             'user_agent' => mb_substr((string) $request->userAgent(), 0, 255)],
        )->touch();
        // A person has a few browsers at most: keep the newest 5, so one account can't multiply every notification.
        PushSubscription::where('user_id', $request->user()->id)->orderByDesc('updated_at')->orderByDesc('id')->skip(5)->take(100)->get()->each->delete();
        return response()->noContent();
    }

    public function unsubscribe(Request $request)
    {
        $d = $request->validate(['endpoint' => 'required|string|max:1000']);
        PushSubscription::where('user_id', $request->user()->id)->where('endpoint_hash', hash('sha256', $d['endpoint']))->delete();
        return response()->noContent();
    }

    /** Sends a test notification to the signed-in user's own devices. */
    public function test(Request $request, Notifier $notifier)
    {
        $notifier->notify($request->user(), 'push.test', 'Notifications are on', 'You will be alerted here even when the app is in the background.');
        return response()->noContent();
    }
}
