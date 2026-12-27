<?php

namespace App\Http\Middleware;

use App\Models\Rider;
use Closure;
use Illuminate\Http\Request;

/**
 * A verified rider account works on one phone only (see Rider::deviceState). On another phone every rider
 * request is refused with code "device_locked", except the ones needed to move the account there with a face check.
 */
class RiderDevice
{
    private const OPEN = ['api/v1/rider/me', 'api/v1/rider/apply', 'api/v1/rider/face/*', 'api/v1/rider/device/*'];

    public function handle(Request $request, Closure $next)
    {
        if ($request->is(...self::OPEN)) return $next($request);
        $rider = Rider::where('user_id', $request->user()?->id)->first();
        if ($rider && $rider->deviceState($request) === 'locked') {
            return response()->json(['message' => 'Your rider account is linked to another phone. Do a face check to move it to this phone.', 'code' => 'device_locked'], 403);
        }
        return $next($request);
    }
}
