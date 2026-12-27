<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * A passenger's account shows "Verified" only after they confirm their email with Google.
 * A typed email stays unverified until then; a verified mobile number alone is not enough.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $t) {
            $t->dateTime('email_verified_at')->nullable()->after('email');
        });
        // Accounts already linked to Google have a Google-verified email.
        DB::table('users')->whereNotNull('google_sub')->whereNotNull('email')
            ->update(['email_verified_at' => DB::raw('COALESCE(google_linked_at, NOW())')]);
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $t) {
            $t->dropColumn('email_verified_at');
        });
    }
};
