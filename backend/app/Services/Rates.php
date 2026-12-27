<?php

namespace App\Services;

use App\Models\City;
use App\Models\RateChange;

/**
 * LazeePH's charge rates at a given moment. The city's earnings settings hold the starting rates; every later change is
 * a RateChange row in force from its date. A job is charged the rate in force when it was taken, so a change never
 * touches jobs (or bills) from before it.
 */
class Rates
{
    public const FEES = ['store_commission_pct', 'job_fee', 'job_fee_pabakal', 'job_fee_padala'];

    /** @return array<string, float> the four fees in force at $at (default: now) */
    public static function at(City $city, $at = null): array
    {
        $at ??= now();
        $e = (array) $city->setting('earnings');
        $base = ['store_commission_pct' => (float) ($e['store_commission_pct'] ?? 0), 'job_fee' => (float) ($e['job_fee'] ?? 0)];
        $base['job_fee_pabakal'] = (float) ($e['job_fee_pabakal'] ?? $base['job_fee']);
        $base['job_fee_padala'] = (float) ($e['job_fee_padala'] ?? $base['job_fee']);
        $change = self::current($city, $at);
        return $change ? array_map('floatval', array_merge($base, array_intersect_key($change->rates, $base))) : $base;
    }

    public static function current(City $city, $at = null): ?RateChange
    {
        return RateChange::live()->where('city_id', $city->id)->where('effective_at', '<=', $at ?? now())
            ->orderByDesc('effective_at')->orderByDesc('id')->first();
    }

    /** The next change already approved for a later date, if any. */
    public static function next(City $city): ?RateChange
    {
        return RateChange::live()->where('city_id', $city->id)->where('effective_at', '>', now())->orderBy('effective_at')->orderBy('id')->first();
    }
}
