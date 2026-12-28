<?php

namespace App\Http\Middleware;

use App\Services\Realtime;
use Closure;
use Illuminate\Http\Request;

/**
 * Sends this request's live-update nudges as soon as the response has gone out. Middleware terminate() runs before
 * the app's other after-response work (phone pushes can take seconds), so chat and alerts arrive at once.
 */
class FlushRealtime
{
    public function handle(Request $request, Closure $next)
    {
        return $next($request);
    }

    public function terminate(Request $request, $response): void
    {
        Realtime::flush();
    }
}
