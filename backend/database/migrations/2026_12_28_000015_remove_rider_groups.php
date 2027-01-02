<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Rider groups are gone: every rider is freelance, reviewed by LazeePH staff, and billed on their own.
 * Group in-charges become passengers (signed out). Group income tables, the rider_group_id columns and
 * rider_groups itself are dropped. down() only puts back empty nullable columns; the data is in the
 * backup taken before this ran (storage/app/backups/before-remove-groups-2026-12-28.sql).
 */
return new class extends Migration
{
    public function up(): void
    {
        $pasugo = config('database.domains.pasugo');
        $food = config('database.domains.food');

        $admins = DB::table('users')->where('role', 'group_admin')->pluck('id');
        if ($admins->isNotEmpty()) {
            DB::table('personal_access_tokens')->where('tokenable_type', 'App\\Models\\User')->whereIn('tokenable_id', $admins)->delete();
            DB::table('users')->whereIn('id', $admins)->update(['role' => 'passenger']);
        }

        // Group-funded promos (and vouchers from them) have no owner any more: switch them off.
        if ($this->hasColumn("{$food}.promos")) {
            DB::table("{$food}.promos")->whereNotNull('rider_group_id')->where('kind', '!=', 'platform')->update(['active' => false]);
        }

        Schema::dropIfExists("{$pasugo}.group_shares");
        Schema::dropIfExists("{$pasugo}.group_remittances");

        // [table, foreign key, index] - the names the earlier migrations created.
        $columns = [
            ["{$pasugo}.riders", 'riders_rider_group_id_foreign', null],
            ["{$pasugo}.pasugo_orders", null, 'food_orders_rider_group_id_index'],
            ["{$food}.food_orders", null, 'food_orders_rider_group_id_index'],
            ["{$food}.promos", null, 'promos_rider_group_id_active_index'],
            ['users', null, 'users_rider_group_id_index'],
            ['ledger_entries', null, 'ledger_entries_rider_group_id_earned_at_index'],
        ];
        foreach ($columns as [$table, $fk, $index]) {
            if (! $this->hasColumn($table)) continue;
            if ($fk && $this->hasForeignKey($table, $fk)) Schema::table($table, fn (Blueprint $t) => $t->dropForeign($fk));
            if ($index && $this->hasIndex($table, $index)) Schema::table($table, fn (Blueprint $t) => $t->dropIndex($index));
            Schema::table($table, fn (Blueprint $t) => $t->dropColumn('rider_group_id'));
        }

        Schema::dropIfExists("{$pasugo}.rider_groups");
    }

    public function down(): void
    {
        $pasugo = config('database.domains.pasugo');
        $food = config('database.domains.food');
        // Empty columns only. To get the groups and their data back, restore the backup.
        foreach (["{$pasugo}.riders", "{$pasugo}.pasugo_orders", "{$food}.food_orders", "{$food}.promos", 'users', 'ledger_entries'] as $table) {
            if (! $this->hasColumn($table)) {
                Schema::table($table, fn (Blueprint $t) => $t->unsignedBigInteger('rider_group_id')->nullable()->index());
            }
        }
    }

    private function split(string $table): array
    {
        return str_contains($table, '.') ? explode('.', $table, 2) : [DB::getDatabaseName(), $table];
    }

    private function hasColumn(string $table): bool
    {
        [$db, $t] = $this->split($table);
        return DB::table('information_schema.columns')->where(['table_schema' => $db, 'table_name' => $t, 'column_name' => 'rider_group_id'])->exists();
    }

    private function hasForeignKey(string $table, string $name): bool
    {
        [$db, $t] = $this->split($table);
        return DB::table('information_schema.table_constraints')->where(['table_schema' => $db, 'table_name' => $t,
            'constraint_name' => $name, 'constraint_type' => 'FOREIGN KEY'])->exists();
    }

    private function hasIndex(string $table, string $name): bool
    {
        [$db, $t] = $this->split($table);
        return DB::table('information_schema.statistics')->where(['table_schema' => $db, 'table_name' => $t, 'index_name' => $name])->exists();
    }
};
