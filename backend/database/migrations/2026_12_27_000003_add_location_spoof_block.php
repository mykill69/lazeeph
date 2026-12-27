<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Anti-spoofing (LocationGuard): a driver or rider caught faking GPS again and again is kept offline until this time. */
return new class extends Migration
{
    private function tables(): array
    {
        return [config('database.domains.rides').'.drivers', config('database.domains.pasugo').'.riders'];
    }

    public function up(): void
    {
        foreach ($this->tables() as $t) {
            Schema::table($t, fn (Blueprint $b) => $b->dateTime('spoof_blocked_until')->nullable()->after('location_at'));
        }
    }

    public function down(): void
    {
        foreach ($this->tables() as $t) {
            Schema::table($t, fn (Blueprint $b) => $b->dropColumn('spoof_blocked_until'));
        }
    }
};
