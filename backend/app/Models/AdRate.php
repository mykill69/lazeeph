<?php

namespace App\Models;

use Carbon\Carbon;
use Illuminate\Database\Eloquent\Model;

/** One line of a city's ad rate card: price per day, week and month for an advertiser type on a placement. */
class AdRate extends Model
{
    public const TYPES = [
        'kaon_store' => 'Store on LazeePH',
        'local_business' => 'Local business',
        'brand' => 'National brand or chain',
        'rider_group' => 'Rider group',
        'government' => 'Government or public service',
    ];
    public const PLACEMENTS = ['all' => 'Home + Kaon', 'home' => 'Home only', 'food' => 'Kaon only'];

    protected $guarded = ['id'];
    protected $casts = ['per_day' => 'float', 'per_week' => 'float', 'per_month' => 'float'];

    /**
     * Price a run: whole months first (30 days), then whole weeks, then days, and never more than
     * the next bigger unit would cost. No end date = one month.
     *
     * @return array{days:int, amount:float, breakdown:string, rate:?array}
     */
    public static function quote(int $cityId, string $type, string $placement, ?string $start, ?string $end): array
    {
        $rate = static::where(['city_id' => $cityId, 'advertiser_type' => $type, 'placement' => $placement])->first();
        $from = $start ? Carbon::parse($start)->startOfDay() : today();
        $days = $end ? max(1, $from->diffInDays(Carbon::parse($end)->startOfDay(), false) + 1) : 30;
        if (! $rate) return ['days' => $days, 'amount' => 0.0, 'breakdown' => 'No rate set for this advertiser type and placement.', 'rate' => null];

        $months = intdiv($days, 30); $rest = $days % 30;
        $weeks = intdiv($rest, 7); $d = $rest % 7;
        $dayPart = min($d * $rate->per_day, $rate->per_week ?: PHP_FLOAT_MAX);
        $weekPart = min($weeks * $rate->per_week + $dayPart, $rate->per_month ?: PHP_FLOAT_MAX);
        $amount = round($months * $rate->per_month + $weekPart, 2);
        $parts = array_filter([$months ? "$months mo" : null, $weeks ? "$weeks wk" : null, $d ? "$d day".($d > 1 ? 's' : '') : null]);
        return ['days' => $days, 'amount' => $amount, 'breakdown' => implode(' + ', $parts) ?: '1 day',
            'rate' => $rate->only(['per_day', 'per_week', 'per_month'])];
    }
}
