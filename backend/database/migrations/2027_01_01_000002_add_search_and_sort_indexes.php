<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Indexes for lists and reports that filter by city and sort or range by date:
 * - bookings, ratings: the console's trip and rating lists (one city, newest first);
 * - ledger_entries: income and billing totals over a date range, for one city or all;
 * - order_messages: the nightly prune deletes old chat by created_at.
 * Also drops drivers_available_idx, an exact copy of drivers_availability_idx that every location ping had to update.
 * Each step checks first, so a re-run (or a database that already has the index) is safe.
 */
return new class extends Migration
{
    /** [table, index name, columns] */
    private function indexes(): array
    {
        $rides = config('database.domains.rides');
        return [
            ["{$rides}.bookings", 'bookings_city_created_idx', ['city_id', 'created_at']],
            ["{$rides}.ratings", 'ratings_city_created_idx', ['city_id', 'created_at']],
            ['ledger_entries', 'ledger_city_earned_idx', ['city_id', 'earned_at']],
            ['ledger_entries', 'ledger_earned_idx', ['earned_at']],
            [config('database.domains.pasugo').'.order_messages', 'order_messages_created_idx', ['created_at']],
        ];
    }

    private function has(string $table, string $index): bool
    {
        [$schema, $name] = str_contains($table, '.') ? explode('.', $table, 2) : [DB::getDatabaseName(), $table];
        return DB::table('information_schema.statistics')->where('table_schema', $schema)->where('table_name', $name)
            ->where('index_name', $index)->exists();
    }

    public function up(): void
    {
        foreach ($this->indexes() as [$table, $name, $cols]) {
            if (! $this->has($table, $name)) Schema::table($table, fn (Blueprint $t) => $t->index($cols, $name));
        }
        $drivers = config('database.domains.rides').'.drivers';
        if ($this->has($drivers, 'drivers_available_idx') && $this->has($drivers, 'drivers_availability_idx')) {
            Schema::table($drivers, fn (Blueprint $t) => $t->dropIndex('drivers_available_idx'));
        }
    }

    public function down(): void
    {
        // The database may drop a one-column city_id index once a (city_id, ...) index covers it (always so for the
        // ledger's foreign key, which then refuses to lose its index): put those back before dropping ours.
        $covered = [['ledger_entries', 'ledger_entries_city_id_foreign'], [config('database.domains.rides').'.ratings', 'ratings_city_id_foreign']];
        foreach ($covered as [$table, $name]) {
            if (! $this->has($table, $name)) Schema::table($table, fn (Blueprint $t) => $t->index(['city_id'], $name));
        }
        foreach ($this->indexes() as [$table, $name]) {
            if ($this->has($table, $name)) Schema::table($table, fn (Blueprint $t) => $t->dropIndex($name));
        }
        // Put the copy back: the 2026_12_21 growth migration's down() drops it by name.
        $drivers = config('database.domains.rides').'.drivers';
        if (! $this->has($drivers, 'drivers_available_idx')) {
            Schema::table($drivers, fn (Blueprint $t) => $t->index(['city_id', 'is_online', 'status', 'location_at'], 'drivers_available_idx'));
        }
    }
};
