<?php

namespace App\Models;

use Laravel\Sanctum\PersonalAccessToken as SanctumToken;

/**
 * Sanctum stamps last_used_at on every API request. With phones polling every few seconds that is one
 * database write per request on one hot table, the first thing to fall over as the city grows.
 * Here the stamp is written at most once every few minutes per token; nothing needs it more precise.
 */
class PersonalAccessToken extends SanctumToken
{
    public const TOUCH_EVERY_SECONDS = 300;

    public function save(array $options = [])
    {
        $dirty = array_keys($this->getDirty());
        if ($this->exists && $dirty === ['last_used_at']) {
            $was = $this->getOriginal('last_used_at');
            if ($was && $this->asDateTime($was)->gt(now()->subSeconds(self::TOUCH_EVERY_SECONDS))) {
                $this->syncOriginalAttribute('last_used_at'); // keep the model clean; skip the write
                return true;
            }
        }
        return parent::save($options);
    }
}
