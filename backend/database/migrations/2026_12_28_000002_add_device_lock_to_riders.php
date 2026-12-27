<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A verified rider account works on one phone. The app makes a random ID when it is installed and sends it with
 * every request (X-Klik-Device); only its SHA-256 is stored. A new phone needs a live face check against the
 * rider's verified face, which moves the account and signs the old phone out.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table(config('database.domains.pasugo').'.riders', function (Blueprint $t) {
            $t->string('device_hash', 64)->nullable()->after('face_checked_at');
            $t->dateTime('device_bound_at')->nullable()->after('device_hash');
        });
    }

    public function down(): void
    {
        Schema::table(config('database.domains.pasugo').'.riders', fn (Blueprint $t) => $t->dropColumn(['device_hash', 'device_bound_at']));
    }
};
