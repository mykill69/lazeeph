<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;

/** A phone allowed to sign in with its own fingerprint or face unlock (see the migration). */
class QuickLogin extends Model
{
    public const MAX_PER_USER = 3;

    protected $fillable = ['user_id', 'device_hash', 'secret_hash', 'last_used_at'];
    protected $hidden = ['device_hash', 'secret_hash'];
    protected $casts = ['last_used_at' => 'datetime'];

    public function user() { return $this->belongsTo(User::class); }

    /** SHA-256 of the app's random install ID (X-Klik-Device), or null when it is missing or malformed. */
    public static function deviceHash(Request $request): ?string
    {
        $id = (string) $request->header('X-Klik-Device');
        return preg_match('/^[A-Za-z0-9-]{16,64}$/', $id) ? hash('sha256', $id) : null;
    }
}
