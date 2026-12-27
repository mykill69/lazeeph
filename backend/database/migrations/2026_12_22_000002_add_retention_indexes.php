<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Indexes so the nightly clean-up (trike:prune) deletes old rows by date without scanning whole tables. */
return new class extends Migration
{
    public function up()
    {
        Schema::table('app_notifications', fn (Blueprint $t) => $t->index('created_at'));
        Schema::table('personal_access_tokens', fn (Blueprint $t) => $t->index('expires_at'));
        Schema::connection('audit')->table('booking_status_logs', fn (Blueprint $t) => $t->index('created_at'));
    }

    public function down()
    {
        Schema::table('app_notifications', fn (Blueprint $t) => $t->dropIndex(['created_at']));
        Schema::table('personal_access_tokens', fn (Blueprint $t) => $t->dropIndex(['expires_at']));
        Schema::connection('audit')->table('booking_status_logs', fn (Blueprint $t) => $t->dropIndex(['created_at']));
    }
};
