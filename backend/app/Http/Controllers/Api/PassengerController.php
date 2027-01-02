<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DomainException;
use App\Http\Presenters\BookingView;
use App\Models\Booking;
use App\Models\Driver;
use App\Services\BookingService;
use App\Services\MapService;
use App\Services\PassengerReliability;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class PassengerController extends Controller
{
    public function __construct(private BookingService $bookings) {}

    /** Available, approved drivers with fresh locations. Coordinates are rounded (approximate) before booking. */
    public function nearby(Request $request)
    {
        $d = $request->validate(['lat' => 'required|numeric|between:-90,90', 'lng' => 'required|numeric|between:-180,180']);
        $city = $this->cityFor($request->user());
        // The busiest read in the app (every open passenger screen asks every few seconds). Passengers within the same
        // ~100 m square share one answer for a few seconds, so a crowd at the plaza costs one query, not hundreds.
        // Nothing user-specific is in it, so sharing is safe.
        $d = ['lat' => round((float) $d['lat'], 3), 'lng' => round((float) $d['lng'], 3)];
        $ttl = (int) config('trike.scale.nearby_cache_seconds', 4);
        $key = "nearby:{$city->id}:{$d['lat']}:{$d['lng']}";
        $build = fn () => $this->nearbyDrivers($city, $d);
        $drivers = $ttl > 0 ? \Illuminate\Support\Facades\Cache::remember($key, $ttl, $build) : $build();

        return ['drivers' => $drivers, 'stale_after_seconds' => $city->setting('location_stale_seconds'),
            'open' => $city->isWithinOperatingHours()];
    }

    private function nearbyDrivers($city, array $d): array
    {
        $radius = $city->setting('nearby_radius_km') * 1000;
        $speed = config('trike.maps.fallback_speed_kmh') * 1000 / 60; // m per minute

        return Driver::available($city)->near((float) $d['lat'], (float) $d['lng'], $radius)->with(['user', 'vehicle'])->get()
            ->map(function (Driver $dr) use ($d) {
                $dr->distance = MapService::haversine($d['lat'], $d['lng'], $dr->lat, $dr->lng);
                return $dr;
            })
            ->filter(fn ($dr) => $dr->distance <= $radius)
            ->sortBy('distance')->take(25)->values()
            ->map(fn (Driver $dr) => [
                'driver_code' => $dr->driver_code,
                'first_name' => explode(' ', (string) $dr->user->name)[0],
                'plate_no' => $dr->vehicle->plate_no,
                'body_no' => $dr->vehicle->body_no,
                'rating_avg' => round($dr->rating_avg, 1),
                'rating_count' => $dr->rating_count,
                'lat' => round($dr->lat, 4),
                'lng' => round($dr->lng, 4),
                'heading' => $dr->heading,
                'distance_m' => (int) $dr->distance,
                'eta_min' => max(1, (int) ceil($dr->distance * 1.3 / $speed)),
            ])->all();
    }

    public function estimate(Request $request)
    {
        $d = $this->validateTrip($request) + $this->validatePassengers($request) + $this->validateExtras($request);
        $city = $this->cityFor($request->user());
        return $this->bookings->estimate($city, $d) + ['fare' => $city->setting('fare')];
    }

    public function store(Request $request)
    {
        $key = $request->header('Idempotency-Key') ?: $request->input('idempotency_key');
        if (! $key || ! preg_match('/^[A-Za-z0-9\-_]{8,64}$/', $key)) {
            throw new DomainException('An Idempotency-Key header (8-64 chars) is required.', 'idempotency_key_required', 400);
        }
        $data = $this->validateTrip($request) + $request->validate([
            'pickup_address' => 'nullable|string|max:200',
            'dest_address' => 'nullable|string|max:200',
            'driver_code' => 'nullable|string|max:20',
            'note' => 'nullable|string|max:200',
        ]) + $this->validatePassengers($request) + $this->validateExtras($request);
        $user = $request->user();
        // Anti-spoofing: a phone reporting a fake GPS location cannot book (Android tells the app).
        app(PassengerReliability::class)->assertTrustedDevice($user, $request, $this->cityFor($user)->id);
        // A booking must carry a real name so the driver and CTRAMO know who is riding.
        if (! filled($user->name)) {
            throw new DomainException('Please add your full name in your account before booking.', 'profile_incomplete', 422);
        }
        [$booking, $created] = $this->bookings->create($user, $this->cityFor($user), $data, $key);
        return response()->json(['booking' => BookingView::forPassenger($booking)], $created ? 201 : 200);
    }

    public function active(Request $request)
    {
        $b = Booking::where('active_passenger_id', $request->user()->id)->first();
        if ($b) $b = $this->bookings->expireIfDue($b);
        // Also surface the most recent finished booking briefly (so the app can show rejection or rating prompts).
        $recent = $b && $b->isActive() ? null : Booking::where('passenger_id', $request->user()->id)
            ->where('updated_at', '>=', now()->subMinutes(30))->latest('updated_at')->first();
        return [
            'booking' => $b && $b->isActive() ? BookingView::forPassenger($b) : null,
            'recent' => $recent ? BookingView::forPassenger($recent) : null,
            // Rides booked ahead that have no driver yet.
            'upcoming' => Booking::where('passenger_id', $request->user()->id)->where('status', 'scheduled')->orderBy('scheduled_at')->limit(5)->get()
                ->map(fn ($u) => BookingView::forPassenger($u))->values(),
        ];
    }

    public function show(Request $request, Booking $booking)
    {
        if ($booking->passenger_id !== $request->user()->id) abort(404);
        return ['booking' => BookingView::forPassenger($this->bookings->expireIfDue($booking))];
    }

    public function cancel(Request $request, Booking $booking)
    {
        if ($booking->passenger_id !== $request->user()->id) abort(404);
        $d = $request->validate(['reason' => 'required|string|max:200']);
        $b = $this->bookings->transition($booking, 'cancelled', $request->user(), 'passenger', $d['reason']);
        return ['booking' => BookingView::forPassenger($b)];
    }

    /** Agree to or decline the extra pickup fee the driver asked for. The amount is the stored one, never sent by the app. */
    public function pickupFee(Request $request, Booking $booking)
    {
        if ($booking->passenger_id !== $request->user()->id) abort(404);
        $agree = $request->validate(['agree' => 'required|boolean'])['agree'];
        return ['booking' => BookingView::forPassenger($this->bookings->answerPickupFee($booking, $request->user(), (bool) $agree))];
    }

    /** Passenger's live position while waiting for (or meeting) the driver. Ignored once the trip has started. */
    public function location(Request $request, Booking $booking)
    {
        if ($booking->passenger_id !== $request->user()->id) abort(404);
        $d = $request->validate(['lat' => 'required|numeric|between:-90,90', 'lng' => 'required|numeric|between:-180,180', 'accuracy' => 'nullable|numeric|min:0',
            'mocked' => 'nullable|boolean']);
        $sharing = in_array($booking->status, BookingView::PASSENGER_LOCATION_STATES, true);
        // Fake GPS while a driver is coming: cancel the ride now (with a strike) so the driver is not sent to a made-up place.
        if (! empty($d['mocked'])) {
            if ($sharing) $this->bookings->transition($booking, 'cancelled', null, 'system', PassengerReliability::FAKE_GPS_REASON);
            app(PassengerReliability::class)->fakeLocation($request->user(), $booking->city_id);
        }
        if ($sharing) {
            // Only while the ride still needs it: a request in flight as the trip ends must not write the position back.
            Booking::whereKey($booking->id)->whereIn('status', BookingView::PASSENGER_LOCATION_STATES)->update(['passenger_lat' => $d['lat'], 'passenger_lng' => $d['lng'],
                'passenger_accuracy_m' => isset($d['accuracy']) ? min(65535, (int) $d['accuracy']) : null, 'passenger_location_at' => now()]);
        }
        return ['recorded' => $sharing];
    }

    public function history(Request $request)
    {
        return Booking::where('passenger_id', $request->user()->id)->with(['driver.user', 'driver.vehicle', 'driver.city', 'city', 'ratings'])->latest()->paginate(15)
            ->through(fn ($b) => BookingView::forPassenger($b));
    }

    /** Riders in the party: regular fare and discounted (student / senior / PWD). Defaults to one regular rider. */
    private function validatePassengers(Request $request): array
    {
        $max = (int) ($this->cityFor($request->user())->setting('fare')['max_passengers'] ?? 4);
        $d = $request->validate([
            'passengers_regular' => "nullable|integer|between:0,{$max}",
            'passengers_discounted' => "nullable|integer|between:0,{$max}",
        ]);
        $regular = (int) ($d['passengers_regular'] ?? 1);
        $discounted = (int) ($d['passengers_discounted'] ?? 0);
        $total = $regular + $discounted;
        if ($total < 1 || $total > $max) {
            throw new DomainException("A booking is for 1 to {$max} passengers.", 'invalid_passenger_count');
        }
        return ['passengers_regular' => $regular, 'passengers_discounted' => $discounted];
    }

    /** Booking ahead, extra stops on the way, and Sabay (agree to share the tricycle). */
    private function validateExtras(Request $request): array
    {
        $city = $this->cityFor($request->user());
        $max = (int) $city->setting('rides.max_stops');
        $d = $request->validate([
            'scheduled_at' => 'nullable|date',
            'stops' => "nullable|array|max:{$max}", 'stops.*.lat' => 'required|numeric|between:-90,90', 'stops.*.lng' => 'required|numeric|between:-180,180',
            'stops.*.address' => 'nullable|string|max:200',
            'share' => 'nullable|boolean',
        ]);
        $limit = $city->setting('service_radius_km') * 1000;
        foreach ($d['stops'] ?? [] as $s) {
            if (MapService::haversine($city->map_center_lat, $city->map_center_lng, (float) $s['lat'], (float) $s['lng']) > $limit) {
                throw new DomainException("A stop is outside the {$city->name} service area.", 'outside_service_area');
            }
        }
        return ['scheduled_at' => $d['scheduled_at'] ?? null, 'stops' => $d['stops'] ?? [], 'share_ok' => (bool) ($d['share'] ?? false)];
    }

    private function validateTrip(Request $request): array
    {
        $d = $request->validate([
            'pickup_lat' => 'required|numeric|between:-90,90', 'pickup_lng' => 'required|numeric|between:-180,180',
            'dest_lat' => 'required|numeric|between:-90,90', 'dest_lng' => 'required|numeric|between:-180,180',
        ]);
        $d = array_map('floatval', $d);
        $city = $this->cityFor($request->user());
        $limit = $city->setting('service_radius_km') * 1000;
        foreach (['pickup', 'dest'] as $p) {
            if (MapService::haversine($city->map_center_lat, $city->map_center_lng, $d["{$p}_lat"], $d["{$p}_lng"]) > $limit) {
                throw new DomainException(($p === 'pickup' ? 'Pickup' : 'Destination')." is outside the {$city->name} service area.", 'outside_service_area');
            }
        }
        if (MapService::haversine($d['pickup_lat'], $d['pickup_lng'], $d['dest_lat'], $d['dest_lng']) < 50) {
            throw new DomainException('Destination is too close to the pickup point.', 'trip_too_short');
        }
        return $d;
    }
}
