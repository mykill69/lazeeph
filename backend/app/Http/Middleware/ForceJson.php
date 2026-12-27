<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

/** API clients always get JSON (validation errors, 401s) regardless of the Accept header they send. */
class ForceJson
{
    public function handle(Request $request, Closure $next)
    {
        $request->headers->set('Accept', 'application/json');
        return $next($request);
    }
}
