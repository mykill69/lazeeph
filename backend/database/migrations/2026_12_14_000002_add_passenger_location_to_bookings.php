<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// The passenger's live position while they wait, so the accepted driver can find them.
// Only the latest point is kept (no trail), and it is shown to the driver only until the trip starts.
return new class extends Migration
{
    public function up()
    {
        Schema::table('bookings', function (Blueprint $t) {
            $t->decimal('passenger_lat', 10, 7)->nullable()->after('dest_address');
            $t->decimal('passenger_lng', 10, 7)->nullable()->after('passenger_lat');
            $t->unsignedSmallInteger('passenger_accuracy_m')->nullable()->after('passenger_lng');
            $t->timestamp('passenger_location_at')->nullable()->after('passenger_accuracy_m');
        });
    }

    public function down()
    {
        Schema::table('bookings', function (Blueprint $t) {
            $t->dropColumn(['passenger_lat', 'passenger_lng', 'passenger_accuracy_m', 'passenger_location_at']);
        });
    }
};
