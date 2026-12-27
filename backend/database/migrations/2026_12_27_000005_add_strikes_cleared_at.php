<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** When staff clear a flagged passenger, strikes before that moment stop counting (a fresh start, not an instant re-flag). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', fn (Blueprint $t) => $t->dateTime('strikes_cleared_at')->nullable()->after('red_flag_reason'));
    }

    public function down(): void
    {
        Schema::table('users', fn (Blueprint $t) => $t->dropColumn('strikes_cleared_at'));
    }
};
