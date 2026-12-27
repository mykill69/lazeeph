<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Motorcycle and tricycle riders sign up with their driver's licence and the vehicle's OR/CR.
 * The licence number is checked against the LTO format, and the licence and registration must not be expired.
 * The OR and CR photos are stored encrypted like the other documents.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table(config('database.domains.pasugo').'.riders', function (Blueprint $t) {
            $t->string('licence_class', 20)->nullable()->after('id_photo_path');      // professional | non_professional
            $t->date('licence_expires_on')->nullable()->after('licence_class');
            $t->string('or_photo_path')->nullable()->after('licence_expires_on');
            $t->string('cr_photo_path')->nullable()->after('or_photo_path');
            $t->date('registration_expires_on')->nullable()->after('cr_photo_path');
        });
    }

    public function down(): void
    {
        Schema::table(config('database.domains.pasugo').'.riders', fn (Blueprint $t) => $t->dropColumn(['licence_class', 'licence_expires_on', 'or_photo_path', 'cr_photo_path', 'registration_expires_on']));
    }
};
