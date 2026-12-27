<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

/**
 * Refuses oversized API bodies before Laravel parses them. Plain JSON requests are small (bookings,
 * chat, locations), so a big one is junk or an attack; photo uploads (multipart) get a larger cap.
 */
class LimitRequestSize
{
    public function handle(Request $request, Closure $next)
    {
        $len = (int) $request->headers->get('Content-Length', 0);
        $multipart = str_starts_with((string) $request->header('Content-Type'), 'multipart/form-data');
        $max = $multipart ? config('trike.security.max_upload_body_kb') : config('trike.security.max_json_body_kb');

        if ($len > $max * 1024) {
            return response()->json(['message' => 'This request is too large.', 'code' => 'payload_too_large'], 413);
        }
        return $next($request);
    }
}
