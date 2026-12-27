<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

/**
 * Browser-side hardening on every response.
 * - HTML (the React app): scripts only from this site, no framing, no plugins. Images/tiles/API calls
 *   may use any https origin because the map style is configurable (TRIKE_MAP_STYLE).
 * - API/JSON: nothing may be loaded or framed at all.
 * HSTS is only sent over https so local http testing keeps working.
 */
class SecurityHeaders
{
    private const APP_CSP = "default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client; frame-src https://accounts.google.com/gsi/; worker-src 'self' blob:; "
        ."style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; img-src 'self' data: blob: https:; font-src 'self' data: https:; "
        ."connect-src 'self' https:; manifest-src 'self'; object-src 'none'; base-uri 'self'; "
        ."form-action 'self'; frame-ancestors 'none'";

    public function handle(Request $request, Closure $next)
    {
        $response = $next($request);
        $h = $response->headers;

        $h->set('X-Content-Type-Options', 'nosniff');
        $h->set('X-Frame-Options', 'DENY');
        $h->set('Referrer-Policy', 'strict-origin-when-cross-origin');
        $h->set('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=(), payment=(), usb=(), interest-cohort=()');
        // allow-popups: the Google sign-in popup (passengers) must be able to report back; other windows stay isolated.
        $h->set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
        $h->remove('X-Powered-By');
        if (function_exists('header_remove')) @header_remove('X-Powered-By');

        $isApi = $request->is('api/*');
        if (! $h->has('Content-Security-Policy')) {
            $h->set('Content-Security-Policy', $isApi ? "default-src 'none'; frame-ancestors 'none'" : self::APP_CSP);
        }
        // Signed-in API answers (trips, phone numbers, earnings) must never sit in a shared or disk cache.
        if ($isApi && $request->bearerToken() && ! $request->is('api/v1/media/*')) {
            $h->set('Cache-Control', 'no-store, private');
        }
        if ($request->isSecure()) {
            $h->set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        }
        return $response;
    }
}
