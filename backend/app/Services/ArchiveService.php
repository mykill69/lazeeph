<?php

namespace App\Services;

use App\Models\Booking;
use App\Models\Trip;
use Illuminate\Support\Facades\DB;

/**
 * Archival protocol (cross-database, no distributed transaction):
 *   1. insertOrIgnore into transactions.trips — UNIQUE(booking_id) makes this idempotent.
 *   2. set bookings.archived_at in the main DB.
 * If step 2 fails after step 1, the reconcile command re-runs and step 1 is a no-op.
 * A booking is therefore archived exactly once even under retries.
 */
class ArchiveService
{
    public function archive(int $bookingId): bool
    {
        $b = Booking::with(['driver.user', 'driver.vehicle', 'passenger'])->find($bookingId);
        if (! $b || ! in_array($b->status, Booking::TERMINAL, true) || $b->archived_at) {
            return false;
        }

        $ended = $b->completed_at ?? $b->cancelled_at ?? $b->updated_at;
        $inserted = DB::connection('transactions')->table('trips')->insertOrIgnore([
            'booking_id' => $b->id,
            'reference' => $b->reference,
            'city_id' => $b->city_id,
            'passenger_id' => $b->passenger_id,
            'passenger_is_guest' => (bool) $b->passenger?->is_guest,
            'driver_id' => $b->driver_id,
            'driver_code' => $b->driver?->driver_code,
            'driver_name' => $b->driver?->user?->name,
            'plate_no' => $b->driver?->vehicle?->plate_no,
            'final_status' => $b->status,
            'dispatch_mode' => $b->dispatch_mode,
            'pickup_lat' => $b->pickup_lat, 'pickup_lng' => $b->pickup_lng, 'pickup_address' => $b->pickup_address,
            'dest_lat' => $b->dest_lat, 'dest_lng' => $b->dest_lng, 'dest_address' => $b->dest_address,
            'distance_m' => $b->distance_m,
            'duration_s' => $b->duration_s,
            'trip_seconds' => ($b->started_at && $b->completed_at) ? $b->completed_at->diffInSeconds($b->started_at) : null,
            'fare_estimate' => $b->fare_estimate,
            'pickup_fee' => $b->pickup_fee,
            'cancelled_by' => $b->cancelled_by,
            'cancel_reason' => $b->cancel_reason,
            'requested_at' => $b->created_at,
            'accepted_at' => $b->accepted_at,
            'started_at' => $b->started_at,
            'ended_at' => $ended,
            'archived_at' => now(),
        ]);

        if ($inserted) {
            $this->bumpDailySummary($b);
        }

        Booking::whereKey($b->id)->whereNull('archived_at')->update(['archived_at' => now()]);
        return (bool) $inserted;
    }

    private function bumpDailySummary(Booking $b): void
    {
        $col = $b->status; // completed|cancelled|rejected|expired
        $day = $b->created_at->toDateString();
        DB::connection('transactions')->statement(
            "INSERT INTO daily_summaries (city_id, day, {$col}, distance_m, created_at, updated_at)
             VALUES (?, ?, 1, ?, NOW(), NOW())
             ON DUPLICATE KEY UPDATE {$col} = {$col} + 1, distance_m = distance_m + VALUES(distance_m), updated_at = NOW()",
            [$b->city_id, $day, $b->status === 'completed' ? (int) $b->distance_m : 0]
        );
    }
}
