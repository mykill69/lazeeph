<?php

namespace App\Http\Controllers\Api;

use App\Models\City;
use App\Models\User;
use Illuminate\Routing\Controller as BaseController;

abstract class Controller extends BaseController
{
    protected function cityFor(User $user): City
    {
        return $user->city ?? City::where('slug', config('trike.default_city'))->firstOrFail();
    }

    /** 404 (not 403) for records in another city, so ids from other cities are not even confirmed to exist. */
    protected function ensureCity(User $user, ?int $cityId): void
    {
        if (! $user->canAccessCity($cityId)) {
            \App\Support\Audit::security('authz.cross_city_denied', ['city_id' => $cityId], 'warning', $user);
            abort(404);
        }
    }
}
