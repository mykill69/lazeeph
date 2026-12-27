<?php

namespace App\Http\Middleware;

use App\Support\Audit;
use Closure;
use Illuminate\Http\Request;

/** Usage: ->middleware('role:driver') or 'role:staff' (any staff role). Also blocks suspended accounts. */
class EnsureRole
{
    public function handle(Request $request, Closure $next, string ...$roles)
    {
        $user = $request->user();
        if (! $user) abort(401);
        if ($user->status !== 'active') {
            $t = $user->currentAccessToken();
            if ($t instanceof \Laravel\Sanctum\PersonalAccessToken) $t->delete();
            abort(response()->json(['message' => 'Your account is suspended.', 'code' => 'account_suspended'], 403));
        }
        $ok = collect($roles)->contains(fn ($r) => $r === 'staff' ? $user->isStaff() : $user->role === $r);
        if (! $ok) {
            Audit::security('authz.role_denied', ['path' => $request->path(), 'need' => $roles], 'warning', $user);
            abort(response()->json(['message' => 'Not allowed.', 'code' => 'forbidden'], 403));
        }
        return $next($request);
    }
}
