<?php

namespace App\Services;

use App\Exceptions\DomainException;
use App\Models\Booking;
use App\Models\Driver;
use App\Models\User;
use App\Support\Audit;
use Illuminate\Support\Facades\Cache;

/**
 * Fake-booking protection. A passenger gets a strike for cancelling after a driver accepted (free within the first
 * couple of minutes, and free when the driver is very late) or for not showing up (the driver must be at the pickup,
 * by GPS, and have waited). Strikes pause booking for a while; many strikes red-flag the account for staff review.
 * Drivers never see the flag: the system pauses the passenger instead, so no one is treated differently on the road.
 * Settings: city setting rides.reliability.
 */
class PassengerReliability
{
    public const NO_SHOW_REASON = 'Passenger did not show up at the pickup point';
    public const FAKE_GPS_REASON = "Cancelled: the passenger's phone is using a fake location";

    public function __construct(private Notifier $notifier) {}

    /** Throws when this passenger may not book right now. */
    public function assertCanBook(User $u): void
    {
        if ($u->red_flag_at) {
            throw new DomainException('Booking is on hold: your account is being reviewed because of repeated cancellations or no-shows. '
                .'Please contact LazeePH support in the app.', 'account_under_review', 423);
        }
        if ($u->booking_paused_until && $u->booking_paused_until->isFuture()) {
            throw new DomainException('Booking is paused until '.$u->booking_paused_until->format('g:i A').' because of recent cancellations.',
                'booking_paused', 423, ['paused_until' => $u->booking_paused_until->toIso8601String()]);
        }
    }

    /** Would the passenger cancelling this booking right now count as a strike? Shown in the app before they confirm. */
    public function cancelWouldStrike(Booking $b): bool
    {
        $s = $b->city->setting('rides.reliability');
        if (empty($s['enabled']) || ! in_array($b->status, ['accepted', 'driver_arriving', 'arrived'], true)) return false;
        // Free right after the driver accepts (for a ride booked ahead, that is when it became real for the driver).
        $since = $b->accepted_at ?? $b->created_at;
        if ($since && $since->gt(now()->subSeconds((int) $s['free_cancel_seconds']))) return false;
        // The driver said "arrived" but their phone went silent: the passenger can't find them, cancelling is fair.
        if ($b->status === 'arrived' && $b->driver && ! $b->driver->hasFreshLocation()) return false;
        // The driver is very late and still not at the pickup: cancelling is fair.
        if ($b->status !== 'arrived' && $b->accepted_at && $b->accepted_at->lt(now()->subMinutes((int) $s['driver_late_minutes']))) return false;
        return true;
    }

    /** Strike for a cancel, decided as the status changes (BookingService::applyStatus). */
    public function strikeFor(Booking $b, string $role, ?string $reason): ?string
    {
        if ($role === 'driver' && $reason === self::NO_SHOW_REASON) return 'no_show';
        if ($role === 'system' && $reason === self::FAKE_GPS_REASON) return 'fake_gps';
        if ($role === 'passenger' && $this->cancelWouldStrike($b)) return 'late_cancel';
        return null;
    }

    /** The driver may report a no-show only from the pickup point, after waiting. */
    /**
     * "Arrived" and "Start trip" need the driver at the pickup point (fresh GPS): an early "arrived" would take away
     * the passenger's free cancel for a late driver, and an early "start" could lock the passenger in a trip.
     */
    public function assertNearPickup(Booking $b, Driver $d, bool $start = false): void
    {
        if (! ($b->city->setting('rides.reliability.enabled') ?? true)) return;
        $radius = (int) ($b->city->setting('rides.reliability.arrive_radius_m') ?? 300);
        if (! $d->hasFreshLocation()) {
            throw new DomainException('Your location is not updating. Turn on GPS and keep the app open, then try again.', 'location_stale', 409);
        }
        // Starting the trip: also fine when the driver is next to the passenger's fresh position (a wrong pin,
        // or the passenger walked to the driver).
        $withPassenger = $start && $b->passenger_lat !== null && $b->passenger_location_at?->gt(now()->subMinutes(2))
            && MapService::haversine($d->lat, $d->lng, $b->passenger_lat, $b->passenger_lng) <= 100;
        if (! $withPassenger && MapService::haversine($d->lat, $d->lng, $b->pickup_lat, $b->pickup_lng) > $radius) {
            throw new DomainException('You are not at the pickup point yet. Go to the pickup point first.', 'not_at_pickup', 409);
        }
    }

    public function assertNoShowAllowed(Booking $b, Driver $d): void
    {
        $s = $b->city->setting('rides.reliability');
        if ($b->status !== 'arrived' || ! $b->arrived_at) {
            throw new DomainException('Mark yourself arrived at the pickup point first.', 'not_arrived', 409);
        }
        $wait = (int) $s['no_show_wait_minutes'];
        // A booked-ahead ride: the wait starts at the pickup time, not when an early driver arrived.
        $from = $b->scheduled_at && $b->scheduled_at->gt($b->arrived_at) ? $b->scheduled_at : $b->arrived_at;
        if ($from->gt(now()->subMinutes($wait))) {
            $left = (int) ceil(now()->diffInSeconds($from->copy()->addMinutes($wait)) / 60);
            throw new DomainException("Please wait {$wait} minutes at the pickup point before reporting a no-show ({$left} min left).", 'no_show_too_soon', 409);
        }
        if (! $d->hasFreshLocation() || MapService::haversine($d->lat, $d->lng, $b->pickup_lat, $b->pickup_lng) > (int) $s['no_show_radius_m']) {
            throw new DomainException('You must be at the pickup point to report a no-show.', 'not_at_pickup', 409);
        }
        // The passenger's own phone says they are right here: not a no-show.
        if ($b->passenger_lat !== null && $b->passenger_location_at?->gt(now()->subMinutes(2))
            && MapService::haversine($d->lat, $d->lng, $b->passenger_lat, $b->passenger_lng) <= (int) $s['no_show_radius_m']) {
            throw new DomainException('The passenger\'s phone shows they are near you. Look around or call them.', 'passenger_nearby', 409);
        }
    }

    /** After a strike: tell the passenger, and pause or red-flag them when they reach a limit. */
    public function afterStrike(Booking $b): void
    {
        $u = User::find($b->passenger_id);
        if (! $u) return;
        $s = $b->city->setting('rides.reliability');
        $early = $u->created_at && $u->created_at->gt(now()->subDays((int) $s['new_account_days'])) ? 1 : 0;
        $week = $this->strikes($u->id, (int) $s['window_days']);
        $month = $this->strikes($u->id, (int) $s['flag_window_days']);
        $what = ['no_show' => 'not showing up', 'fake_gps' => 'using a fake location'][$b->passenger_strike] ?? 'cancelling after the driver accepted';

        if ($month >= (int) $s['flag_at'] - $early) {
            $u->forceFill(['red_flag_at' => now(), 'red_flag_reason' => "{$month} strikes in {$s['flag_window_days']} days"])->save();
            Audit::security('passenger.red_flagged', ['user_id' => $u->id, 'strikes' => $month], 'warning');
            $this->notifier->notifyStaff($b->city_id, 'bookings.manage', 'passenger.red_flag', 'Passenger flagged for review',
                "{$u->name}: {$month} cancellations or no-shows in {$s['flag_window_days']} days.", ['user_id' => $u->id]);
            $this->notifier->notify($u, 'account.review', 'Booking on hold',
                'Your account is being reviewed because of repeated cancellations or no-shows. Please contact LazeePH support in the app.');
            return;
        }
        $until = match (true) {
            $week >= (int) $s['long_pause_at'] - $early => now()->addHours((int) $s['long_pause_hours']),
            $week >= (int) $s['pause_at'] - $early => now()->addMinutes((int) $s['pause_minutes']),
            default => null,
        };
        if ($until) {
            $u->forceFill(['booking_paused_until' => $until])->save();
            Audit::log('passenger.booking_paused', $u, ['strikes' => $week, 'until' => $until->toIso8601String()]);
        }
        $limit = (int) $s['pause_at'] - $early;
        $this->notifier->notify($u, 'account.strike', $until ? 'Booking paused' : 'Cancellation strike',
            $until ? "Because of {$week} strikes this week for {$what}, you can book again at {$until->format('g:i A, M j')}."
                : "Strike for {$what} ({$week} of {$limit} this week). Drivers lose time and fuel on rides that don't happen.");
    }

    /**
     * Before a booking or any order (Sakay, food, Pabakal, Padala): the phone must not be faking its location or be
     * rooted. The app sends mocked (Android's fake-location mark, or GPS far from the cell-tower location) and rooted.
     */
    public function assertTrustedDevice(User $u, \Illuminate\Http\Request $r, int $cityId): void
    {
        if ($r->boolean('rooted') && (\App\Models\City::find($cityId)?->setting('anti_spoof.block_rooted') ?? true)) {
            Audit::security('passenger.rooted_device', ['user_id' => $u->id], 'info');
            throw new DomainException('For everyone\'s safety, LazeePH cannot be used on a rooted phone (the same rule as banking apps). Please use a phone that is not rooted.', 'rooted_device', 403);
        }
        if ($r->boolean('mocked')) $this->fakeLocation($u, $cityId);
    }

    /**
     * The passenger's phone reported a fake (mock) location. Booking is always refused; repeated tries within a day put
     * the account on hold for staff review, so a driver is never sent to a made-up pickup.
     */
    public function fakeLocation(User $u, int $cityId): void
    {
        $key = "fakegps:{$u->id}";
        Cache::add($key, 0, now()->addDay());
        $n = Cache::increment($key);
        Audit::security('passenger.fake_gps', ['user_id' => $u->id, 'count' => $n], 'warning');
        $limit = (int) (\App\Models\City::find($cityId)?->setting('rides.reliability.fake_gps_flag_at') ?? 3);
        if ($n >= $limit && ! $u->red_flag_at) {
            $u->forceFill(['red_flag_at' => now(), 'red_flag_reason' => "Fake GPS used {$n} times in a day"])->save();
            $this->notifier->notifyStaff($cityId, 'bookings.manage', 'passenger.red_flag', 'Passenger flagged: fake GPS',
                "{$u->name} tried to book with a fake location {$n} times today.", ['user_id' => $u->id]);
            throw new DomainException('Booking is on hold: your phone kept reporting a fake location. Please contact LazeePH support in the app.', 'account_under_review', 423);
        }
        throw new DomainException('Your phone is using a fake location app. Turn it off to book a ride, so drivers are not sent to the wrong place.', 'fake_location', 422);
    }

    public function strikes(int $userId, int $days): int
    {
        $from = now()->subDays($days);
        $cleared = User::whereKey($userId)->value('strikes_cleared_at');
        if ($cleared && \Carbon\Carbon::parse($cleared)->gt($from)) $from = \Carbon\Carbon::parse($cleared); // staff gave a fresh start
        return Booking::where('passenger_id', $userId)->whereNotNull('passenger_strike')->where('cancelled_at', '>=', $from)->count();
    }

    /** For staff: how reliable a passenger is. */
    public function summary(User $u): array
    {
        $s = $u->city?->setting('rides.reliability') ?? config('trike.city_defaults.rides.reliability');
        return ['strikes_week' => $this->strikes($u->id, (int) $s['window_days']), 'strikes_month' => $this->strikes($u->id, (int) $s['flag_window_days']),
            'completed' => Booking::where('passenger_id', $u->id)->where('status', 'completed')->count(),
            'paused_until' => $u->booking_paused_until?->isFuture() ? $u->booking_paused_until->toIso8601String() : null,
            'red_flag_at' => $u->red_flag_at?->toIso8601String(), 'red_flag_reason' => $u->red_flag_reason];
    }
}
