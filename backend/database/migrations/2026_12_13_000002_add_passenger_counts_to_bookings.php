<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// How many riders a booking is for; the fare is charged per head.
// "discounted" = students, senior citizens and PWDs (city fare.discount_pct off the regular rate).
return new class extends Migration
{
    public function up()
    {
        Schema::table('bookings', function (Blueprint $t) {
            $t->unsignedTinyInteger('passengers_regular')->default(1)->after('fare_estimate');
            $t->unsignedTinyInteger('passengers_discounted')->default(0)->after('passengers_regular');
        });
    }

    public function down()
    {
        Schema::table('bookings', function (Blueprint $t) {
            $t->dropColumn(['passengers_regular', 'passengers_discounted']);
        });
    }
};
