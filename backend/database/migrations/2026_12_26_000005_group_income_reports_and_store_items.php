<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * - group_shares.extra_fee: the part of a job's fee that came from extra Pabakal stores (₱20 each), so the
 *   owner's daily/weekly/monthly/yearly report can show regular fees and extra-store fees apart.
 * - group_shares.stores: how many stores the job had.
 * - rider_groups.share_extra: for groups on "pesos per job", optional pesos more for each extra store.
 *   (Groups on a percent already get their percent of the bigger fee.)
 */
return new class extends Migration
{
    private function db(): string { return config('database.domains.pasugo'); }

    public function up(): void
    {
        $db = $this->db();
        Schema::table("{$db}.group_shares", function (Blueprint $t) {
            $t->decimal('extra_fee', 8, 2)->default(0)->after('fee');
            $t->unsignedTinyInteger('stores')->default(1)->after('extra_fee');
        });
        Schema::table("{$db}.rider_groups", function (Blueprint $t) {
            $t->decimal('share_extra', 8, 2)->default(0)->after('share_value');
        });
    }

    public function down(): void
    {
        $db = $this->db();
        Schema::table("{$db}.group_shares", fn (Blueprint $t) => $t->dropColumn(['extra_fee', 'stores']));
        Schema::table("{$db}.rider_groups", fn (Blueprint $t) => $t->dropColumn('share_extra'));
    }
};
