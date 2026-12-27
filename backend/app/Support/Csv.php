<?php

namespace App\Support;

/** CSV exports opened in Excel or Sheets: a cell starting with = + - @ (or a tab / line break) could run as a formula. */
class Csv
{
    public static function safe(mixed $v): mixed
    {
        return is_string($v) && preg_match('/^[=+\-@\t\r]/', $v) ? "'".$v : $v;
    }

    public static function row(array $values): array
    {
        return array_map([self::class, 'safe'], $values);
    }
}
