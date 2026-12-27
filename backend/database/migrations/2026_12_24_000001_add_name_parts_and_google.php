<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
| Names in parts (first, optional middle initial, last) so they can be checked one by one, and an optional
| Google sign-in for passengers. users.name stays as the display name ("Liza M. Ramos") used everywhere else.
| Google never replaces the mobile number: a Google account is linked to a phone that was verified by OTP.
*/
return new class extends Migration
{
    public function up()
    {
        Schema::table('users', function (Blueprint $t) {
            $t->string('first_name', 40)->nullable()->after('name');
            $t->string('middle_initial', 1)->nullable()->after('first_name');
            $t->string('last_name', 40)->nullable()->after('middle_initial');
            $t->string('google_sub', 64)->nullable()->unique()->after('email'); // Google's stable account id
            $t->dateTime('google_linked_at')->nullable()->after('google_sub');
        });
        // Existing names: the last word is the last name, the rest the first name.
        DB::table('users')->whereNotNull('name')->where('name', '!=', '')->orderBy('id')->chunkById(500, function ($rows) {
            foreach ($rows as $u) {
                $parts = preg_split('/\s+/', trim($u->name));
                if (count($parts) < 2) continue;
                $last = array_pop($parts);
                DB::table('users')->where('id', $u->id)->update(['first_name' => mb_substr(implode(' ', $parts), 0, 40), 'last_name' => mb_substr($last, 0, 40)]);
            }
        });
    }

    public function down()
    {
        Schema::table('users', function (Blueprint $t) {
            $t->dropUnique(['google_sub']);
            $t->dropColumn(['first_name', 'middle_initial', 'last_name', 'google_sub', 'google_linked_at']);
        });
    }
};
