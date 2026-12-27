<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Pabakal: the customer may send a request to one rider group only (until they open it to everyone). */
return new class extends Migration
{
    public function up()
    {
        Schema::table('food_orders', function (Blueprint $t) {
            $t->unsignedBigInteger('rider_group_id')->nullable()->after('rider_id')->index();
        });
    }

    public function down()
    {
        Schema::table('food_orders', function (Blueprint $t) {
            $t->dropColumn('rider_group_id');
        });
    }
};
