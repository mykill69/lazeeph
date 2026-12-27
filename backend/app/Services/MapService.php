<?php

namespace App\Services;

use App\Support\CircuitBreaker;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * Routing (OSRM-compatible) and geocoding (Nominatim-compatible), behind config so providers can be swapped.
 * Results are cached; public demo servers have strict usage policies and are for development only.
 */
class MapService
{
    public function route(float $fromLat, float $fromLng, float $toLat, float $toLng): array
    {
        $key = sprintf('route:%.5f,%.5f:%.5f,%.5f', $fromLat, $fromLng, $toLat, $toLng);
        if ($hit = Cache::get($key)) return $hit;
        // Real road route through the circuit breaker. When the routing server is down or slow, a straight-line
        // estimate answers at once and is NOT cached, so the real route is fetched again once the server is back.
        $route = CircuitBreaker::call('maps.route', function () use ($fromLat, $fromLng, $toLat, $toLng) {
            $url = sprintf('%s/route/v1/%s/%F,%F;%F,%F', rtrim(config('trike.maps.routing_url'), '/'),
                config('trike.maps.routing_profile'), $fromLng, $fromLat, $toLng, $toLat);
            $r = Http::timeout(6)->withHeaders(['User-Agent' => config('trike.maps.user_agent')])
                ->get($url, ['overview' => 'full', 'geometries' => 'geojson'])->throw()->json('routes.0');
            if (! $r) return null; // no road between the points: an answer, not an outage
            return ['distance_m' => (int) round($r['distance']), 'duration_s' => (int) round($r['duration']), 'geometry' => $r['geometry'], 'approximate' => false];
        }, fn () => null);
        if (! $route) return $this->approximate($fromLat, $fromLng, $toLat, $toLng);
        Cache::put($key, $route, now()->addMinutes(config('trike.maps.cache_minutes')));
        return $route;
    }

    public function approximate(float $fromLat, float $fromLng, float $toLat, float $toLng): array
    {
        $meters = self::haversine($fromLat, $fromLng, $toLat, $toLng) * config('trike.maps.fallback_road_factor');
        return [
            'distance_m' => (int) round($meters),
            'duration_s' => (int) round($meters / (config('trike.maps.fallback_speed_kmh') * 1000 / 3600)),
            'geometry' => ['type' => 'LineString', 'coordinates' => [[$fromLng, $fromLat], [$toLng, $toLat]]],
            'approximate' => true,
        ];
    }

    public function search(string $query, float $lat, float $lng): array
    {
        $key = 'geo:'.md5(mb_strtolower(trim($query)).sprintf('%.2f,%.2f', $lat, $lng));

        if ($hit = Cache::get($key)) return $hit;   // only results are cached: a "nothing found" is asked again next time
        $d = 0.15; // ~16 km around the city
        // Photon first: it finds places from part of a name or with a typo, nearest the city first.
        $found = CircuitBreaker::call('maps.search', function () use ($query, $lat, $lng, $d) {
            $rows = Http::timeout(6)->withHeaders(['User-Agent' => config('trike.maps.user_agent')])
                ->get(rtrim(config('trike.maps.search_url'), '/').'/api/', [
                    'q' => $query, 'lat' => $lat, 'lon' => $lng, 'limit' => 8,
                    'bbox' => implode(',', [$lng - $d, $lat - $d, $lng + $d, $lat + $d]),
                ])->throw()->json('features') ?? [];
            return collect($rows)->map(function ($f) {
                $p = $f['properties'] ?? [];
                $name = $p['name'] ?? trim(($p['housenumber'] ?? '').' '.($p['street'] ?? ''));
                $where = collect([$p['street'] ?? null, $p['district'] ?? $p['locality'] ?? null, $p['city'] ?? $p['county'] ?? null, $p['state'] ?? null])
                    ->filter()->reject(fn ($v) => $v === $name)->unique()->implode(', ');
                return ['name' => $name ?: $where, 'address' => $where ? "$name, $where" : $name,
                    'lat' => (float) ($f['geometry']['coordinates'][1] ?? 0), 'lng' => (float) ($f['geometry']['coordinates'][0] ?? 0)];
            })->filter(fn ($r) => $r['name'] && $r['lat'] && $r['lng'])->values()->all();
        }, fn () => null);
        if ($found) {
            Cache::put($key, $found, now()->addMinutes(config('trike.maps.cache_minutes')));
            return $found;
        }
        // Backup: Nominatim (exact words). Both down: no suggestions (the passenger can still drop a pin), and nothing cached.
        $found = CircuitBreaker::call('maps.geocode', function () use ($query, $lat, $lng, $d) {
            $rows = Http::timeout(6)->withHeaders(['User-Agent' => config('trike.maps.user_agent')])
                ->get(rtrim(config('trike.maps.geocoder_url'), '/').'/search', [
                    'q' => $query, 'format' => 'jsonv2', 'limit' => 8, 'countrycodes' => 'ph',
                    'viewbox' => implode(',', [$lng - $d, $lat + $d, $lng + $d, $lat - $d]), 'bounded' => 1,
                ])->throw()->json() ?? [];
            return collect($rows)->map(fn ($r) => [
                'name' => $r['name'] ?: strtok($r['display_name'], ','),
                'address' => $r['display_name'],
                'lat' => (float) $r['lat'],
                'lng' => (float) $r['lon'],
            ])->values()->all();
        }, fn () => null);
        // Local words the map doesn't use: try once more in English.
        if (! $found && ($en = $this->english($query)) !== null) return $this->search($en, $lat, $lng);
        if (! $found) return [];
        Cache::put($key, $found, now()->addMinutes(config('trike.maps.cache_minutes')));
        return $found;
    }

    private const WORDS = ['merkado' => 'market', 'palengke' => 'market', 'tindahan' => 'store', 'botika' => 'pharmacy', 'parmasya' => 'pharmacy',
        'ospital' => 'hospital', 'simbahan' => 'church', 'eskwelahan' => 'school', 'paaralan' => 'school', 'munisipyo' => 'city hall',
        'kapitolyo' => 'capitol', 'terminal' => 'terminal', 'panaderya' => 'bakery', 'kainan' => 'restaurant', 'bangko' => 'bank'];

    /** The query with local words in English, or null when nothing changes. */
    private function english(string $q): ?string
    {
        $en = preg_replace_callback('/\p{L}+/u', fn ($m) => self::WORDS[mb_strtolower($m[0])] ?? $m[0], $q);
        return $en !== $q ? $en : null;
    }

    public function reverse(float $lat, float $lng): ?string
    {
        $key = sprintf('rev:%.4f,%.4f', $lat, $lng);
        if ($hit = Cache::get($key)) return $hit;
        $name = CircuitBreaker::call('maps.geocode', function () use ($lat, $lng) {
            $res = Http::timeout(5)->withHeaders(['User-Agent' => config('trike.maps.user_agent')])
                ->get(rtrim(config('trike.maps.geocoder_url'), '/').'/reverse', [
                    'lat' => $lat, 'lon' => $lng, 'format' => 'jsonv2', 'zoom' => 17,
                ])->throw();
            $a = $res->json('address') ?? [];
            $parts = array_filter([$a['road'] ?? null, $a['suburb'] ?? $a['village'] ?? $a['neighbourhood'] ?? null]);
            return $parts ? implode(', ', $parts) : ($res->json('display_name') ? strtok($res->json('display_name'), ',') : null);
        }, fn () => null);
        if ($name) Cache::put($key, $name, now()->addMinutes(config('trike.maps.cache_minutes')));
        return $name;
    }

    public static function haversine(float $lat1, float $lng1, float $lat2, float $lng2): float
    {
        $r = 6371000;
        $dLat = deg2rad($lat2 - $lat1);
        $dLng = deg2rad($lng2 - $lng1);
        $a = sin($dLat / 2) ** 2 + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLng / 2) ** 2;
        return 2 * $r * asin(min(1, sqrt($a)));
    }
}
