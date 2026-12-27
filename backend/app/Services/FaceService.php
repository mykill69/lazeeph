<?php

namespace App\Services;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/**
 * The face and document check service (face-service/). FACE_SERVICE_URL may list several copies, comma-separated:
 * each copy checks one person at a time, so a busy copy (503) or one that is down is skipped for the next.
 * Starting copies are shuffled so the load spreads. Returns null when no copy could answer.
 */
class FaceService
{
    public static function post(string $path, array $payload, int $timeout): ?Response
    {
        $urls = array_values(array_filter(array_map('trim', explode(',', (string) config('trike.face.url')))));
        shuffle($urls);
        foreach ($urls as $url) {
            try {
                $res = Http::withHeaders(['X-Face-Key' => (string) config('trike.face.key')])->timeout($timeout)
                    ->post(rtrim($url, '/').$path, $payload);
            } catch (ConnectionException) {
                continue;
            }
            if ($res->status() !== 503) return $res;
        }
        return null;
    }
}
