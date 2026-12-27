<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Riders approved automatically are spot-checked by staff afterwards (licence photo next to the live selfie).
 * Until then they can't carry high-value Padala parcels or big Pabakal budgets (Rider::onProbation).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table(config('database.domains.pasugo').'.riders', function (Blueprint $t) {
            $t->dateTime('spot_checked_at')->nullable()->after('reviewed_at');
            $t->unsignedBigInteger('spot_checked_by')->nullable()->after('spot_checked_at');
        });
        // Riders a staff member approved by hand were already looked at.
        DB::table(config('database.domains.pasugo').'.riders')->whereNotNull('reviewed_by')->update(['spot_checked_at' => DB::raw('reviewed_at'), 'spot_checked_by' => DB::raw('reviewed_by')]);
    }

    public function down(): void
    {
        Schema::table(config('database.domains.pasugo').'.riders', fn (Blueprint $t) => $t->dropColumn(['spot_checked_at', 'spot_checked_by']));
    }
};
