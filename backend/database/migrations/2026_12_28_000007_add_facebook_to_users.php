<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Continue with Facebook (passengers). Facebook's app-scoped user id, like google_sub. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $t) {
            $t->string('facebook_sub', 64)->nullable()->unique()->after('google_linked_at');
            $t->dateTime('facebook_linked_at')->nullable()->after('facebook_sub');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $t) {
            $t->dropUnique(['facebook_sub']);
            $t->dropColumn(['facebook_sub', 'facebook_linked_at']);
        });
    }
};
