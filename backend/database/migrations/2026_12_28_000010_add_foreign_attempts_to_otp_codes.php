<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Wrong guesses from a network other than the one that asked for the code are counted apart (OtpService::verify). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('otp_codes', fn (Blueprint $t) => $t->unsignedTinyInteger('foreign_attempts')->default(0)->after('attempts'));
    }

    public function down(): void
    {
        Schema::table('otp_codes', fn (Blueprint $t) => $t->dropColumn('foreign_attempts'));
    }
};
