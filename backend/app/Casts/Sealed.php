<?php

namespace App\Casts;

use Illuminate\Contracts\Database\Eloquent\CastsAttributes;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Facades\Crypt;

/**
 * Encrypted at rest with APP_KEY (like SecureFile), readable only through the app. Empty values stay empty
 * (forgetPersonalData blanks them), and a value written before encryption existed is still read as it was.
 */
class Sealed implements CastsAttributes
{
    public function get($model, string $key, $value, array $attributes)
    {
        if ($value === null || $value === '') return $value;
        try {
            return Crypt::decryptString($value);
        } catch (DecryptException) {
            return $value;   // legacy plain text (the 2026_12_28_000009 migration encrypts these)
        }
    }

    public function set($model, string $key, $value, array $attributes)
    {
        return $value === null || $value === '' ? $value : Crypt::encryptString((string) $value);
    }
}
