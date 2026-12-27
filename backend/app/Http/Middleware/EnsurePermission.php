<?php

namespace App\Http\Middleware;

use App\Support\Audit;
use Closure;
use Illuminate\Http\Request;

/** Usage: ->middleware('perm:sos.manage') */
class EnsurePermission
{
    public function handle(Request $request, Closure $next, string $permission)
    {
        $user = $request->user();
        if (! $user || ! $user->hasPermission($permission)) {
            Audit::security('authz.permission_denied', ['path' => $request->path(), 'permission' => $permission], 'warning', $user);
            abort(response()->json(['message' => 'You do not have permission for this action.', 'code' => 'forbidden'], 403));
        }
        return $next($request);
    }
}
