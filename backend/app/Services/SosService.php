<?php

namespace App\Services;

use App\Exceptions\DomainException;
use App\Models\Booking;
use App\Models\SosIncident;
use App\Models\User;
use App\Support\Audit;
use Illuminate\Database\QueryException;
use Illuminate\Support\Str;

/**
 * SOS lifecycle. Incidents are written synchronously to the main DB and their trail to the audit DB.
 * Incidents are never deleted; passengers may cancel only within the configured window, and the record stays.
 */
class SosService
{
    public const GRACE_MINUTES_AFTER_TRIP = 15;

    public function __construct(private Notifier $notifier) {}

    /** @return array{0: SosIncident, 1: bool} */
    public function trigger(User $passenger, array $data): array
    {
        if ($existing = SosIncident::where('client_ref', $data['client_ref'])->first()) {
            if ($existing->passenger_id !== $passenger->id) {
                throw new DomainException('Invalid emergency reference.', 'sos_ref_conflict', 409);
            }
            return [$existing, false];
        }

        $booking = Booking::with(['driver.user', 'driver.vehicle'])->where('passenger_id', $passenger->id)
            ->whereKey($data['booking_id'])->first();
        $eligible = $booking && ($booking->isActive()
            || (in_array($booking->status, ['completed', 'cancelled'], true)
                && ($booking->completed_at ?? $booking->cancelled_at)?->gt(now()->subMinutes(self::GRACE_MINUTES_AFTER_TRIP))));
        if (! $eligible) {
            throw new DomainException('SOS is available during an active booking. For emergencies call the numbers shown.', 'sos_no_active_booking', 422);
        }

        // One open alarm per trip: pressing SOS again returns it (responders get one alert, not many).
        // Pressing again is a signal too: it undoes an earlier "I'm safe", adds the position, and re-alerts responders
        // (at most once a minute).
        if ($open = SosIncident::where('booking_id', $booking->id)->whereIn('status', SosIncident::OPEN)->first()) {
            $open->forceFill(['passenger_cancelled_at' => null, 'passenger_cancel_reason' => null])->save();
            if (isset($data['lat'], $data['lng'])) {
                $open->locations()->create(['source' => 'passenger', 'lat' => $data['lat'], 'lng' => $data['lng'], 'accuracy_m' => isset($data['accuracy']) ? min(65535, (int) $data['accuracy']) : null]);
            }
            if (\Illuminate\Support\Facades\Cache::add("sos-again:{$open->id}", 1, 60)) {
                Audit::sos($open, 'pressed_again', ['notes' => 'The passenger pressed SOS again'], $passenger);
                $this->notifier->notifyStaff($open->city_id, 'sos.view', 'sos.new', 'SOS AGAIN '.$open->reference,
                    'The passenger pressed SOS again. Open the SOS console now.', ['sos_id' => $open->id]);
            }
            return [$open, false];
        }

        $d = $booking->driver;
        try {
            $incident = SosIncident::create([
                'city_id' => $booking->city_id,
                'reference' => 'SOS-'.now()->format('ymd').'-'.strtoupper(Str::random(4)),
                'client_ref' => $data['client_ref'],
                'booking_id' => $booking->id,
                'passenger_id' => $passenger->id,
                'driver_id' => $d?->id,
                'driver_code' => $d?->driver_code,
                'driver_name' => $d?->user?->name,
                'plate_no' => $d?->vehicle?->plate_no,
                'lat' => $data['lat'] ?? null,
                'lng' => $data['lng'] ?? null,
                'accuracy_m' => isset($data['accuracy']) ? min(65535, (int) $data['accuracy']) : null,
                'driver_lat' => $d?->lat,
                'driver_lng' => $d?->lng,
                'driver_location_at' => $d?->location_at,
                // The phone's own time (an SOS sent late from a weak signal), kept within the last 30 minutes and never in the future.
                'triggered_at' => isset($data['triggered_at']) ? \Carbon\Carbon::parse($data['triggered_at'])->max(now()->subMinutes(30))->min(now()) : now(),
                'status' => 'new',
            ]);
        } catch (QueryException $e) {
            if (($e->errorInfo[1] ?? null) === 1062) {
                return [SosIncident::where('client_ref', $data['client_ref'])->firstOrFail(), false];
            }
            throw $e;
        }

        if ($incident->lat !== null) {
            $incident->locations()->create(['source' => 'passenger', 'lat' => $incident->lat, 'lng' => $incident->lng, 'accuracy_m' => $incident->accuracy_m]);
        }

        Audit::sos($incident, 'triggered', ['to_status' => 'new', 'notes' => "Booking {$booking->reference}"], $passenger);
        // Push text deliberately excludes passenger identity and coordinates.
        $this->notifier->notifyStaff($incident->city_id, 'sos.view', 'sos.new', 'SOS ALERT '.$incident->reference,
            'Plate '.($incident->plate_no ?? 'unknown').'. Open the SOS console now.', ['sos_id' => $incident->id]);
        $this->notifier->notify($passenger, 'sos.received', 'SOS received',
            "Reference {$incident->reference}. Responders have been alerted.", ['sos_id' => $incident->id]);
        // Family and friends the passenger trusts can follow the trip right away.
        app(TripSharing::class)->onSos($booking);

        return [$incident, true];
    }

    /**
     * The passenger says they are safe. Within the cancel window (an accidental press) the incident resolves itself;
     * after it, the incident stays open and flagged so a responder verifies with the passenger and resolves it.
     * Either way the record is kept.
     */
    public function passengerCancel(SosIncident $sos, User $passenger, string $reason): SosIncident
    {
        if ($sos->passenger_cancelled_at || ! in_array($sos->status, SosIncident::OPEN, true)) return $sos;
        $window = $sos->city->setting('sos_cancel_window_seconds');
        $quick = $sos->created_at->gte(now()->subSeconds($window));

        $sos->passenger_cancelled_at = now();
        $sos->passenger_cancel_reason = $reason;
        if ($quick) {
            $from = $sos->status;
            $sos->status = 'resolved';
            $sos->resolved_at = now();
            $sos->resolution = "Cancelled by the passenger within {$window}s: {$reason}";
        }
        $sos->save();

        Audit::sos($sos, 'passenger_cancel', ['notes' => $reason], $passenger);
        if ($quick) {
            Audit::sos($sos, 'status', ['from_status' => $from, 'to_status' => 'resolved', 'notes' => 'Auto-resolved: cancelled within the cancel window'], $passenger);
        }
        $this->notifier->notifyStaff($sos->city_id, 'sos.view', 'sos.cancel_request',
            "SOS {$sos->reference}: passenger cancelled",
            $quick ? 'Cancelled right after sending. Resolved automatically.' : 'Verify with the passenger, then resolve the incident.',
            ['sos_id' => $sos->id]);
        return $sos;
    }

    public function updateStatus(SosIncident $sos, User $actor, string $to, ?string $notes = null, bool $falseAlarm = false): SosIncident
    {
        $order = array_flip(SosIncident::STATUSES);
        if ($sos->status === 'closed') {
            throw new DomainException('This incident is closed.', 'sos_closed', 409);
        }
        if ($order[$to] < $order[$sos->status]) {
            throw new DomainException("Cannot move incident back from {$sos->status} to {$to}.", 'invalid_transition', 409);
        }
        if (in_array($to, ['resolved', 'closed'], true) && ! trim((string) $notes) && ! $sos->resolution) {
            throw new DomainException('Record the actions taken before resolving.', 'notes_required');
        }

        $from = $sos->status;
        $sos->status = $to;
        if ($to === 'acknowledged' || ! $sos->acknowledged_at) $sos->acknowledged_at ??= now();
        if ($to === 'resolved') $sos->resolved_at = now();
        if ($to === 'closed') { $sos->closed_at = now(); $sos->resolved_at ??= now(); }
        if (in_array($to, ['resolved', 'closed'], true) && $notes) $sos->resolution = $notes;
        if ($falseAlarm && ! $sos->false_alarm) {
            $sos->false_alarm = true;
            $sos->passenger()->increment('false_sos_count');
        }
        $sos->save();

        Audit::sos($sos, 'status', ['from_status' => $from, 'to_status' => $to, 'notes' => $notes], $actor);

        $msg = ['acknowledged' => 'Your SOS has been seen by responders.', 'assigned' => 'A responder has been assigned.',
            'responding' => 'Responders are on the way.', 'resolved' => 'Your SOS incident has been resolved.'][$to] ?? null;
        if ($msg) {
            $this->notifier->notify($sos->passenger_id, 'sos.update', "SOS {$sos->reference}", $msg, ['sos_id' => $sos->id]);
        }
        return $sos;
    }

    public function assign(SosIncident $sos, User $actor, User $officer): SosIncident
    {
        if ($sos->status === 'closed') throw new DomainException('This incident is closed.', 'sos_closed', 409);
        if (! $officer->hasPermission('sos.manage') || ! $officer->canAccessCity($sos->city_id)) {
            throw new DomainException('That user cannot respond to incidents in this city.', 'invalid_officer');
        }
        $from = $sos->status;
        $sos->assigned_to = $officer->id;
        $sos->acknowledged_at ??= now();
        if (array_search($sos->status, SosIncident::STATUSES) < array_search('assigned', SosIncident::STATUSES)) {
            $sos->status = 'assigned';
        }
        $sos->save();
        Audit::sos($sos, 'assigned', ['from_status' => $from, 'to_status' => $sos->status, 'notes' => "Assigned to {$officer->name} (#{$officer->id})"], $actor);
        $this->notifier->notify($officer, 'sos.assigned', "You are assigned to {$sos->reference}", 'Open the SOS console.', ['sos_id' => $sos->id]);
        $this->notifier->notify($sos->passenger_id, 'sos.update', "SOS {$sos->reference}", 'A responder has been assigned.', ['sos_id' => $sos->id]);
        return $sos;
    }
}
