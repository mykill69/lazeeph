<?php

namespace App\Models;

use Illuminate\Support\Str;

/**
 * The model's table lives in its service's own database (config database.domains):
 * rides, pasugo or food. The table is named database.table, so queries still run on the
 * main connection: joins and transactions across services keep working on one server.
 *
 * A model using this declares: protected const DOMAIN = 'rides' | 'pasugo' | 'food';
 */
trait InDomain
{
    public function getTable()
    {
        $table = $this->table ?? Str::snake(Str::pluralStudly(class_basename($this)));
        return str_contains($table, '.') ? $table : self::domainTable($table, static::DOMAIN);
    }

    /** "trike_food.food_orders": for raw queries (DB::table, joins, validation rules). */
    public static function domainTable(string $table, ?string $domain = null): string
    {
        return config('database.domains.'.($domain ?? static::DOMAIN)).'.'.$table;
    }
}
