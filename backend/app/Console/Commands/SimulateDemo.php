<?php

namespace App\Console\Commands;

use App\Models\Booking;
use App\Models\Driver;
use Illuminate\Console\Command;

/**
 * DEVELOPMENT/DEMO ONLY. Keeps seeded demo drivers "online" by nudging their positions,
 * standing in for real phones sending GPS. Refuses to run in production.
 */
class SimulateDemo extends Command
{
    protected $signature = 'trike:simulate-demo {--once : one tick then exit} {--interval=5}';
    protected $description = '[DEMO] Move demo drivers around so the maps have live data';

    public function handle(): int
    {
        if (app()->environment('production')) {
            $this->error('Refusing to simulate drivers in production.');
            return self::FAILURE;
        }
        do {
            // Only drivers allowed to work (e.g. not the demo driver with an expired franchise).
            $all = Driver::with(['city', 'user', 'vehicle'])->where('driver_code', 'like', '%-D%')->where('status', 'active')->get();
            [$drivers, $blocked] = $all->partition(fn (Driver $d) => ! $d->ineligibilityReasons());
            $blocked->where('is_online', true)->each(fn (Driver $d) => $d->update(['is_online' => false]));
            foreach ($drivers as $d) {
                $booking = Booking::where('active_driver_id', $d->id)->first();
                $c = $d->city;
                [$lat, $lng] = [$d->lat ?? $c->map_center_lat, $d->lng ?? $c->map_center_lng];
                if ($booking && in_array($booking->status, ['accepted', 'driver_arriving', 'in_progress'], true)) {
                    // Drive toward the pickup (or destination once the trip started).
                    [$tLat, $tLng] = $booking->status === 'in_progress' ? [$booking->dest_lat, $booking->dest_lng] : [$booking->pickup_lat, $booking->pickup_lng];
                    $lat += max(-0.0006, min(0.0006, ($tLat - $lat) * 0.25));
                    $lng += max(-0.0006, min(0.0006, ($tLng - $lng) * 0.25));
                } elseif (! $booking) {
                    $lat += (mt_rand(-10, 10) / 10) * 0.0003;
                    $lng += (mt_rand(-10, 10) / 10) * 0.0003;
                    // Stay within ~3 km of the city centre.
                    $lat = $c->map_center_lat + max(-0.025, min(0.025, $lat - $c->map_center_lat));
                    $lng = $c->map_center_lng + max(-0.025, min(0.025, $lng - $c->map_center_lng));
                }
                $heading = (int) (rad2deg(atan2($lng - ($d->lng ?? $lng), $lat - ($d->lat ?? $lat))) + 360) % 360;
                $d->update(['is_online' => true, 'lat' => $lat, 'lng' => $lng, 'heading' => $heading, 'location_at' => now(), 'accuracy_m' => 8]);
            }
            $this->line(now()->format('H:i:s')." moved {$drivers->count()} demo drivers");
            if (! $this->option('once')) sleep((int) $this->option('interval'));
        } while (! $this->option('once'));
        return self::SUCCESS;
    }
}
