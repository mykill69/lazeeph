<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** When a rider who passed every automatic check is approved: a short wait, like a real review, that staff can cut short. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table(config('database.domains.pasugo').'.riders', function (Blueprint $t) {
            $t->dateTime('approve_at')->nullable()->after('face_checked_at')->index();
        });
    }

    public function down(): void
    {
        Schema::table(config('database.domains.pasugo').'.riders', fn (Blueprint $t) => $t->dropColumn('approve_at'));
    }
};
