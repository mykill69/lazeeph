<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DomainException;
use App\Http\Presenters\BookingView;
use App\Models\Booking;
use App\Models\Driver;
use App\Models\SosIncident;
use App\Services\BookingService;
use App\Services\LocationGuard;
use App\Services\MapService;
use App\Services\PassengerReliability;
use App\Support\Audit;
use Illuminate\Http\Request;

class DriverController extends Controller
{
    public function __construct(private BookingService $bookings) {}

    private function driver(Request $request): Driver
    {
        $driver = $request->user()->driver()->with(['user', 'vehicle', 'city'])->first();
        if (! $driver) abort(403, 'No driver profile.');
        return $driver;
    }

    public function me(Request $request)
    {
        $d = $this->driver($request);
        return [
            'profile' => $d->publicProfile() + ['status' => $d->status, 'license_expiry' => $d->license_expiry?->toDateString(),
                'franchise_expiry' => $d->franchise_expiry?->toDateString(), 'renewal_due' => $d->renewal_due?->toDateString()],
            'eligible' => $d->isEligible(),
            'issues' => $d->ineligibilityReasons(),
            'is_online' => $d->is_online && $d->hasFreshLocation(),
            'verify_url' => $d->verifyUrl(),
            'today' => [
                'completed' => Booking::where('driver_id', $d->id)->where('status', 'completed')->whereDate('completed_at', today())->count(),
                'distance_m' => (int) Booking::where('driver_id', $d->id)->where('status', 'completed')->whereDate('completed_at', today())->sum('distance_m'),
            ],
        ];
    }

    public function availability(Request $request)
    {
        $d = $this->driver($request);
        $data = $request->validate([
            'online' => 'required|boolean',
            'lat' => 'required_if:online,true|numeric|between:-90,90',
            'lng' => 'required_if:online,true|numeric|between:-180,180',
            'accuracy' => 'nullable|numeric|min:0', 'mocked' => 'nullable|boolean', 'rooted' => 'nullable|boolean', 'fix_at' => 'nullable|integer',
        ]);

        if ($data['online']) {
            if ($reasons = $d->ineligibilityReasons()) {
                Audit::security('driver.online_denied', ['reasons' => $reasons], 'warning');
                throw new DomainException(implode(' ', $reasons), 'driver_ineligible', 403, ['issues' => $reasons]);
            }
            $this->assertInServiceArea($d, (float) $data['lat'], (float) $data['lng']);
            app(LocationGuard::class)->check($d, (float) $data['lat'], (float) $data['lng'], $data);
            $d->update(['is_online' => true, 'lat' => $data['lat'], 'lng' => $data['lng'],
                'accuracy_m' => isset($data['accuracy']) ? min(65535, (int) $data['accuracy']) : null, 'location_at' => now()]);
        } else {
            if (Booking::where('active_driver_id', $d->id)->whereIn('status', ['accepted', 'driver_arriving', 'arrived', 'in_progress'])->exists()) {
                throw new DomainException('Finish or cancel your active trip before going offline.', 'active_trip', 409);
            }
            if (\App\Models\FoodOrder::where('active_driver_id', $d->id)->exists()) {
                throw new DomainException('Deliver or hand back your food order before going offline.', 'active_delivery', 409);
            }
            // A pending request is declined automatically when the driver goes offline.
            foreach (Booking::where('active_driver_id', $d->id)->where('status', 'pending')->get() as $pending) {
                $this->bookings->transition($pending, 'rejected', $request->user(), 'driver', 'Driver went offline');
            }
            $d->update(['is_online' => false]);
        }
        Audit::log($data['online'] ? 'driver.online' : 'driver.offline', $d);
        return ['is_online' => $d->is_online];
    }

    /** Heartbeat + position. Throttled; rejected outside the service area or on impossible jumps. */
    public function location(Request $request)
    {
        $d = $this->driver($request);
        $data = $request->validate([
            'lat' => 'required|numeric|between:-90,90', 'lng' => 'required|numeric|between:-180,180',
            'accuracy' => 'nullable|numeric|min:0', 'heading' => 'nullable|numeric|between:0,360', 'mocked' => 'nullable|boolean', 'rooted' => 'nullable|boolean', 'fix_at' => 'nullable|integer',
        ]);
        // With a passenger on board the position is always recorded (SOS trail, trusted contacts), even if the
        // driver was taken offline: only new offers stop.
        $onTrip = Booking::where('active_driver_id', $d->id)->whereIn('status', ['accepted', 'driver_arriving', 'arrived', 'in_progress'])->exists();
        if (! $d->is_online && ! $onTrip) {
            return response()->json(['accepted' => false, 'reason' => 'offline'], 409);
        }
        if ($d->status !== 'active') {
            $d->update(['is_online' => false]);
            return response()->json(['accepted' => false, 'reason' => 'not_authorized'], 403);
        }
        $lat = (float) $data['lat'];
        $lng = (float) $data['lng'];
        $min = $d->city->setting('location_min_interval_seconds');
        if ($d->location_at && $d->location_at->gt(now()->subSeconds($min))) {
            return response()->json(['accepted' => false, 'reason' => 'throttled'], 202);
        }
        $this->assertInServiceArea($d, $lat, $lng);
        // Fake GPS, teleports, impossible jumps and old fixes (anti-spoofing).
        try {
            app(LocationGuard::class)->check($d, $lat, $lng, $data);
        } catch (DomainException $e) {
            if (! $onTrip || ! in_array($e->errorCode, ['location_blocked', 'location_rejected'], true)) throw $e;
            // Already counted against the driver; the trip still needs a position.
        }

        $d->update(['lat' => $lat, 'lng' => $lng, 'location_at' => now(),
            'accuracy_m' => isset($data['accuracy']) ? min(65535, (int) $data['accuracy']) : null,
            'heading' => isset($data['heading']) ? (int) $data['heading'] : $d->heading]);

        // Feed the driver's trail to any open SOS on this driver's current booking.
        $active = Booking::where('active_driver_id', $d->id)->pluck('id');
        if ($active->isNotEmpty()) {
            SosIncident::whereIn('booking_id', $active)->whereIn('status', SosIncident::OPEN)->get()
                ->each(fn ($s) => $s->locations()->create(['source' => 'driver', 'lat' => $lat, 'lng' => $lng, 'accuracy_m' => $d->accuracy_m]));
        }
        return ['accepted' => true];
    }

    /** The driver's single current booking (pending request or active trip). Polled by the driver app. */
    public function current(Request $request)
    {
        $d = $this->driver($request);
        // Up to two at once (Sabay): the trip in hand comes first, a new request on the way second.
        $all = Booking::where('active_driver_id', $d->id)->orderByRaw("status = 'pending'")->orderBy('id')->get()
            ->map(fn ($b) => $this->bookings->expireIfDue($b))->filter(fn ($b) => $b->isActive())->values();
        $b = $all->get(0);
        return [
            'booking' => $b ? BookingView::forDriver($b) : null,
            'second' => $all->get(1) ? BookingView::forDriver($all->get(1)) : null,
            'is_online' => $d->is_online && $d->hasFreshLocation(),
            'location_stale' => $d->is_online && ! $d->hasFreshLocation(),
        ];
    }

    public function act(Request $request, Booking $booking, string $action)
    {
        $d = $this->driver($request);
        if ($booking->driver_id !== $d->id) abort(404);
        // Passenger never came: allowed only at the pickup point (GPS) after waiting; gives the passenger a strike.
        if ($action === 'no-show') return ['booking' => BookingView::forDriver($this->bookings->noShow($booking, $d))];
        if ($action === 'pickup-fee') {
            $amount = (float) $request->validate(['amount' => 'required|integer|min:1|max:1000'])['amount'];
            return ['booking' => BookingView::forDriver($this->bookings->askPickupFee($booking, $d, $amount))];
        }
        $map =['accept' => 'accepted', 'reject' => 'rejected', 'arriving' => 'driver_arriving', 'arrived' => 'arrived',
            'start' => 'in_progress', 'complete' => 'completed', 'cancel' => 'cancelled'];
        if (! isset($map[$action])) abort(404);

        $reason = null;
        if ($action === 'cancel') {
            $reason = $request->validate(['reason' => 'required|string|max:200'])['reason'];
            // A no-show strike only comes from the checked no-show action, never from typing its reason.
            if (strcasecmp(trim($reason), PassengerReliability::NO_SHOW_REASON) === 0) $reason = 'Driver cancelled';
        }
        if ($action === 'reject') $reason = $request->input('reason');
        if ($action === 'arrived' || $action === 'start') app(PassengerReliability::class)->assertNearPickup($booking->loadMissing('city'), $d, $action === 'start');

        $b = $this->bookings->transition($booking, $map[$action], $request->user(), 'driver', $reason);
        return ['booking' => BookingView::forDriver($b)];
    }

    public function history(Request $request)
    {
        $d = $this->driver($request);
        return Booking::where('driver_id', $d->id)->whereIn('status', Booking::TERMINAL)->with(['passenger', 'city', 'driver', 'ratings'])->latest()->paginate(15)
            ->through(fn ($b) => BookingView::forDriver($b));
    }

    private function assertInServiceArea(Driver $d, float $lat, float $lng): void
    {
        $limit = $d->city->setting('service_radius_km') * 1000;
        if (MapService::haversine($d->city->map_center_lat, $d->city->map_center_lng, $lat, $lng) > $limit) {
            Audit::security('location.outside_service_area', ['lat' => round($lat, 3), 'lng' => round($lng, 3)], 'info');
            throw new DomainException('You are outside the service area.', 'outside_service_area');
        }
    }
}
