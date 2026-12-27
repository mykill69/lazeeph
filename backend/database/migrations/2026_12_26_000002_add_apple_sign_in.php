<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Sign in with Apple (needed in the iPhone app next to Google sign-in, App Store guideline 4.8). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $t) {
            $t->string('apple_sub', 64)->nullable()->unique()->after('google_linked_at'); // Apple's stable account id
            $t->dateTime('apple_linked_at')->nullable()->after('apple_sub');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $t) {
            $t->dropUnique(['apple_sub']);
            $t->dropColumn(['apple_sub', 'apple_linked_at']);
        });
    }
};
