<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * LazeePH's cut rule for a Pabakal or Padala job (percent and cap), saved when the rider takes the job, so a rate
 * change on the dashboard never reaches a job already under way. Padala: the weight the sender gave (at most 10 kg),
 * shown to the rider. Both order tables share one shape.
 */
return new class extends Migration
{
    private function tables(): array
    {
        return [config('database.domains.food').'.food_orders', config('database.domains.pasugo').'.pasugo_orders'];
    }

    public function up(): void
    {
        foreach ($this->tables() as $table) {
            Schema::table($table, function (Blueprint $t) {
                $t->json('cut_rule')->nullable()->after('extra_store_fee');
                $t->decimal('parcel_kg', 5, 2)->nullable()->after('parcel_size');
            });
        }
    }

    public function down(): void
    {
        foreach ($this->tables() as $table) {
            Schema::table($table, fn (Blueprint $t) => $t->dropColumn(['cut_rule', 'parcel_kg']));
        }
    }
};
