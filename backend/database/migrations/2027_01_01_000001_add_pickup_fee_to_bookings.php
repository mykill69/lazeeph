<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Extra pickup fee: a driver far from the pickup may ask the passenger for a little more before accepting.
 * pickup_fee_asked is the driver's request; pickup_fee is set only when the passenger agrees.
 * The archived trip keeps the agreed fee too.
 */
return new class extends Migration
{
    private function bookings(): string
    {
        return config('database.domains.rides').'.bookings';
    }

    public function up(): void
    {
        Schema::table($this->bookings(), function (Blueprint $t) {
            $t->decimal('pickup_fee_asked', 8, 2)->nullable()->after('pool_discount');
            $t->unsignedInteger('pickup_fee_distance_m')->nullable()->after('pickup_fee_asked');
            $t->decimal('pickup_fee', 8, 2)->nullable()->after('pickup_fee_distance_m');
        });
        Schema::connection('transactions')->table('trips', function (Blueprint $t) {
            $t->decimal('pickup_fee', 8, 2)->nullable()->after('fare_estimate');
        });
    }

    public function down(): void
    {
        Schema::table($this->bookings(), fn (Blueprint $t) => $t->dropColumn(['pickup_fee_asked', 'pickup_fee_distance_m', 'pickup_fee']));
        Schema::connection('transactions')->table('trips', fn (Blueprint $t) => $t->dropColumn('pickup_fee'));
    }
};
