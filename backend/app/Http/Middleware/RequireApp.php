<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

/**
 * Bookings, orders and jobs are for the LazeePH store apps only; the website is for the people who manage LazeePH (admin
 * console, store dashboard, rider group owners). The apps send X-Klik-App: passenger | partner.
 * Usage: ->middleware('app:passenger') or 'app:passenger,partner'. Off with APP_ONLY=false (e.g. browser testing).
 * A header can be copied by someone determined; Google Play Integrity makes this strict once the apps are on Play.
 */
class RequireApp
{
    public function handle(Request $request, Closure $next, string ...$apps)
    {
        if (config('trike.security.app_only') && ! in_array($request->header('X-Klik-App'), $apps, true)) {
            abort(response()->json(['message' => 'Please use the LazeePH app on your phone. Bookings and orders are not available on the website.',
                'code' => 'app_required'], 403));
        }
        return $next($request);
    }
}
