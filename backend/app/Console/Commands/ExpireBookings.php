<?php

namespace App\Console\Commands;

use App\Services\BookingService;
use App\Services\FoodService;
use Illuminate\Console\Command;

class ExpireBookings extends Command
{
    protected $signature = 'trike:expire-bookings';
    protected $description = 'Expire booking requests the driver did not answer in time, unanswered food orders, and mark silent drivers offline';

    public function handle(BookingService $bookings, FoodService $food): int
    {
        $n = $bookings->expireDue();
        $sent = $bookings->dispatchDue();   // rides booked ahead whose pickup time is near
        $f = $food->expireDue();
        $closed = $bookings->closeAbandonedTrips();   // trips stuck in progress with a silent driver
        // Drivers whose heartbeat stopped long ago are switched offline (they are already hidden once stale).
        $off = \App\Models\Driver::where('is_online', true)->where('location_at', '<', now()->subMinutes(30))
            ->whereNotExists(fn ($q) => $q->from((new \App\Models\Booking)->getTable())->whereColumn('bookings.active_driver_id', 'drivers.id'))
            ->whereNotExists(fn ($q) => $q->from((new \App\Models\FoodOrder)->getTable())->whereColumn('food_orders.active_driver_id', 'drivers.id'))
            ->update(['is_online' => false]);
        $this->info("Dispatched {$sent} booked ride(s). Expired {$n} booking(s) and {$f} food order(s); closed {$closed} abandoned trip(s); set {$off} silent driver(s) offline.");
        return self::SUCCESS;
    }
}
