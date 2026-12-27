<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Data Privacy Act (RA 10173): proof of the rider's consent before their documents and face are processed.
 * Which notice they agreed to (version) and when. Face data of a deleted account keeps a purge date.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('face_checks', function (Blueprint $t) {
            $t->string('consent_version', 20)->nullable()->after('purpose');
            $t->dateTime('consented_at')->nullable()->after('consent_version');
            $t->dateTime('purge_after')->nullable()->after('completed_at');   // face data of a deleted account
        });
        Schema::table(config('database.domains.pasugo').'.riders', function (Blueprint $t) {
            $t->string('documents_consent_version', 20)->nullable()->after('registration_expires_on');
            $t->dateTime('documents_consented_at')->nullable()->after('documents_consent_version');
        });
    }

    public function down(): void
    {
        Schema::table('face_checks', fn (Blueprint $t) => $t->dropColumn(['consent_version', 'consented_at', 'purge_after']));
        Schema::table(config('database.domains.pasugo').'.riders', fn (Blueprint $t) => $t->dropColumn(['documents_consent_version', 'documents_consented_at']));
    }
};
