<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Where a CTRAMO officer / responder is posted, and whether they are on duty right now.
return new class extends Migration
{
    public function up()
    {
        Schema::table('users', function (Blueprint $t) {
            $t->string('badge_no', 30)->nullable()->after('email');
            $t->string('post_name', 80)->nullable()->after('saved_places');          // e.g. "Public market terminal"
            $t->foreignId('post_barangay_id')->nullable()->after('post_name')->constrained('barangays')->nullOnDelete();
            $t->decimal('post_lat', 10, 7)->nullable()->after('post_barangay_id');
            $t->decimal('post_lng', 10, 7)->nullable()->after('post_lat');
            $t->string('shift', 40)->nullable()->after('post_lng');                  // e.g. "06:00–14:00"
            $t->boolean('on_duty')->default(false)->after('shift');
            $t->timestamp('duty_changed_at')->nullable()->after('on_duty');
        });
    }

    public function down()
    {
        Schema::table('users', function (Blueprint $t) {
            $t->dropConstrainedForeignId('post_barangay_id');
            $t->dropColumn(['badge_no', 'post_name', 'post_lat', 'post_lng', 'shift', 'on_duty', 'duty_changed_at']);
        });
    }
};
