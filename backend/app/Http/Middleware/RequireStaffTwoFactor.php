<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

/**
 * Every console request:
 * - Roles that can change money, staff or city settings must turn on two-step sign-in first
 *   (config trike.security.staff_2fa_roles). Until then only the set-up screens and the password change answer.
 * - Staff below the super admin work for one city. An account with no city (e.g. a super admin moved to another role)
 *   is refused, so a missing city can never mean "every city" in a page that filters by city.
 */
class RequireStaffTwoFactor
{
    public function handle(Request $request, Closure $next)
    {
        $u = $request->user();
        if ($u && $u->twoFactorRequired() && ! $u->two_factor_confirmed_at
            && ! $request->is('api/v1/admin/me/two-factor*') && ! $request->is('api/v1/admin/me/password')) {
            return response()->json(['message' => 'Turn on two-step sign-in to continue.', 'code' => 'two_factor_setup_required'], 403);
        }
        if ($u && ! $u->isSuperAdmin() && ! $u->city_id && ! $request->is('api/v1/admin/me*')) {
            return response()->json(['message' => 'Your account is not assigned to a city yet. Ask the super admin to set it.', 'code' => 'no_city'], 403);
        }
        return $next($request);
    }
}
