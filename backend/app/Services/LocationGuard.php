<?php

namespace App\Services;

use App\Exceptions\DomainException;
use App\Models\Driver;
use App\Models\Rider;
use App\Support\Audit;
use Illuminate\Support\Facades\Cache;

/**
 * Anti-spoofing for driver and rider locations, free and on our own server (no paid service):
 * - the Partner app reads Android's own "mock location" flag on each fix and sends it (mocked=true is a strike);
 * - teleports (kilometres in seconds) are strikes; smaller impossible jumps are dropped without a strike;
 * - fixes older than max_fix_age_seconds are dropped (replayed or stuck locations);
 * - a location reported as exactly 0 m accurate is dropped (real GPS is never perfect; fake-GPS apps often send 0).
 * Strikes within the window take the driver or rider offline for block_minutes and alert staff.
 * SOS and passenger locations are never blocked: an emergency must always get through.
 * Settings: city setting anti_spoof.
 */
class LocationGuard
{
    public function __construct(private Notifier $notifier) {}

    /**
     * Throws when this location must not be used. $in: mocked (bool), accuracy (m), fix_at (ms since epoch).
     * @param Driver|Rider $who
     */
    public function check(Driver|Rider $who, float $lat, float $lng, array $in): void
    {
        $kind = $who instanceof Driver ? 'driver' : 'rider';
        $s = $who->city->setting('anti_spoof');
        if (empty($s['enabled'])) return;

        if ($who->spoof_blocked_until?->isFuture()) {
            if ($who->is_online) $who->update(['is_online' => false]);
            throw new DomainException('Fake GPS was detected on this phone, so you are offline until '.$who->spoof_blocked_until->format('g:i A')
                .'. Remove any fake location app. The city office has been told.', 'location_blocked', 403,
                ['blocked_until' => $who->spoof_blocked_until->toIso8601String()]);
        }
        if (! empty($in['rooted']) && ($s['block_rooted'] ?? true)) {
            if ($who->is_online) $who->update(['is_online' => false]);
            Audit::security('location.rooted_device', ['kind' => $kind, 'id' => $who->id], 'info');
            throw new DomainException('For everyone\'s safety, LazeePH Partner cannot be used on a rooted phone (the same rule as banking apps). Please use a phone that is not rooted.', 'rooted_device', 403);
        }
        if (! empty($in['mocked'])) {
            $this->strike($who, $kind, 'mock_location', $s);
        }
        if (isset($in['fix_at']) && (now()->getTimestampMs() - (int) $in['fix_at']) > (int) $s['max_fix_age_seconds'] * 1000) {
            throw new DomainException('Old location ignored. Check that GPS is on.', 'stale_location', 422);
        }
        if (array_key_exists('accuracy', $in) && $in['accuracy'] !== null && (float) $in['accuracy'] <= 0) {
            Audit::security('location.zero_accuracy', ['kind' => $kind, 'id' => $who->id], 'info');
            throw new DomainException('This location does not look real. Turn off any fake location app.', 'suspicious_location', 422);
        }
        // Teleport: also checked against a last position up to 30 minutes old, so going quiet for a minute and then
        // "appearing" far away still counts (the speed is measured over the whole gap).
        if ($who->location_at && $who->lat !== null && $who->location_at->gt(now()->subMinutes(30))) {
            // Both fixes may be off by their stated accuracy (a rough network fix when going online): only the part
            // of the jump that GPS error can't explain counts.
            $err = min(5000, (float) ($in['accuracy'] ?? 0) + (float) ($who->accuracy_m ?? 0));
            $m = max(0, MapService::haversine($who->lat, $who->lng, $lat, $lng) - $err);
            $kmh = $m / max(1, now()->diffInSeconds($who->location_at)) * 3.6;
            if ($m > (int) $s['teleport_m'] && $kmh > (int) $s['teleport_kmh']) {
                $this->strike($who, $kind, 'teleport', $s, ['m' => (int) $m, 'kmh' => (int) $kmh]);
            }
            if ($who->hasFreshLocation() && $kmh > (int) ($s['max_kmh'][$kind] ?? 120)) {
                Audit::security('location.implausible_jump', ['kind' => $kind, 'kmh' => (int) $kmh], 'warning');
                throw new DomainException('Location jump ignored.', 'implausible', 422);
            }
        }
    }

    private function strike(Driver|Rider $who, string $kind, string $signal, array $s, array $extra = []): void
    {
        $key = "spoof:{$kind}:{$who->id}";
        Cache::add($key, 0, now()->addMinutes((int) $s['strike_window_minutes']));
        $n = Cache::increment($key);
        Audit::security('location.spoof_signal', ['kind' => $kind, 'id' => $who->id, 'signal' => $signal, 'count' => $n] + $extra, 'warning');

        if ($n >= (int) $s['strikes']) {
            Cache::forget($key);
            $until = now()->addMinutes((int) $s['block_minutes']);
            $who->forceFill(['spoof_blocked_until' => $until, 'is_online' => false])->save();
            $name = $who->user?->name ?? ucfirst($kind);
            $code = $who instanceof Driver ? $who->driver_code : ($who->rider_code ?? '#'.$who->id);
            Audit::security('location.spoof_blocked', ['kind' => $kind, 'id' => $who->id, 'until' => $until->toIso8601String()], 'critical');
            $this->notifier->notifyStaff($who->city_id, $kind === 'driver' ? 'drivers.manage' : 'riders.manage', 'location.spoof',
                'Fake GPS: '.$name, "{$name} ({$code}) was taken offline for {$s['block_minutes']} minutes after repeated fake-location signs.", []);
            $this->notifier->notify($who->user_id, 'location.blocked', 'You are offline',
                "Fake GPS was detected on your phone. You can go online again at {$until->format('g:i A')} once it is removed.");
            throw new DomainException("Fake GPS was detected, so you are offline until {$until->format('g:i A')}. The city office has been told.",
                'location_blocked', 403, ['blocked_until' => $until->toIso8601String()]);
        }
        throw new DomainException('Fake GPS detected. Turn off any fake location app, or you will be taken offline.', 'location_rejected', 422,
            ['warnings_left' => (int) $s['strikes'] - $n]);
    }
}
