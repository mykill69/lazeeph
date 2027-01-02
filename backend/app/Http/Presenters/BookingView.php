<?php

namespace App\Http\Presenters;

use App\Models\Booking;

/** Shapes booking data per viewer so each party sees only what it needs. */
class BookingView
{
    /** The requested driver sees the passenger's live position from the request until the trip starts. */
    public const PASSENGER_LOCATION_STATES = ['pending', 'accepted', 'driver_arriving', 'arrived'];

    private static function base(Booking $b): array
    {
        return [
            'id' => $b->id,
            'reference' => $b->reference,
            'status' => $b->status,
            'dispatch_mode' => $b->dispatch_mode,
            'pickup' => ['lat' => $b->pickup_lat, 'lng' => $b->pickup_lng, 'address' => $b->pickup_address],
            'destination' => ['lat' => $b->dest_lat, 'lng' => $b->dest_lng, 'address' => $b->dest_address],
            'distance_m' => $b->distance_m,
            'duration_s' => $b->duration_s,
            'route_approximate' => $b->route_approximate,
            'fare_estimate' => $b->fare_estimate,
            // Sabay: what this passenger saves because the tricycle is shared; fare_to_pay already has it taken off.
            'sabay_discount' => $b->pool_discount,
            'fare_to_pay' => $b->fareToPay(),
            // Extra pickup fee: asked by the driver (waiting for the passenger while pending), then the agreed amount.
            'pickup_fee' => $b->pickup_fee_asked !== null ? ['asked' => $b->pickup_fee_asked, 'agreed' => $b->pickup_fee,
                'driver_away_m' => $b->pickup_fee_distance_m] : null,
            'share_ok' => (bool) $b->share_ok,
            'sabay' => (bool) ($b->pool_with_id || ($b->isActive() && Booking::where('pool_with_id', $b->id)->whereIn('status', Booking::ACTIVE)->exists())),
            'stops' => $b->stops ?? [],
            'scheduled_at' => $b->scheduled_at?->toIso8601String(),
            'passengers' => ['regular' => (int) ($b->passengers_regular ?? 1), 'discounted' => (int) ($b->passengers_discounted ?? 0)],
            'note' => $b->passenger_note,
            'expires_at' => $b->expires_at?->toIso8601String(),
            'created_at' => $b->created_at?->toIso8601String(),
            'accepted_at' => $b->accepted_at?->toIso8601String(),
            'arrived_at' => $b->arrived_at?->toIso8601String(),
            'started_at' => $b->started_at?->toIso8601String(),
            'completed_at' => $b->completed_at?->toIso8601String(),
            'cancelled_at' => $b->cancelled_at?->toIso8601String(),
            'cancelled_by' => $b->cancelled_by,
            'cancel_reason' => $b->cancel_reason,
        ];
    }

    /** Stars this person gave; lists eager load the ratings so this is not a query per row. */
    private static function ratingBy(Booking $b, int $userId): ?int
    {
        $stars = $b->relationLoaded('ratings') ? $b->ratings->firstWhere('rater_id', $userId)?->stars : $b->ratings()->where('rater_id', $userId)->value('stars');
        return $stars === null ? null : (int) $stars;
    }

    private static function sharePhone(Booking $b): bool
    {
        return in_array($b->status, ['accepted', 'driver_arriving', 'arrived', 'in_progress'], true)
            && $b->city->setting('share_phone_during_trip');
    }

    public static function forPassenger(Booking $b): array
    {
        $b->loadMissing(['driver.user', 'driver.vehicle', 'city']);
        $d = $b->driver;
        $showLive = $d && in_array($b->status, ['accepted', 'driver_arriving', 'arrived', 'in_progress'], true);
        return self::base($b) + [
            'driver' => $d ? $d->publicProfile() + [
                'phone' => self::sharePhone($b) ? $d->user->phone : null,
                'verify_path' => '/verify/'.$d->verify_token, // same token as the QR on the driver's ID card
                'location' => $showLive && $d->lat ? [
                    'lat' => $d->lat, 'lng' => $d->lng, 'heading' => $d->heading,
                    'at' => $d->location_at?->toIso8601String(), 'stale' => ! $d->hasFreshLocation(),
                ] : null,
            ] : null,
            'my_rating' => $b->status === 'completed' ? self::ratingBy($b, $b->passenger_id) : null,
            // Warn before confirming: cancelling now counts as a strike (fake-booking protection).
            'cancel_strike' => app(\App\Services\PassengerReliability::class)->cancelWouldStrike($b),
            'strike' => $b->passenger_strike,
            // Trusted contacts following this trip right now (Share my ride).
            'shared_with' => $b->isActive() ? \App\Models\TripShare::where('booking_id', $b->id)->pluck('contact_id')->all() : [],
        ];
    }

    public static function forDriver(Booking $b): array
    {
        $b->loadMissing(['passenger', 'city', 'driver']);
        $p = $b->passenger;
        // Destination is revealed with the request so the driver can decide; never the passenger's history/profile.
        return self::base($b) + [
            'slot' => (int) $b->driver_slot,
            'passenger' => [
                'name' => $p->name ? explode(' ', $p->name)[0] : 'Passenger',
                // Whether the passenger is a guest is not shown before accepting (it must not decide who gets a ride).
                'is_guest' => $b->status === 'pending' ? null : $p->is_guest,
                'phone' => self::sharePhone($b) ? $p->phone : null,
                'location' => in_array($b->status, self::PASSENGER_LOCATION_STATES, true) && $b->passenger_lat !== null
                    && $b->passenger_location_at?->gt(now()->subMinutes(3)) ? [
                        'lat' => $b->passenger_lat, 'lng' => $b->passenger_lng, 'accuracy_m' => $b->passenger_accuracy_m,
                        'at' => $b->passenger_location_at->toIso8601String(),
                    ] : null,
            ],
            'my_rating' => $b->status === 'completed' && $b->driver ? self::ratingBy($b, $b->driver->user_id) : null,
            // When the driver may report a no-show (after waiting at the pickup); the server re-checks GPS.
            'no_show_after' => $b->status === 'arrived' && $b->arrived_at
                ? $b->arrived_at->copy()->addMinutes((int) $b->city->setting('rides.reliability.no_show_wait_minutes'))->toIso8601String() : null,
        ];
    }

    public static function forAdmin(Booking $b): array
    {
        $b->loadMissing(['passenger', 'driver.user', 'driver.vehicle']);
        return self::base($b) + [
            'city_id' => $b->city_id,
            'passenger' => [
                'id' => $b->passenger_id,
                'label' => $b->passenger->is_guest ? 'Guest '.$b->passenger->maskedPhone() : ($b->passenger->name ?? $b->passenger->maskedPhone()),
                'is_guest' => $b->passenger->is_guest,
            ],
            'driver' => $b->driver ? [
                'id' => $b->driver->id, 'driver_code' => $b->driver->driver_code, 'name' => $b->driver->user?->name,
                'plate_no' => $b->driver->vehicle?->plate_no,
                'location' => $b->driver->lat ? ['lat' => $b->driver->lat, 'lng' => $b->driver->lng,
                    'at' => $b->driver->location_at?->toIso8601String(), 'stale' => ! $b->driver->hasFreshLocation()] : null,
            ] : null,
            'archived_at' => $b->archived_at?->toIso8601String(),
        ];
    }
}
