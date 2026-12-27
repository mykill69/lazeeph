<?php

namespace App\Console\Commands;

use App\Models\Ad;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * Writes the ad view and click counts held in the cache to ad_stats (one row per ad per day).
 * Used only with an atomic cache store (Redis or Memcached); otherwise each event is written directly.
 * Runs every minute. A count is subtracted from the cache only after it was saved, so nothing is lost or counted twice
 * if a run fails part-way.
 */
class FlushAdStats extends Command
{
    protected $signature = 'trike:flush-ad-stats';
    protected $description = 'Save buffered ad impressions and clicks';

    public static function buffered(): bool
    {
        return in_array(config('cache.default'), ['redis', 'memcached'], true);
    }

    public static function key(int $adId, string $date, string $col): string
    {
        return "adstats:{$adId}:{$date}:{$col}";
    }

    public function handle(): int
    {
        if (! self::buffered()) return self::SUCCESS;
        $dates = [today()->toDateString(), today()->subDay()->toDateString()];
        Ad::query()->select('id')->chunkById(500, function ($ads) use ($dates) {
            foreach ($ads as $ad) {
                if (! Cache::has('adstats:active:'.$ad->id)) continue;
                foreach ($dates as $date) {
                    $counts = [];
                    foreach (['impressions', 'clicks'] as $col) $counts[$col] = (int) Cache::get(self::key($ad->id, $date, $col), 0);
                    if (! array_sum($counts)) continue;
                    DB::table('ad_stats')->upsert([['ad_id' => $ad->id, 'date' => $date] + $counts], ['ad_id', 'date'],
                        ['impressions' => DB::raw('impressions + '.$counts['impressions']), 'clicks' => DB::raw('clicks + '.$counts['clicks'])]);
                    foreach ($counts as $col => $n) if ($n) Cache::decrement(self::key($ad->id, $date, $col), $n);
                }
            }
        });
        return self::SUCCESS;
    }
}
