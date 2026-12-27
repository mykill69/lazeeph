<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

/**
 * Roles that can change money, staff or city settings must turn on two-step sign-in before using the console
 * (config trike.security.staff_2fa_roles). Until then only the set-up screens answer.
 */
class RequireStaffTwoFactor
{
    public function handle(Request $request, Closure $next)
    {
        $u = $request->user();
        if ($u && $u->twoFactorRequired() && ! $u->two_factor_confirmed_at && ! $request->is('api/v1/admin/me/two-factor*')) {
            return response()->json(['message' => 'Turn on two-step sign-in to continue.', 'code' => 'two_factor_setup_required'], 403);
        }
        return $next($request);
    }
}
