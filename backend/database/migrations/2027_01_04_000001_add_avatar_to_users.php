<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Profile picture. Stored encrypted like every other personal photo (App\Support\SecureFile), re-encoded on
 * upload so no camera or GPS metadata is kept. avatar_at changes on every upload so the app can refresh it.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $t) {
            $t->string('avatar_path')->nullable()->after('email_verified_at');
            $t->timestamp('avatar_at')->nullable()->after('avatar_path');
        });
    }

    public function down(): void
    {
        Schema::table('users', fn (Blueprint $t) => $t->dropColumn(['avatar_path', 'avatar_at']));
    }
};
