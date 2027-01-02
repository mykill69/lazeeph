<?php

namespace App\Http\Controllers\Api;

use App\Models\Ad;
use App\Models\City;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/** Sponsored cards in the passenger app, with simple daily impression / click counts. */
class AdController extends Controller
{
    public function index(Request $request)
    {
        $d = $request->validate(['city' => 'nullable|string|max:60', 'placement' => 'required|in:home,food']);
        $city = City::where('slug', $d['city'] ?? config('trike.default_city'))->where('active', true)->first();
        if (! $city || ! $city->setting('ads_enabled')) return ['ads' => []];
        // Every home and food screen asks for these: one read per city and placement a minute (Ad clears it on a change).
        return ['ads' => \Illuminate\Support\Facades\Cache::remember(Ad::liveKey($city->id, $d['placement']), 60,
            fn () => Ad::live($city->id, $d['placement'])->orderByDesc('weight')->orderByDesc('id')->limit(6)->get()->map->publicView()->values()->all())];
    }

    /** One row per ad per day; impressions are counted once per app session by the client. */
    public function event(Request $request, Ad $ad)
    {
        $type = $request->validate(['type' => 'required|in:impression,click'])['type'];
        if (! $ad->active || $ad->review_status !== 'approved') return response()->noContent(); // only ads that can really be shown
        $col = $type === 'click' ? 'clicks' : 'impressions';
        // At city scale every view of a popular ad would update the same row. With an atomic cache (Redis or Memcached)
        // the counts are added up in memory and written once a minute by trike:flush-ad-stats instead.
        if (\App\Console\Commands\FlushAdStats::buffered()) {
            \Illuminate\Support\Facades\Cache::increment(\App\Console\Commands\FlushAdStats::key($ad->id, today()->toDateString(), $col));
            \Illuminate\Support\Facades\Cache::put('adstats:active:'.$ad->id, true, now()->addDays(2));
            return response()->noContent();
        }
        DB::table('ad_stats')->upsert([['ad_id' => $ad->id, 'date' => today()->toDateString(), $col => 1]], ['ad_id', 'date'], [$col => DB::raw("{$col} + 1")]);
        return response()->noContent();
    }

    /** Store covers, menu photos and ad images (random file names, no listing). */
    public function media(string $file)
    {
        return \App\Support\Media::response($file);
    }
}
