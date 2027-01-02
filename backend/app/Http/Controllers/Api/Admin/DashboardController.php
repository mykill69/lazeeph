<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\Controller;
use App\Http\Presenters\BookingView;
use App\Models\Booking;
use App\Models\City;
use App\Models\Driver;
use App\Models\DriverApplication;
use App\Models\SafetyReport;
use App\Models\SosIncident;
use Carbon\CarbonPeriod;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class DashboardController extends Controller
{
    private function city(Request $request): City
    {
        $user = $request->user();
        $id = $user->isSuperAdmin() ? ($request->integer('city_id') ?: $user->city_id) : $user->city_id;
        return $id ? City::findOrFail($id) : City::where('slug', config('trike.default_city'))->firstOrFail();
    }

    public function overview(Request $request)
    {
        $city = $this->city($request);
        $cid = $city->id;
        $drivers = Driver::where('city_id', $cid);
        $online = Driver::where('city_id', $cid)->where('is_online', true)
            ->where('location_at', '>=', now()->subSeconds($city->setting('location_stale_seconds')))->count();

        // 14-day series from the archived daily summaries (transaction DB).
        $from = today()->subDays(13);
        $rows = DB::connection('transactions')->table('daily_summaries')->where('city_id', $cid)
            ->where('day', '>=', $from->toDateString())->get()->keyBy(fn ($r) => (string) $r->day);
        $series = collect(CarbonPeriod::create($from, today()))->map(function ($day) use ($rows) {
            $r = $rows[$day->toDateString()] ?? null;
            return ['day' => $day->toDateString(), 'completed' => (int) ($r->completed ?? 0),
                'cancelled' => (int) (($r->cancelled ?? 0) + ($r->rejected ?? 0) + ($r->expired ?? 0))];
        })->values();

        $trips = DB::connection('transactions')->table('trips')->where('city_id', $cid);
        $ack = SosIncident::where('city_id', $cid)->whereNotNull('acknowledged_at')->where('created_at', '>=', now()->subDays(30))
            ->selectRaw('AVG(TIMESTAMPDIFF(SECOND, created_at, acknowledged_at)) ack')->value('ack');

        return [
            'city' => ['id' => $city->id, 'name' => $city->name, 'office' => $city->office_short_name],
            'stats' => [
                'drivers_total' => (clone $drivers)->count(),
                'drivers_approved' => (clone $drivers)->where('status', 'active')->count(),
                'drivers_suspended' => (clone $drivers)->whereIn('status', ['suspended', 'revoked'])->count(),
                'applications_pending' => DriverApplication::where('city_id', $cid)->whereIn('status', ['pending', 'needs_documents'])->count(),
                'drivers_online' => $online,
                'drivers_offline' => max(0, (clone $drivers)->where('status', 'active')->count() - $online),
                'bookings_active' => Booking::where('city_id', $cid)->active()->count(),
                'completed_today' => (clone $trips)->where('final_status', 'completed')->where('requested_at', '>=', today())->count(),
                'cancelled_today' => (clone $trips)->whereIn('final_status', ['cancelled', 'rejected', 'expired'])->where('requested_at', '>=', today())->count(),
                'completed_week' => (clone $trips)->where('final_status', 'completed')->where('requested_at', '>=', now()->startOfWeek())->count(),
                'completed_month' => (clone $trips)->where('final_status', 'completed')->where('requested_at', '>=', now()->startOfMonth())->count(),
                'sos_active' => SosIncident::where('city_id', $cid)->whereIn('status', SosIncident::OPEN)->count(),
                'sos_avg_ack_seconds' => $ack ? (int) $ack : null,
                'expiring_permits' => Driver::where('city_id', $cid)->where('status', 'active')
                    ->where(fn ($q) => $q->where('license_expiry', '<=', today()->addDays(30))->orWhere('franchise_expiry', '<=', today()->addDays(30)))->count(),
                'open_reports' => SafetyReport::where('city_id', $cid)->where('status', 'open')->count(),
            ],
            'series' => $series,
            'top_drivers' => Driver::with(['user', 'vehicle'])->where('city_id', $cid)->where('status', 'active')
                ->where('rating_count', '>', 0)->orderByDesc('rating_avg')->orderByDesc('trips_count')->limit(5)->get()
                ->map(fn ($d) => ['id' => $d->id, 'driver_code' => $d->driver_code, 'name' => $d->user->name,
                    'plate_no' => $d->vehicle?->plate_no, 'rating_avg' => round($d->rating_avg, 2),
                    'rating_count' => $d->rating_count, 'trips_count' => $d->trips_count]),
            'recent_sos' => SosIncident::where('city_id', $cid)->latest()->limit(5)->get()
                ->map(fn ($s) => $s->only(['id', 'reference', 'status', 'plate_no', 'driver_code']) + [
                    'created_at' => $s->created_at->toIso8601String(), 'passenger_cancelled' => (bool) $s->passenger_cancelled_at]),
        ];
    }

    /** Live map payload, polled every few seconds by the dashboard. */
    public function live(Request $request)
    {
        $city = $this->city($request);
        $stale = $city->setting('location_stale_seconds');
        $sensitive = $request->user()->hasPermission('sos.view_sensitive');

        $active = Booking::with(['driver.user', 'driver.vehicle', 'driver.city', 'passenger'])->where('city_id', $city->id)->active()->get();
        $busy = $active->pluck('status', 'driver_id');

        $drivers = Driver::with(['user', 'vehicle'])->where('city_id', $city->id)->where('is_online', true)
            ->where('location_at', '>=', now()->subMinutes(30))->get()
            ->map(fn ($d) => [
                'id' => $d->id, 'driver_code' => $d->driver_code, 'name' => $d->user->name, 'plate_no' => $d->vehicle?->plate_no,
                'lat' => $d->lat, 'lng' => $d->lng, 'heading' => $d->heading,
                'location_at' => $d->location_at?->toIso8601String(),
                'state' => $d->location_at->lt(now()->subSeconds($stale)) ? 'stale' : (isset($busy[$d->id]) ? 'on_trip' : 'available'),
                'booking_status' => $busy[$d->id] ?? null,
            ]);

        // Riders (Kaon, Pabakal, Padala couriers) online: shown as motorcycles beside the tricycles.
        $onJob = \App\Models\FoodOrder::where('city_id', $city->id)->whereNotNull('active_rider_id')->pluck('active_rider_id')
            ->merge(\App\Models\PasugoOrder::where('city_id', $city->id)->whereNotNull('active_rider_id')->pluck('active_rider_id'))->flip();
        $riders = \App\Models\Rider::with('user')->where('city_id', $city->id)->where('status', 'active')->where('is_online', true)
            ->whereNotNull('lat')->where('location_at', '>=', now()->subMinutes(30))->get()
            ->map(fn ($r) => [
                'id' => $r->id, 'rider_code' => $r->rider_code, 'name' => $r->user?->name, 'vehicle_type' => $r->vehicle_type,
                'lat' => $r->lat, 'lng' => $r->lng, 'heading' => $r->heading,
                'state' => $r->location_at->lt(now()->subSeconds($stale)) ? 'stale' : (isset($onJob[$r->id]) ? 'on_job' : 'available'),
            ])->values();

        $sos = SosIncident::with('locations')->where('city_id', $city->id)->whereIn('status', SosIncident::OPEN)->latest()->get()
            ->map(function ($s) use ($sensitive) {
                $last = $s->locations->where('source', 'passenger')->last();
                $lat = $last->lat ?? $s->lat;
                $lng = $last->lng ?? $s->lng;
                return [
                    'id' => $s->id, 'reference' => $s->reference, 'status' => $s->status, 'plate_no' => $s->plate_no,
                    'driver_code' => $s->driver_code, 'created_at' => $s->created_at->toIso8601String(),
                    // Without sos.view_sensitive, the location is coarsened to ~100 m.
                    'lat' => $lat !== null ? ($sensitive ? $lat : round($lat, 3)) : null,
                    'lng' => $lng !== null ? ($sensitive ? $lng : round($lng, 3)) : null,
                    'precise' => $sensitive, 'passenger_cancelled' => (bool) $s->passenger_cancelled_at,
                ];
            });

        return [
            'city' => ['id' => $city->id, 'name' => $city->name, 'center' => [$city->map_center_lng, $city->map_center_lat], 'zoom' => $city->map_zoom],
            'drivers' => $drivers,
            'riders' => $riders,
            'bookings' => $active->map(fn ($b) => BookingView::forAdmin($b))->values(),
            'sos' => $sos,
            'stale_after_seconds' => $stale,
            'generated_at' => now()->toIso8601String(),
        ];
    }
}
