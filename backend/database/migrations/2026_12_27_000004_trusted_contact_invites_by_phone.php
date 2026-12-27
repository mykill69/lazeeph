<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * A trusted-contact invite is kept by phone number, whether or not that number has a KLIK account yet. The inviter's
 * list then looks the same either way, so inviting can't be used to find out who uses KLIK. The person is linked
 * (contact_id) when they have, or later make, a passenger account.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('trusted_contacts', function (Blueprint $t) {
            $t->string('phone', 15)->nullable()->after('contact_id');
        });
        DB::statement('UPDATE trusted_contacts tc JOIN users u ON u.id = tc.contact_id SET tc.phone = u.phone');
        // No doctrine/dbal here: change the column with plain SQL (the foreign key stays).
        DB::statement('ALTER TABLE trusted_contacts MODIFY contact_id BIGINT UNSIGNED NULL');
        Schema::table('trusted_contacts', function (Blueprint $t) {
            $t->unique(['user_id', 'phone']);
            $t->index(['phone', 'contact_id']);
        });
    }

    public function down(): void
    {
        DB::table('trusted_contacts')->whereNull('contact_id')->delete();
        Schema::table('trusted_contacts', function (Blueprint $t) {
            $t->dropUnique(['user_id', 'phone']);
            $t->dropIndex(['phone', 'contact_id']);
            $t->dropColumn('phone');
        });
    }
};
