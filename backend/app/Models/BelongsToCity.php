<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;

/**
 * City isolation: staff only ever query their own city's rows; super admins may pass ?city_id.
 */
trait BelongsToCity
{
    public function city() { return $this->belongsTo(City::class); }

    public function scopeVisibleTo(Builder $q, User $user, ?int $requestedCityId = null): Builder
    {
        if ($user->isSuperAdmin()) {
            return $requestedCityId ? $q->where($this->getTable().'.city_id', $requestedCityId) : $q;
        }
        return $q->where($this->getTable().'.city_id', $user->city_id);
    }
}
