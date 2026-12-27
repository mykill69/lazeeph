<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * One database per service (config database.domains):
 *   rides  - tricycle drivers, vehicles, bookings, trip chat, ratings, safety reports, SOS
 *   pasugo - rider groups, riders, Pabakal and Padala orders (new table pasugo_orders), delivery chat
 *   food   - stores, menus, food orders, promos, prescriptions
 * Users, sign-in, cities, notices, ads and billing stay in the main database.
 *
 * Tables are moved with RENAME TABLE (instant, no copying). Foreign keys that would cross from one
 * database to another are dropped, so each database stands on its own and can later move to its own
 * server; the app checks those links itself. Links inside one database keep their foreign keys.
 *
 * Needs a MySQL user allowed to CREATE DATABASE, or create the three databases first and grant the
 * app user full rights on them (docs/deployment-guide.md).
 *
 * After this migration, a new column on orders must be added to BOTH food_orders and pasugo_orders.
 */
return new class extends Migration
{
    private const MOVE = [
        'rides' => ['driver_applications', 'drivers', 'vehicles', 'bookings', 'messages', 'ratings', 'safety_reports', 'sos_incidents', 'sos_location_updates'],
        'pasugo' => ['rider_groups', 'riders', 'order_messages'],
        'food' => ['merchants', 'merchant_photos', 'menu_categories', 'menu_items', 'food_orders', 'food_order_items', 'promos', 'promo_redemptions', 'prescriptions'],
    ];
    /** Same database, but the order it points at may now be a Pasugo order. */
    private const ALSO_DROP = [['promo_redemptions', 'food_orders']];

    public function up(): void
    {
        $main = DB::getDatabaseName();
        $dbs = config('database.domains');
        foreach ($dbs as $db) DB::statement("CREATE DATABASE IF NOT EXISTS `{$db}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");

        $domainOf = fn (string $t) => collect(self::MOVE)->search(fn ($ts) => in_array($t, $ts, true)) ?: 'main';
        $fks = DB::select('SELECT DISTINCT constraint_name c, table_name t, referenced_table_name r FROM information_schema.key_column_usage
            WHERE table_schema = ? AND referenced_table_name IS NOT NULL', [$main]);
        foreach ($fks as $fk) {
            $cross = $domainOf($fk->t) !== $domainOf($fk->r) || in_array([$fk->t, $fk->r], self::ALSO_DROP, true);
            if ($cross) DB::statement("ALTER TABLE `{$main}`.`{$fk->t}` DROP FOREIGN KEY `{$fk->c}`");
        }

        // Pabakal and Padala get their own table, same columns; new ones are numbered from 1,000,000,000.
        DB::statement("CREATE TABLE `{$dbs['pasugo']}`.`pasugo_orders` LIKE `{$main}`.`food_orders`");
        DB::statement("INSERT INTO `{$dbs['pasugo']}`.`pasugo_orders` SELECT * FROM `{$main}`.`food_orders` WHERE `type` IN ('pabakal', 'padala')");
        DB::statement("DELETE FROM `{$main}`.`food_orders` WHERE `type` IN ('pabakal', 'padala')");
        DB::statement("ALTER TABLE `{$dbs['pasugo']}`.`pasugo_orders` AUTO_INCREMENT = 1000000000");

        $pairs = [];
        foreach (self::MOVE as $domain => $tables) {
            foreach ($tables as $t) $pairs[] = "`{$main}`.`{$t}` TO `{$dbs[$domain]}`.`{$t}`";
        }
        DB::statement('RENAME TABLE '.implode(', ', $pairs));
    }

    public function down(): void
    {
        $main = DB::getDatabaseName();
        $dbs = config('database.domains');
        $pairs = [];
        foreach (self::MOVE as $domain => $tables) {
            foreach ($tables as $t) $pairs[] = "`{$dbs[$domain]}`.`{$t}` TO `{$main}`.`{$t}`";
        }
        DB::statement('RENAME TABLE '.implode(', ', $pairs));
        DB::statement("INSERT INTO `{$main}`.`food_orders` SELECT * FROM `{$dbs['pasugo']}`.`pasugo_orders`");
        DB::statement("DROP TABLE `{$dbs['pasugo']}`.`pasugo_orders`");
        // The dropped cross-database foreign keys are not restored.
    }
};
