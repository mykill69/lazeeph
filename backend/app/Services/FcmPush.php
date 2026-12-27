<?php

namespace App\Services;

use App\Models\DeviceToken;
use Firebase\JWT\JWT;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * Native push for the Play Store and App Store apps, through Firebase Cloud Messaging (HTTP v1).
 * FCM delivers to Android directly and to iPhones through Apple's APNs (upload the APNs key in Firebase).
 *
 * Setup: Firebase console > Project settings > Service accounts > Generate new private key. Save the JSON
 * outside the web root and set FCM_PROJECT_ID and FCM_CREDENTIALS (its path). Never commit that file.
 */
class FcmPush
{
    public static function configured(): bool
    {
        return (bool) config('services.fcm.project_id') && is_readable((string) config('services.fcm.credentials'));
    }

    /** @return int HTTP status from FCM (404 / UNREGISTERED means the app was removed: delete the token). */
    public function send(DeviceToken $device, array $p): int
    {
        $urgent = (bool) ($p['urgent'] ?? false);
        // FCM data values must be strings.
        $data = array_map('strval', array_filter(['type' => $p['type'] ?? '', 'url' => $p['url'] ?? '', 'tag' => $p['tag'] ?? ''], 'strlen'));
        $res = Http::timeout(8)->withToken($this->accessToken())->post(
            'https://fcm.googleapis.com/v1/projects/'.config('services.fcm.project_id').'/messages:send',
            ['message' => [
                'token' => $device->token,
                'notification' => ['title' => $p['title'], 'body' => $p['body'] ?? ''],
                'data' => $data,
                'android' => ['priority' => $urgent ? 'high' : 'normal', 'notification' => ['tag' => $p['tag'] ?? null, 'channel_id' => $urgent ? 'urgent' : 'default']],
                'apns' => ['headers' => ['apns-priority' => $urgent ? '10' : '5', 'apns-collapse-id' => mb_substr((string) ($p['tag'] ?? ''), 0, 64)],
                    'payload' => ['aps' => ['sound' => 'default'] + ($urgent ? ['interruption-level' => 'time-sensitive'] : [])]],
            ]]
        );
        if ($res->status() === 400 && str_contains((string) $res->body(), 'UNREGISTERED')) return 404;
        return $res->status();
    }

    /** OAuth access token for the service account, signed locally (RS256) and cached for 50 minutes. */
    private function accessToken(): string
    {
        return Cache::remember('fcm:token', now()->addMinutes(50), function () {
            $sa = json_decode((string) file_get_contents(config('services.fcm.credentials')), true, 8, JSON_THROW_ON_ERROR);
            $now = time();
            $jwt = JWT::encode(['iss' => $sa['client_email'], 'scope' => 'https://www.googleapis.com/auth/firebase.messaging',
                'aud' => 'https://oauth2.googleapis.com/token', 'iat' => $now, 'exp' => $now + 3600], $sa['private_key'], 'RS256');
            return Http::asForm()->timeout(8)->post('https://oauth2.googleapis.com/token', [
                'grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer', 'assertion' => $jwt,
            ])->throw()->json('access_token');
        });
    }
}
