<?php

namespace App\Console\Commands;

use Illuminate\Database\Console\WipeCommand as BaseWipe;
use Illuminate\Support\Facades\DB;

/**
 * db:wipe (and migrate:fresh, which calls it) also empties the service databases
 * (rides, pasugo, food), not only the main one. Runs only after Laravel's own production prompt.
 */
class WipeCommand extends BaseWipe
{
    protected function dropAllTables($database)
    {
        parent::dropAllTables($database);
        $conn = DB::connection($database);
        if ($conn->getDriverName() !== 'mysql' || $conn->getName() !== config('database.default')) return;
        $conn->statement('SET FOREIGN_KEY_CHECKS=0');
        foreach (config('database.domains') as $db) {
            foreach ($conn->select('SELECT table_name t FROM information_schema.tables WHERE table_schema = ?', [$db]) as $row) {
                $conn->statement("DROP TABLE IF EXISTS `{$db}`.`{$row->t}`");
            }
        }
        $conn->statement('SET FOREIGN_KEY_CHECKS=1');
    }
}
