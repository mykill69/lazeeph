<?php

use App\Models\Rider;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

/**
 * Licence numbers (riders, drivers, driver applications) are now encrypted in the database. Riders also get
 * id_number_hash, a keyed fingerprint, so "one licence, one account" can be checked without decrypting.
 */
return new class extends Migration
{
    private function targets(): array
    {
        return [
            [config('database.domains.pasugo').'.riders', 'id_number'],
            [config('database.domains.rides').'.drivers', 'license_no'],
            [config('database.domains.rides').'.driver_applications', 'license_no'],
        ];
    }

    public function up(): void
    {
        $riders = config('database.domains.pasugo').'.riders';
        foreach ($this->targets() as [$table, $col]) DB::statement("ALTER TABLE $table MODIFY `$col` TEXT NOT NULL");
        DB::statement("ALTER TABLE $riders ADD COLUMN id_number_hash CHAR(64) NULL AFTER id_number, ADD INDEX riders_id_number_hash_index (id_number_hash)");
        foreach ($this->targets() as [$table, $col]) {
            DB::table($table)->select('id', $col)->orderBy('id')->chunkById(500, function ($rows) use ($table, $col, $riders) {
                foreach ($rows as $r) {
                    $plain = $r->$col;
                    if ($plain === null || $plain === '') continue;
                    try { $plain = Crypt::decryptString($plain); } catch (\Throwable) { /* still plain text */ }
                    $set = [$col => Crypt::encryptString($plain)];
                    if ($table === $riders) $set['id_number_hash'] = Rider::idHash($plain);
                    DB::table($table)->where('id', $r->id)->update($set);
                }
            });
        }
    }

    public function down(): void
    {
        $riders = config('database.domains.pasugo').'.riders';
        foreach ($this->targets() as [$table, $col]) {
            DB::table($table)->select('id', $col)->orderBy('id')->chunkById(500, function ($rows) use ($table, $col) {
                foreach ($rows as $r) {
                    try { DB::table($table)->where('id', $r->id)->update([$col => Crypt::decryptString($r->$col)]); } catch (\Throwable) {}
                }
            });
        }
        DB::statement("ALTER TABLE $riders DROP INDEX riders_id_number_hash_index, DROP COLUMN id_number_hash");
        DB::statement("ALTER TABLE $riders MODIFY id_number VARCHAR(60) NOT NULL");
        foreach (array_slice($this->targets(), 1) as [$table, $col]) DB::statement("ALTER TABLE $table MODIFY `$col` VARCHAR(40) NOT NULL");
    }
};
