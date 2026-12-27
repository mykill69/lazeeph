<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** A rider group's in-charge (role group_admin) belongs to one group and only ever sees that group's data. */
return new class extends Migration
{
    public function up()
    {
        Schema::table('users', function (Blueprint $t) {
            $t->unsignedBigInteger('rider_group_id')->nullable()->after('city_id')->index();
        });
    }

    public function down()
    {
        Schema::table('users', function (Blueprint $t) {
            $t->dropColumn('rider_group_id');
        });
    }
};
