<?php

namespace App\Services;

use App\Exceptions\DomainException;
use App\Jobs\ArchiveBooking;
use App\Models\Booking;
use App\Models\City;
use App\Models\Driver;
use App\Models\User;
use App\Support\Audit;
use Carbon\Carbon;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Single-active-booking enforcement, in three layers:
 *   1. Passenger row is locked (SELECT … FOR UPDATE) so one passenger's requests run one at a time.
 *   2. Candidate driver rows are locked and re-checked for availability inside the transaction.
 *   3. UNIQUE(active_passenger_id) and UNIQUE(active_driver_id, driver_slot) make a second active booking
 *      impossible even if application logic were bypassed.
 * Creation is idempotent per (passenger, Idempotency-Key).
 *
 * Sabay (shared ride): a passenger who agrees to share may be matched to a driver who is already carrying another
 * passenger who also agreed, when the new trip is on the way (small detour) and seats are left. That driver then
 * holds two bookings (slot 1 and slot 2), never more. Both passengers get the Sabay discount.
 *
 * Scheduled rides: stored as "scheduled" with no driver, then dispatched like a normal booking shortly before the
 * pickup time. A driver who declines (or does not answer) sends it back to the queue for the next driver until the
 * give-up time.
 */
class BookingService
{
    public function __construct(private MapService $maps, private Notifier $notifier, private PassengerReliability $reliability) {}

    /** @return array{0: Booking, 1: bool} booking and whether it was newly created */
    public function create(User $passenger, City $city, array $data, string $idempotencyKey): array
    {
        if (! empty($data['scheduled_at'])) {
            return $this->schedule($passenger, $city, $data, $idempotencyKey);
        }
        $this->reliability->assertCanBook($passenger);
        if (! $city->isWithinOperatingHours()) {
            throw new DomainException('Booking is closed outside operating hours.', 'outside_operating_hours');
        }

        // Replay of an already-processed request returns the original booking.
        if ($existing = Booking::where('passenger_id', $passenger->id)->where('idempotency_key', $idempotencyKey)->first()) {
            return [$existing, false];
        }

        // Routing is an external HTTP call: do it before opening the transaction.
        $route = $this->tripRoute($data);
        // Drivers who just declined this passenger (or whose pickup fee the passenger declined) are not offered again
        // for a while; the passenger can still pick one of them by name.
        $candidates = $this->candidates($city, $data, empty($data['driver_code']) ? $this->skipped($passenger->id) : []);

        $result = DB::transaction(function () use ($passenger, $city, $data, $idempotencyKey, $route, $candidates) {
            User::whereKey($passenger->id)->lockForUpdate()->first();

            if ($existing = Booking::where('passenger_id', $passenger->id)->where('idempotency_key', $idempotencyKey)->first()) {
                return [$existing, false];
            }
            if ($active = Booking::where('active_passenger_id', $passenger->id)->first()) {
                throw new DomainException('You already have an active booking.', 'passenger_has_active_booking', 409,
                    ['booking_reference' => $active->reference]);
            }
            if ($candidates->isEmpty()) {
                throw new DomainException(
                    ! empty($data['driver_code']) ? 'That tricycle is no longer available. Please choose another.' : 'No tricycles are available near you right now.',
                    'no_driver_available'
                );
            }

            foreach ($candidates as $c) {
                // Lock and re-check: the driver may have gone offline or been booked since the list was built.
                if (! ($assign = $this->lockCandidate($city, $c, $data))) continue;
                try {
                    $booking = Booking::create($this->tripAttributes($city, $data, $route) + $assign + [
                        'reference' => $this->reference($city),
                        'passenger_id' => $passenger->id,
                        'status' => 'pending',
                        'dispatch_mode' => ! empty($data['driver_code']) ? 'selected' : 'nearest',
                        'idempotency_key' => $idempotencyKey,
                        'expires_at' => now()->addSeconds($city->setting('accept_timeout_seconds')),
                        'active_passenger_id' => $passenger->id,
                    ]);
                    return [$booking, true];
                } catch (QueryException $e) {
                    if (! $this->isDuplicate($e)) throw $e;
                    if (str_contains($e->getMessage(), 'active_passenger_id')) {
                        throw new DomainException('You already have an active booking.', 'passenger_has_active_booking', 409);
                    }
                    if (str_contains($e->getMessage(), 'idempotency_key')) {
                        return [Booking::where('passenger_id', $passenger->id)->where('idempotency_key', $idempotencyKey)->firstOrFail(), false];
                    }
                    // Driver (or that Sabay seat) was taken by a concurrent booking: try the next candidate.
                }
            }

            throw new DomainException('The tricycle was just booked by someone else. Please try again.', 'driver_taken', 409);
        }, 3);

        [$booking, $created] = $result;
        if ($created) {
            Audit::bookingStatus($booking, null, 'pending', $passenger, 'passenger');
            Audit::log('booking.created', $booking, ['mode' => $booking->dispatch_mode, 'sabay' => (bool) $booking->pool_with_id], $passenger);
            $this->tellDriver($booking);
        }
        return [$booking, $created];
    }

    // ------------------------------------------------------------------ scheduled rides

    /** @return array{0: Booking, 1: bool} */
    private function schedule(User $passenger, City $city, array $data, string $key): array
    {
        $this->reliability->assertCanBook($passenger);
        $s = $city->setting('rides.schedule');
        if (empty($s['enabled'])) throw new DomainException('Booking ahead is not available in this city.', 'schedule_disabled');
        $at = Carbon::parse($data['scheduled_at']);
        if ($at->lt(now()->addMinutes($s['min_lead_minutes']))) {
            throw new DomainException("Book ahead at least {$s['min_lead_minutes']} minutes before pickup, or book now.", 'schedule_too_soon');
        }
        if ($at->gt(now()->addDays($s['max_days']))) {
            throw new DomainException("You can book up to {$s['max_days']} days ahead.", 'schedule_too_far');
        }
        if ($existing = Booking::where('passenger_id', $passenger->id)->where('idempotency_key', $key)->first()) return [$existing, false];
        $route = $this->tripRoute($data);

        $booking = DB::transaction(function () use ($passenger, $city, $data, $key, $route, $at, $s) {
            User::whereKey($passenger->id)->lockForUpdate()->first();
            if ($existing = Booking::where('passenger_id', $passenger->id)->where('idempotency_key', $key)->first()) return $existing;
            $upcoming = Booking::where('passenger_id', $passenger->id)->where('status', 'scheduled')->count();
            if ($upcoming >= $s['max_upcoming']) {
                throw new DomainException("You already have {$upcoming} rides booked ahead.", 'too_many_scheduled', 409);
            }
            if (Booking::where('passenger_id', $passenger->id)->where('status', 'scheduled')
                ->whereBetween('scheduled_at', [$at->copy()->subMinutes(30), $at->copy()->addMinutes(30)])->exists()) {
                throw new DomainException('You already have a ride booked within 30 minutes of that time.', 'schedule_overlap', 409);
            }
            return Booking::create($this->tripAttributes($city, $data, $route) + [
                'reference' => $this->reference($city), 'passenger_id' => $passenger->id, 'driver_id' => null,
                'status' => 'scheduled', 'dispatch_mode' => 'nearest', 'idempotency_key' => $key, 'scheduled_at' => $at,
            ]);
        });
        if ($booking->wasRecentlyCreated) {
            Audit::bookingStatus($booking, null, 'scheduled', $passenger, 'passenger');
            Audit::log('booking.scheduled', $booking, ['at' => $at->toIso8601String()], $passenger);
        }
        return [$booking, $booking->wasRecentlyCreated];
    }

    /** Scheduler (every minute): send rides that are due to a driver, give up on those nobody took. */
    public function dispatchDue(): int
    {
        $n = 0;
        $lead = (int) config('trike.city_defaults.rides.schedule.dispatch_lead_minutes');
        Booking::where('status', 'scheduled')->where('scheduled_at', '<=', now()->addMinutes(max($lead, 30)))
            ->orderBy('scheduled_at')->limit(300)->pluck('id')
            ->each(function ($id) use (&$n) { if ($this->dispatchScheduled($id)) $n++; });
        return $n;
    }

    public function dispatchScheduled(int $id): bool
    {
        $b = Booking::with(['city', 'passenger'])->find($id);
        if (! $b || $b->status !== 'scheduled') return false;
        $city = $b->city;
        $s = $city->setting('rides.schedule');
        if (now()->lt($b->scheduled_at->copy()->subMinutes($s['dispatch_lead_minutes']))) return false;
        // Checked only when the ride is really being sent (a pause that ends before then doesn't cancel it).
        // Put on hold (or suspended) after booking ahead: the ride is not sent to a driver.
        try {
            if ($b->passenger?->status !== 'active') throw new DomainException('Your account is not active.', 'account_inactive', 423);
            $this->reliability->assertCanBook($b->passenger);
        } catch (DomainException $e) {
            try { $this->transition($b, 'cancelled', null, 'system', 'Booked ride cancelled: '.$e->getMessage()); } catch (DomainException) {}
            return false;
        }
        if (now()->gt($b->scheduled_at->copy()->addMinutes($s['give_up_minutes']))) {
            try { $this->transition($b, 'expired', null, 'system', 'No driver was free for your booked ride.'); } catch (DomainException) {}
            return false;
        }
        if (! $city->isWithinOperatingHours()) return false;

        $trip = $this->tripFromBooking($b);
        $candidates = $this->candidates($city, $trip, $b->tried_driver_ids ?? []);
        if ($candidates->isEmpty()) return false;

        $done = DB::transaction(function () use ($b, $city, $trip, $candidates) {
            $locked = Booking::whereKey($b->id)->lockForUpdate()->first();
            if ($locked->status !== 'scheduled') return false;
            foreach ($candidates as $c) {
                if (! ($assign = $this->lockCandidate($city, $c, $trip))) continue;
                try {
                    $locked->forceFill($assign + ['status' => 'pending', 'active_passenger_id' => $locked->passenger_id,
                        'expires_at' => now()->addSeconds($city->setting('accept_timeout_seconds'))])->save();
                    return true;
                } catch (QueryException $e) {
                    if (! $this->isDuplicate($e)) throw $e;
                    $locked->refresh();
                    // The passenger is on another ride right now: try again next minute.
                    if (str_contains($e->getMessage(), 'active_passenger_id')) return false;
                }
            }
            return false;
        });
        if (! $done) return false;
        $b->refresh();
        Audit::bookingStatus($b, 'scheduled', 'pending', null, 'system');
        $this->tellDriver($b, 'Booked ride request');
        if (count($b->tried_driver_ids ?? []) === 0) {
            $this->notifier->notify($b->passenger_id, 'booking.dispatching', 'Finding your driver',
                'Your '.$b->scheduled_at->format('g:i A').' ride is being sent to a nearby driver.', ['booking_id' => $b->id]);
        }
        return true;
    }

    // ------------------------------------------------------------------ dispatch helpers

    /**
     * Ordered drivers to try: the selected one; or, for a Sabay passenger, drivers already on a shared trip that this
     * ride is on the way of (smallest detour first), then free drivers nearest first.
     * @return \Illuminate\Support\Collection<array{driver: Driver, pool: ?Booking}>
     */
    private function candidates(City $city, array $data, array $exclude = [])
    {
        $q = Driver::available($city)->whereNotIn('drivers.id', $exclude);
        if (! empty($data['driver_code'])) {
            return $q->where('driver_code', $data['driver_code'])->get()->map(fn ($d) => ['driver' => $d, 'pool' => null]);
        }
        $radius = $city->setting('nearby_radius_km') * 1000;
        $free = $q->near($data['pickup_lat'], $data['pickup_lng'], $radius)->get()
            ->map(fn ($d) => tap($d, fn ($d) => $d->distance = MapService::haversine($data['pickup_lat'], $data['pickup_lng'], $d->lat, $d->lng)))
            ->filter(fn ($d) => $d->distance <= $radius)
            ->sortBy('distance')->take(5)->values()
            ->map(fn ($d) => ['driver' => $d, 'pool' => null]);

        if (empty($data['share_ok']) || ! $city->setting('rides.pool.enabled')) return $free;
        return $this->poolCandidates($city, $data, $exclude, $radius)->concat($free)->values();
    }

    /** Drivers carrying exactly one Sabay passenger, with seats left, for whom this trip is a small detour. */
    private function poolCandidates(City $city, array $t, array $exclude, float $radius)
    {
        $max = (int) ($city->setting('fare.max_passengers') ?? 4);
        $party = (int) $t['passengers_regular'] + (int) $t['passengers_discounted'];
        $limit = (float) $city->setting('rides.pool.max_detour_m');
        $trips = Booking::where('city_id', $city->id)->where('share_ok', true)->whereNotNull('active_driver_id')
            ->whereIn('status', ['accepted', 'driver_arriving', 'arrived', 'in_progress'])->limit(500)->get();
        $busy = Booking::whereIn('active_driver_id', $trips->pluck('active_driver_id'))->whereNotNull('active_driver_id')
            ->selectRaw('active_driver_id, count(*) n')->groupBy('active_driver_id')->pluck('n', 'active_driver_id');
        $trips = $trips->filter(fn ($b) => ($busy[$b->active_driver_id] ?? 0) === 1 && ! in_array($b->active_driver_id, $exclude, true)
            && $b->passengers_regular + $b->passengers_discounted + $party <= $max);
        if ($trips->isEmpty()) return collect();

        $drivers = Driver::onDuty($city)->whereIn('drivers.id', $trips->pluck('active_driver_id'))->get()->keyBy('id');
        return $trips->map(function (Booking $b) use ($drivers, $t, $limit, $radius) {
            $d = $drivers->get($b->active_driver_id);
            if (! $d || MapService::haversine($d->lat, $d->lng, $t['pickup_lat'], $t['pickup_lng']) > $radius) return null;
            $extra = $this->detour($b, $d, $t);
            return $extra !== null && $extra <= $limit ? ['driver' => $d, 'pool' => $b, 'detour' => $extra] : null;
        })->filter()->sortBy('detour')->take(3)->values();
    }

    /**
     * Extra metres the driver must travel to also carry the new trip, inserting its pickup and drop-off at the best
     * places in the current plan (straight-line × road factor). Null when the new passenger's own ride would be
     * much longer than going direct.
     */
    private function detour(Booking $b, Driver $d, array $t): ?float
    {
        $path = [[$d->lat, $d->lng]];
        if ($b->status !== 'in_progress') $path[] = [$b->pickup_lat, $b->pickup_lng];
        foreach ($b->stops ?? [] as $s) $path[] = [$s['lat'], $s['lng']];
        $path[] = [$b->dest_lat, $b->dest_lng];
        $len = fn (array $pts) => array_sum(array_map(fn ($i) => MapService::haversine($pts[$i][0], $pts[$i][1], $pts[$i + 1][0], $pts[$i + 1][1]),
            array_keys(array_slice($pts, 0, -1)))) * 1.3;
        $base = $len($path);
        $p = [$t['pickup_lat'], $t['pickup_lng']];
        $q = [$t['dest_lat'], $t['dest_lng']];
        $direct = MapService::haversine($p[0], $p[1], $q[0], $q[1]) * 1.3;
        $best = null;
        $n = count($path);
        for ($i = 1; $i <= $n; $i++) {
            for ($j = $i; $j <= $n; $j++) {
                $plan = array_merge(array_slice($path, 0, $i), [$p], array_slice($path, $i, $j - $i), [$q], array_slice($path, $j));
                $ride = $len(array_merge([$p], array_slice($path, $i, $j - $i), [$q]));
                if ($ride > $direct + (float) $b->city->setting('rides.pool.max_detour_m')) continue;
                $extra = $len($plan) - $base;
                if ($best === null || $extra < $best) $best = $extra;
            }
        }
        return $best;
    }

    /** Inside the transaction: lock the driver and confirm they can still take this ride. @return array|null booking columns */
    private function lockCandidate(City $city, array $c, array $trip): ?array
    {
        $driver = $c['driver'];
        if (! $c['pool']) {
            $locked = Driver::available($city)->whereKey($driver->id)->lockForUpdate()->first();
            return $locked ? ['driver_id' => $locked->id, 'active_driver_id' => $locked->id, 'driver_slot' => 1, 'pool_with_id' => null, 'pool_discount' => null] : null;
        }
        $locked = Driver::onDuty($city)->whereKey($driver->id)->lockForUpdate()->first();
        if (! $locked) return null;
        $mine = Booking::where('active_driver_id', $locked->id)->get();
        $host = $mine->first();
        if ($mine->count() !== 1 || $host->id !== $c['pool']->id || ! $host->share_ok || ! in_array($host->status, ['accepted', 'driver_arriving', 'arrived', 'in_progress'], true)) return null;
        if (\App\Models\FoodOrder::where('active_driver_id', $locked->id)->exists()) return null;
        $fare = $this->fare($city, $trip['distance_m'] ?? null, $trip['passengers_regular'], $trip['passengers_discounted'], count($trip['stops'] ?? []));
        return ['driver_id' => $locked->id, 'active_driver_id' => $locked->id, 'driver_slot' => $host->driver_slot === 1 ? 2 : 1,
            'pool_with_id' => $host->id, 'pool_discount' => $this->poolDiscount($city, $fare)];
    }

    private function poolDiscount(City $city, ?float $fare): ?float
    {
        return $fare ? round($fare * ((float) $city->setting('fare.pool_discount_pct') / 100)) : null;
    }

    /** Road route through every stop; fare per leg is not needed, only the total. */
    private function tripRoute(array &$data): array
    {
        $points = array_merge([[$data['pickup_lat'], $data['pickup_lng']]], array_map(fn ($s) => [$s['lat'], $s['lng']], $data['stops'] ?? []),
            [[$data['dest_lat'], $data['dest_lng']]]);
        $total = ['distance_m' => 0, 'duration_s' => 0, 'approximate' => false];
        for ($i = 0; $i < count($points) - 1; $i++) {
            $leg = $this->maps->route($points[$i][0], $points[$i][1], $points[$i + 1][0], $points[$i + 1][1]);
            $total['distance_m'] += (int) $leg['distance_m'];
            $total['duration_s'] += (int) $leg['duration_s'];
            $total['approximate'] = $total['approximate'] || $leg['approximate'];
        }
        $data['distance_m'] = $total['distance_m'];
        return $total;
    }

    private function tripAttributes(City $city, array $data, array $route): array
    {
        $stops = array_values(array_map(fn ($s) => ['lat' => (float) $s['lat'], 'lng' => (float) $s['lng'], 'address' => $s['address'] ?? null], $data['stops'] ?? []));
        return [
            'city_id' => $city->id,
            'pickup_lat' => $data['pickup_lat'], 'pickup_lng' => $data['pickup_lng'], 'pickup_address' => $data['pickup_address'] ?? null,
            'dest_lat' => $data['dest_lat'], 'dest_lng' => $data['dest_lng'], 'dest_address' => $data['dest_address'] ?? null,
            'stops' => $stops ?: null,
            'distance_m' => $route['distance_m'], 'duration_s' => $route['duration_s'], 'route_approximate' => $route['approximate'],
            'fare_estimate' => $this->fare($city, $route['distance_m'], $data['passengers_regular'], $data['passengers_discounted'], count($stops)),
            'passengers_regular' => $data['passengers_regular'], 'passengers_discounted' => $data['passengers_discounted'],
            'share_ok' => (bool) ($data['share_ok'] ?? false),
            'passenger_note' => $data['note'] ?? null,
        ];
    }

    private function tripFromBooking(Booking $b): array
    {
        return ['pickup_lat' => $b->pickup_lat, 'pickup_lng' => $b->pickup_lng, 'dest_lat' => $b->dest_lat, 'dest_lng' => $b->dest_lng,
            'stops' => $b->stops ?? [], 'share_ok' => $b->share_ok, 'distance_m' => $b->distance_m,
            'passengers_regular' => (int) $b->passengers_regular, 'passengers_discounted' => (int) $b->passengers_discounted];
    }

    private function tellDriver(Booking $b, string $title = 'New booking request'): void
    {
        $b->loadMissing('driver');
        if (! $b->driver) return;
        $this->notifier->notify($b->driver->user_id, 'booking.request', $b->pool_with_id ? 'Sabay request on your way' : $title,
            'Pickup: '.($b->pickup_address ?: 'see map'), ['booking_id' => $b->id]);
    }

    // ------------------------------------------------------------------ status changes

    /**
     * Apply a validated status transition. $role is the capacity the actor acts in:
     * passenger | driver | admin | system. Callers must already have checked the actor is a participant/authorised.
     */
    public function transition(Booking $booking, string $to, ?User $actor, string $role, ?string $reason = null): Booking
    {
        $from = null;
        $expiredNow = false;
        $updated = DB::transaction(function () use ($booking, $to, $actor, $role, $reason, &$from, &$expiredNow) {
            $b = Booking::whereKey($booking->id)->lockForUpdate()->firstOrFail();
            $from = $b->status;

            // A stale pending request is expired (and committed) first; the caller then gets an error.
            if ($b->status === 'pending' && $b->expires_at?->isPast() && $to !== 'expired') {
                $this->applyStatus($b, 'expired', 'system', null);
                $b->save();
                $expiredNow = true;
                return $b;
            }
            if (! $b->canTransition($to, $role)) {
                throw new DomainException("Cannot change booking from {$b->status} to {$to}.", 'invalid_transition', 409);
            }
            // Checked again under the lock: a driver whose offer has just moved to another driver can't accept,
            // reject or act on it (their request may have read the booking before it moved).
            if ($role === 'driver' && (! $b->driver_id || $b->driver_id !== $actor?->driver?->id)) {
                throw new DomainException('This ride is no longer assigned to you.', 'invalid_transition', 409);
            }
            // The passenger answers only an extra pickup fee the driver asked for; after asking, the driver waits for that answer.
            if ($role === 'passenger' && in_array($to, ['accepted', 'rejected'], true) && $b->pickup_fee_asked === null) {
                throw new DomainException('Your driver has not asked for a pickup fee.', 'invalid_transition', 409);
            }
            if ($role === 'driver' && $to === 'accepted' && $b->pickup_fee_asked !== null) {
                throw new DomainException('Waiting for the passenger to answer your pickup fee.', 'pickup_fee_pending', 409);
            }
            if ($to === 'accepted' && ! $b->driver->isEligible()) {
                throw new DomainException('Your driver authorization is not active.', 'driver_ineligible', 403);
            }

            $this->applyStatus($b, $to, $role, $reason);
            $b->save();
            if ($b->status === 'completed' && $role !== 'system') { // an auto-closed trip doesn't count as a real one
                Driver::whereKey($b->driver_id)->increment('trips_count');
            }
            // Sabay confirmed: the first passenger shares the trip now, so they get the discount too.
            if ($b->status === 'accepted' && $b->pool_with_id) {
                $host = Booking::whereKey($b->pool_with_id)->lockForUpdate()->first();
                if ($host && $host->isActive() && $host->pool_discount === null) {
                    $host->pool_discount = $this->poolDiscount($b->city, $host->fare_estimate);
                    $host->save();
                }
            }
            return $b;
        });

        if ($expiredNow) {
            $this->afterTransition($updated, 'pending', $updated->status, null, 'system', null);
            throw new DomainException('This booking request has expired.', 'booking_expired', 409);
        }
        $this->afterTransition($updated, $from, $updated->status, $actor, $role, $reason);
        return $updated->fresh(['driver.user', 'driver.vehicle']);
    }

    private function afterTransition(Booking $b, ?string $from, string $to, ?User $actor, string $role, ?string $reason): void
    {
        Audit::bookingStatus($b, $from, $to, $actor, $role, $reason);
        $this->notifyTransition($b, $to, $from, $role);
        if ($to === 'cancelled' && $b->passenger_strike) $this->reliability->afterStrike($b);
        if ($to === 'accepted') app(TripSharing::class)->autoShare($b);
        if ($to === 'rejected' && $b->driver_id && ! $b->scheduled_at) $this->skip($b->passenger_id, $b->driver_id);
        if (in_array($to, Booking::TERMINAL, true)) {
            app(TripSharing::class)->onTripEnd($b, $role);
            ArchiveBooking::dispatch($b->id);
        }
        if ($to === 'accepted' && $b->pool_with_id && ($host = Booking::find($b->pool_with_id)) && $host->isActive()) {
            $this->notifier->notify($host->passenger_id, 'booking.sabay', 'Sabay: one more passenger on the way',
                'Your driver will pick up another passenger along your route. You save ₱'.number_format((float) $host->pool_discount, 0).'.', ['booking_id' => $host->id]);
        }
        // A booked ride that a driver declined or dropped goes back to the queue (see applyStatus): try the next driver now.
        if ($to === 'scheduled' && $from !== 'scheduled') $this->dispatchScheduled($b->id);
    }

    private function applyStatus(Booking $b, string $to, string $role, ?string $reason): void
    {
        $from = $b->status;
        // Booked-ahead ride: if the driver declines, misses it or drops it, find another driver until the give-up time.
        $requeue = $b->scheduled_at && $b->driver_id && (
            (in_array($to, ['rejected', 'expired'], true) && $from === 'pending')
            // A checked no-show is the passenger's fault: no new driver, and the strike below applies.
            || ($to === 'cancelled' && $role === 'driver' && $reason !== PassengerReliability::NO_SHOW_REASON))
            && now()->lt($b->scheduled_at->copy()->addMinutes((int) $b->city->setting('rides.schedule.give_up_minutes')));
        if ($requeue) {
            $b->tried_driver_ids = array_values(array_unique(array_merge($b->tried_driver_ids ?? [], [$b->driver_id])));
            $b->forceFill(['status' => 'scheduled', 'driver_id' => null, 'active_passenger_id' => null, 'active_driver_id' => null,
                'driver_slot' => 1, 'pool_with_id' => null, 'pool_discount' => null, 'expires_at' => null, 'accepted_at' => null,
                'arriving_at' => null, 'arrived_at' => null, 'pickup_fee_asked' => null, 'pickup_fee_distance_m' => null, 'pickup_fee' => null]);
            return;
        }

        if ($to === 'cancelled') $b->passenger_strike = $this->reliability->strikeFor($b, $role, $reason);
        if ($to === 'accepted' && $role === 'passenger') $b->pickup_fee = $b->pickup_fee_asked;
        if ($to === 'rejected' && $role === 'passenger') $reason ??= 'Passenger declined the ₱'.number_format((float) $b->pickup_fee_asked, 0).' pickup fee';
        $b->status = $to;
        $stamp = ['accepted' => 'accepted_at', 'driver_arriving' => 'arriving_at', 'arrived' => 'arrived_at',
            'in_progress' => 'started_at', 'completed' => 'completed_at', 'cancelled' => 'cancelled_at',
            'rejected' => 'cancelled_at', 'expired' => 'cancelled_at'][$to] ?? null;
        if ($stamp) $b->{$stamp} = now();

        if (in_array($to, ['cancelled', 'rejected', 'expired'], true)) {
            $b->cancelled_by = $role;
            $b->cancel_reason = $reason ?? ['rejected' => 'Driver declined',
                'expired' => $b->pickup_fee_asked !== null ? 'Passenger did not answer the pickup fee' : 'No response from driver'][$to] ?? null;
        }
        if (in_array($to, Booking::TERMINAL, true)) {
            $b->active_passenger_id = null;   // releases the passenger and the driver for new bookings
            $b->active_driver_id = null;
            // The passenger's live position is only needed during the ride: don't keep it.
            $b->forceFill(['passenger_lat' => null, 'passenger_lng' => null, 'passenger_accuracy_m' => null, 'passenger_location_at' => null]);
        }
    }

    /**
     * Driver far from the pickup asks for an extra fee before accepting. The amount is checked here (steps, cap) and
     * only this stored amount can be agreed to: the passenger's app never sends a price. One ask per request.
     */
    public function askPickupFee(Booking $booking, Driver $driver, float $amount): Booking
    {
        $b = $booking->loadMissing('city');
        $s = $b->city->setting('rides.pickup_fee');
        if (empty($s['enabled'])) throw new DomainException('Pickup fees are not used in this city.', 'pickup_fee_disabled');
        $step = max(1, (int) $s['step']);
        if ($amount < $step || $amount > (float) $s['max'] || fmod($amount, $step) != 0) {
            throw new DomainException("Ask ₱{$step} to ₱{$s['max']}, in steps of ₱{$step}.", 'pickup_fee_invalid', 422);
        }
        if (! $driver->hasFreshLocation()) throw new DomainException('Turn on your location first.', 'location_stale', 409);
        $away = (int) round(MapService::haversine($driver->lat, $driver->lng, $b->pickup_lat, $b->pickup_lng));
        if ($away < (int) $s['min_distance_m']) {
            throw new DomainException('You are close to the pickup, so no extra fee. Accept or decline the ride.', 'pickup_fee_too_close', 409);
        }

        $expiredNow = false;
        $b = DB::transaction(function () use ($b, $driver, $amount, $away, $s, &$expiredNow) {
            $b = Booking::whereKey($b->id)->lockForUpdate()->firstOrFail();
            if ($b->driver_id !== $driver->id || $b->status !== 'pending') throw new DomainException('This ride is no longer waiting for you.', 'invalid_transition', 409);
            if ($b->expires_at?->isPast()) { $expiredNow = true; return $b; }
            if ($b->pickup_fee_asked !== null) throw new DomainException('You already asked for a pickup fee.', 'pickup_fee_asked', 409);
            if ($b->pool_with_id) throw new DomainException('A Sabay passenger is on your way, so there is no pickup fee.', 'pickup_fee_invalid', 409);
            $b->forceFill(['pickup_fee_asked' => $amount, 'pickup_fee_distance_m' => $away,
                'expires_at' => now()->addSeconds((int) $s['answer_seconds'])])->save();
            return $b;
        });
        if ($expiredNow) { $this->expireIfDue($b); throw new DomainException('This booking request has expired.', 'booking_expired', 409); }

        Audit::log('booking.pickup_fee_asked', $b, ['amount' => $amount, 'away_m' => $away], $driver->user);
        $this->notifier->notify($b->passenger_id, 'booking.pickup_fee', 'Your driver asks for a pickup fee',
            'The driver is '.number_format($away / 1000, 1).' km away and asks ₱'.number_format($amount, 0).' extra to come get you. Agree or decline in the app.', ['booking_id' => $b->id]);
        return $b;
    }

    /** The passenger agrees to (accepted) or declines (rejected, no strike) the pickup fee the driver asked for. */
    public function answerPickupFee(Booking $booking, User $passenger, bool $agree): Booking
    {
        return $this->transition($booking, $agree ? 'accepted' : 'rejected', $passenger, 'passenger');
    }

    private function skipped(int $passengerId): array
    {
        return array_keys(array_filter(\Cache::get("ride.skip.{$passengerId}", []), fn ($until) => $until > time()));
    }

    private function skip(int $passengerId, int $driverId): void
    {
        $list = array_filter(\Cache::get("ride.skip.{$passengerId}", []), fn ($until) => $until > time());
        $list[$driverId] = time() + 600;
        \Cache::put("ride.skip.{$passengerId}", $list, 600);
    }

    /** The driver waited at the pickup and the passenger never came: cancel with a no-show strike (checked by GPS). */
    public function noShow(Booking $booking, Driver $driver): Booking
    {
        $this->reliability->assertNoShowAllowed($booking, $driver);
        return $this->transition($booking, 'cancelled', $driver->user, 'driver', PassengerReliability::NO_SHOW_REASON);
    }

    /** Expire unanswered requests (scheduled every minute; also applied lazily on read). */
    public function expireDue(): int
    {
        $n = 0;
        Booking::where('status', 'pending')->where('expires_at', '<', now())->pluck('id')->each(function ($id) use (&$n) {
            try {
                $this->transition(Booking::find($id), 'expired', null, 'system');
                $n++;
            } catch (DomainException $e) {
                // already moved on
            }
        });
        return $n;
    }

    /**
     * A trip in progress whose driver went silent (phone dead, app closed) long after it should have ended is closed,
     * so the passenger can book again. Cash was paid in person; nothing is charged here.
     */
    public function closeAbandonedTrips(): int
    {
        $n = 0;
        Booking::where('status', 'in_progress')->where('started_at', '<', now()->subMinutes(60))->with('driver.city')->get()
            ->each(function (Booking $b) use (&$n) {
                // Never while an SOS is open: responders handle that trip.
                if (\App\Models\SosIncident::where('booking_id', $b->id)->whereIn('status', \App\Models\SosIncident::OPEN)->exists()) return;
                $expected = $b->started_at->copy()->addSeconds(max(1800, 3 * (int) $b->duration_s))->addMinutes(30);
                if (now()->lt($expected) || $b->driver?->location_at?->gt(now()->subMinutes(10))) return;
                try {
                    $this->transition($b, 'completed', null, 'system');
                    Audit::log('booking.auto_closed', $b, ['reason' => 'driver silent long after the expected arrival']);
                    $n++;
                } catch (DomainException $e) {
                    // already moved on
                }
            });
        return $n;
    }

    public function expireIfDue(Booking $b): Booking
    {
        if ($b->status === 'pending' && $b->expires_at?->isPast()) {
            try {
                return $this->transition($b, 'expired', null, 'system');
            } catch (DomainException $e) {
                return $b->fresh();
            }
        }
        return $b;
    }

    private function notifyTransition(Booking $b, string $to, ?string $from = null, string $role = ''): void
    {
        // A booked ride whose driver dropped it is being sent to another driver: say so (not "expired").
        if ($to === 'scheduled' && $from !== 'scheduled') {
            $this->notifier->notify($b->passenger_id, 'booking.requeued', 'Finding you another driver',
                'Your driver can\'t make it. We are sending your booked ride to another driver.', ['booking_id' => $b->id]);
            return;
        }
        if ($to === 'completed' && $role === 'system') {
            $this->notifier->notify($b->passenger_id, 'booking.auto_closed', 'Trip closed',
                'We lost contact with your driver long after the trip should have ended, so we closed it. If anything went wrong, use Report a problem or SOS.', ['booking_id' => $b->id]);
            return;
        }
        $passengerMsgs = [
            'accepted' => ['Driver accepted', 'Your tricycle is on the way.'],
            'rejected' => ['Driver unavailable', 'The driver declined. Please book again.'],
            'expired' => $b->scheduled_at ? ['No driver for your booked ride', 'We could not find a free driver in time. Please book again.']
                : ($b->pickup_fee_asked !== null ? ['Request closed', 'You did not answer the pickup fee in time. Please book again.']
                : ['No response', 'The driver did not respond. Please book again.']),
            'driver_arriving' => ['Driver approaching', 'Your driver is heading to your pickup point.'],
            'arrived' => ['Driver arrived', 'Your driver is at the pickup point.'],
            'in_progress' => ['Trip started', 'Have a safe trip.'],
            'completed' => ['Trip completed', 'Thank you for riding. Please rate your trip.'],
            'cancelled' => ['Booking cancelled', $b->cancel_reason],
        ];
        if (isset($passengerMsgs[$to]) && $b->cancelled_by !== 'passenger') {
            $this->notifier->notify($b->passenger_id, "booking.{$to}", $passengerMsgs[$to][0], $passengerMsgs[$to][1], ['booking_id' => $b->id]);
        }
        if ($b->driver && in_array($to, ['cancelled', 'expired'], true) && $b->cancelled_by !== 'driver') {
            $this->notifier->notify($b->driver->user_id, "booking.{$to}",
                $to === 'expired' ? 'Booking request expired' : 'Booking cancelled',
                $to === 'expired' && $b->pickup_fee_asked !== null ? 'The passenger did not answer your pickup fee.' : $b->cancel_reason, ['booking_id' => $b->id]);
        }
        // Answers to the driver's pickup fee.
        if ($b->driver && $role === 'passenger' && $to === 'rejected') {
            $this->notifier->notify($b->driver->user_id, 'booking.pickup_fee_declined', 'Pickup fee declined', 'The passenger declined your pickup fee, so the ride is closed.', ['booking_id' => $b->id]);
        }
        if ($b->driver && $role === 'passenger' && $to === 'accepted') {
            $this->notifier->notify($b->driver->user_id, 'booking.pickup_fee_agreed', 'Pickup fee agreed',
                'The passenger agreed to ₱'.number_format((float) $b->pickup_fee, 0).' extra. Head to the pickup.', ['booking_id' => $b->id]);
        }
    }

    /** Total fare for the party: per-head rate × regular riders, plus the discounted rate × students/seniors/PWDs, plus stops. */
    public function fare(City $city, ?int $meters, int $regular = 1, int $discounted = 0, int $stops = 0): ?float
    {
        $f = $city->setting('fare');
        if (! $meters || empty($f['display'])) return null;
        $km = $meters / 1000;
        $perHead = round($f['base'] + max(0, $km - $f['base_km']) * $f['per_km']);
        $discountedHead = $perHead * (1 - ($f['discount_pct'] ?? 0) / 100);
        return round($regular * $perHead + $discounted * $discountedHead + $stops * (float) ($f['stop_fee'] ?? 0));
    }

    /** Estimate for the booking screen (stops included). */
    public function estimate(City $city, array $data): array
    {
        $route = $this->tripRoute($data);
        $fare = $this->fare($city, $route['distance_m'], $data['passengers_regular'], $data['passengers_discounted'], count($data['stops'] ?? []));
        return $route + ['fare_estimate' => $fare, 'sabay_saving' => $city->setting('rides.pool.enabled') ? $this->poolDiscount($city, $fare) : null];
    }

    private function reference(City $city): string
    {
        return strtoupper($city->code).'-'.now()->format('ymd').'-'.strtoupper(Str::random(5));
    }

    private function isDuplicate(QueryException $e): bool
    {
        return ($e->errorInfo[1] ?? null) === 1062;
    }
}
