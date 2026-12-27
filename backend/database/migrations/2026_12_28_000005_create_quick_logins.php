<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Fingerprint / face-unlock sign-in. After one OTP sign-in, the app can keep a random secret in the phone's
 * hardware keystore, unlocked only by the phone's own fingerprint or face unlock. Only its SHA-256 is stored here,
 * tied to that phone's app ID. KLIK never sees the fingerprint or face: the phone checks it.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('quick_logins', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();
            $t->char('device_hash', 64);
            $t->char('secret_hash', 64);
            $t->dateTime('last_used_at')->nullable();
            $t->timestamps();
            $t->unique(['user_id', 'device_hash']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('quick_logins');
    }
};
