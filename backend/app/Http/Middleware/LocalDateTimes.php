<?php

namespace App\Http\Middleware;

use Illuminate\Foundation\Http\Middleware\TransformsRequest;
use Illuminate\Support\Carbon;

/**
 * The apps send times as ISO-8601 with a zone ("2027-01-02T02:00:00.000Z" from toISOString()). Laravel 9 stores a
 * Carbon's clock time as is, without moving it to the app's zone, so a UTC time would be saved 8 hours early (a ride
 * booked for 10:00 Manila saved as 02:00 and expired at once). Every such value is turned into the same moment in
 * Manila time ("2027-01-02 10:00:00") before any controller, validator or model sees it. Dates without a time
 * ("2027-01-02") and times without a zone are left alone.
 */
class LocalDateTimes extends TransformsRequest
{
    private const ISO_WITH_ZONE = '/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/';

    protected function transform($key, $value)
    {
        if (! is_string($value) || strlen($value) > 40 || ! preg_match(self::ISO_WITH_ZONE, $value)) return $value;
        try {
            return Carbon::parse($value)->setTimezone(config('app.timezone'))->format('Y-m-d H:i:s');
        } catch (\Throwable) {
            return $value;   // not a real date: the validator will say so
        }
    }
}
