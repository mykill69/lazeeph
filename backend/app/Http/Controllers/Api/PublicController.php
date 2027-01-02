<?php

namespace App\Http\Controllers\Api;

use App\Models\City;
use App\Models\Driver;
use App\Services\MapService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

class PublicController extends Controller
{
    /**
     * For the load balancer and uptime checks: 200 when this server can do its work, 503 when not
     * (the load balancer then stops sending traffic here). Says nothing private.
     */
    public function health(\Illuminate\Http\Request $request)
    {
        $checks = [];
        foreach (['mysql', 'transactions', 'audit'] as $conn) {
            try { \DB::connection($conn)->select('select 1'); $checks[$conn] = 'ok'; }
            catch (\Throwable $e) { $checks[$conn] = 'down'; }
        }
        // One database per service: each must be reachable.
        foreach (config('database.domains') as $service => $db) {
            try { \DB::select('select 1 from information_schema.schemata where schema_name = ?', [$db]) ?: throw new \RuntimeException('missing'); $checks[$service] = 'ok'; }
            catch (\Throwable $e) { $checks[$service] = 'down'; }
        }
        try { $k = 'health:'.gethostname(); \Cache::put($k, 1, 10); $cache = \Cache::get($k) === 1 ? 'ok' : 'down'; }
        catch (\Throwable $e) { $cache = 'down'; }
        $ok = ! in_array('down', $checks, true) && $cache === 'ok';
        // The public sees ok / degraded only; the details (database names, failing services) need HEALTH_KEY.
        $key = (string) config('trike.security.health_key');
        $details = app()->environment('local') || ($key !== '' && hash_equals($key, (string) $request->query('key')));
        if (! $details) return response()->json(['status' => $ok ? 'ok' : 'degraded', 'time' => now()->toIso8601String()], $ok ? 200 : 503)->header('Cache-Control', 'no-store');
        return response()->json([
            'status' => $ok ? 'ok' : 'degraded', 'databases' => $checks, 'cache' => $cache,
            // Outside services being skipped right now (maps, SMS, Google, push): the app keeps working on fallbacks.
            'circuits_open' => \App\Support\CircuitBreaker::openCircuits(['maps.route', 'maps.search', 'maps.geocode', 'sms', 'google', 'apple', 'webpush', 'fcm']),
            'time' => now()->toIso8601String(),
        ], $ok ? 200 : 503)->header('Cache-Control', 'no-store');
    }

    public function cities()
    {
        // Changes only when a city is added or switched on/off (ManagementController clears it).
        return \Cache::remember('public-cities', 300, fn () => City::where('active', true)->orderBy('name')->get(['id', 'slug', 'name', 'province'])->toArray());
    }

    public function config(Request $request)
    {
        // Every app asks for this when it opens: one database read per city per minute, the rest from the cache.
        $slug = (string) $request->query('city', config('trike.default_city'));
        if (! preg_match('/^[a-z0-9-]{1,40}$/', $slug)) abort(404);
        $data = \Cache::remember('public-config:'.$slug, 60, function () use ($slug) {
            $city = City::with('barangays')->where('slug', $slug)->where('active', true)->firstOrFail();
            return [
                // google_client_id is public by design (Google shows it in the browser); null hides the Google button.
                'platform' => ['name' => config('trike.platform_name'), 'env' => app()->environment(), 'google_client_id' => \App\Services\SocialIdToken::googleWebClientId(), 'apple_enabled' => (bool) \App\Services\SocialIdToken::audiences('apple'),
                    'support' => config('trike.support', [])],
                'city' => $city->publicConfig(),
            ];
        });
        return response()->json($data)->header('Cache-Control', 'public, max-age=60');
    }

    /** QR verification: live status from the backend; minimal public data. */
    public function verifyDriver(string $token)
    {
        $driver = Driver::with(['user', 'vehicle', 'city'])->where('verify_token', $token)->first();
        if (! $driver) {
            return response()->json(['valid' => false, 'message' => 'Unknown verification code. This is NOT a registered driver.'], 404);
        }
        $reasons = $driver->ineligibilityReasons();
        return [
            'valid' => $reasons === [],
            'status' => $driver->status,
            'status_label' => $reasons === [] ? 'Verified & authorized' : 'NOT currently authorized',
            'issues' => $reasons,
            'driver' => $driver->publicProfile(),
            'city' => ['name' => $driver->city->name, 'office' => $driver->city->office_short_name, 'office_phone' => $driver->city->office_phone],
            'accredited_at' => $driver->accredited_at?->toDateString(),
            'checked_at' => now()->toIso8601String(),
        ];
    }

    /**
     * Photo of an accredited driver (identity card, QR verification, the passenger's trip screen).
     * Looked up by the long random verify token, not the sequential driver code, so photos can't be collected by counting.
     */
    public function driverPhoto(string $token)
    {
        if (strlen($token) < 20) abort(404);
        $driver = Driver::where('verify_token', $token)->first();
        if (! $driver) abort(404);
        return \App\Support\SecureFile::response($driver->photo_path, 'private, max-age=300');
    }

    public function geocode(Request $request, MapService $maps)
    {
        $data = $request->validate(['q' => 'required|string|min:2|max:120', 'city' => 'nullable|string']);
        $city = City::where('slug', $data['city'] ?? config('trike.default_city'))->firstOrFail();
        try {
            return ['results' => $maps->search($data['q'], $city->map_center_lat, $city->map_center_lng)];
        } catch (\Throwable $e) {
            return response()->json(['results' => [], 'message' => 'Place search is temporarily unavailable. Tap the map to set the destination.'], 200);
        }
    }

    public function reverse(Request $request, MapService $maps)
    {
        $d = $request->validate(['lat' => 'required|numeric|between:-90,90', 'lng' => 'required|numeric|between:-180,180']);
        return ['address' => $maps->reverse((float) $d['lat'], (float) $d['lng'])];
    }

    public function route(Request $request, MapService $maps)
    {
        $d = $request->validate([
            'from_lat' => 'required|numeric|between:-90,90', 'from_lng' => 'required|numeric|between:-180,180',
            'to_lat' => 'required|numeric|between:-90,90', 'to_lng' => 'required|numeric|between:-180,180',
        ]);
        return $maps->route((float) $d['from_lat'], (float) $d['from_lng'], (float) $d['to_lat'], (float) $d['to_lng']);
    }
}
