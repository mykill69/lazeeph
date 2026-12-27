<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Rider group income, cash only (no wallet).
 * - Each group sets its share of every delivery fee its riders earn (fixed pesos per job or a percent).
 * - group_shares: written once per delivered job, with the rate used then.
 * - group_remittances: cash a rider handed to the group owner, recorded by the owner with a receipt number.
 * A rider's balance = shares - remittances. All in the Pasugo database, next to the groups and riders.
 */
return new class extends Migration
{
    private function db(): string { return config('database.domains.pasugo'); }

    public function up(): void
    {
        $db = $this->db();
        Schema::table("{$db}.rider_groups", function (Blueprint $t) {
            $t->string('share_type', 8)->default('fixed')->after('status');     // fixed (pesos per job) | percent (of the delivery fee)
            $t->decimal('share_value', 8, 2)->default(0)->after('share_type');  // 0 = the group takes nothing
        });

        Schema::create("{$db}.group_shares", function (Blueprint $t) use ($db) {
            $t->id();
            $t->unsignedBigInteger('city_id');
            $t->unsignedBigInteger('rider_group_id');
            $t->unsignedBigInteger('rider_id');
            $t->unsignedBigInteger('order_id')->unique('gs_order_unique');     // food_orders or pasugo_orders id (the ranges never overlap)
            $t->string('order_type', 10);                     // store | pabakal | padala
            $t->string('reference', 30);
            $t->decimal('fee', 10, 2);                        // what the rider earned on the job
            $t->string('share_type', 8);
            $t->decimal('rate', 8, 2);                        // pesos per job, or percent
            $t->decimal('amount', 10, 2);                     // the group's share
            $t->dateTime('earned_at');
            $t->timestamp('created_at')->useCurrent();
            $t->index(['rider_group_id', 'earned_at'], 'gs_group_idx');
            $t->index(['rider_id', 'earned_at'], 'gs_rider_idx');
            $t->foreign('rider_group_id', 'gs_group_fk')->references('id')->on("{$db}.rider_groups");
            $t->foreign('rider_id', 'gs_rider_fk')->references('id')->on("{$db}.riders");
        });

        Schema::create("{$db}.group_remittances", function (Blueprint $t) use ($db) {
            $t->id();
            $t->unsignedBigInteger('rider_group_id');
            $t->unsignedBigInteger('rider_id');
            $t->decimal('amount', 10, 2);
            $t->string('receipt_no', 40)->nullable();
            $t->string('note', 200)->nullable();
            $t->unsignedBigInteger('received_by');            // the owner who took the cash (main users table)
            $t->dateTime('received_at');
            $t->dateTime('voided_at')->nullable();            // a wrong entry is voided, never deleted
            $t->unsignedBigInteger('voided_by')->nullable();
            $t->string('void_reason', 200)->nullable();
            $t->timestamp('created_at')->useCurrent();
            $t->index(['rider_group_id', 'received_at'], 'gr_group_idx');
            $t->index(['rider_id', 'voided_at'], 'gr_rider_idx');
            $t->foreign('rider_group_id', 'gr_group_fk')->references('id')->on("{$db}.rider_groups");
            $t->foreign('rider_id', 'gr_rider_fk')->references('id')->on("{$db}.riders");
        });
    }

    public function down(): void
    {
        $db = $this->db();
        Schema::dropIfExists("{$db}.group_remittances");
        Schema::dropIfExists("{$db}.group_shares");
        Schema::table("{$db}.rider_groups", fn (Blueprint $t) => $t->dropColumn(['share_type', 'share_value']));
    }
};
