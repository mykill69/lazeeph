<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\Concerns\Tabular;
use App\Http\Controllers\Api\Controller;
use App\Http\Presenters\BookingView;
use App\Models\Audit\BookingStatusLog;
use App\Models\Booking;
use App\Services\BookingService;
use App\Support\Audit;
use Illuminate\Http\Request;

class BookingController extends Controller
{
    use Tabular;

    public function index(Request $request)
    {
        $q = Booking::visibleTo($request->user(), $request->integer('city_id') ?: null)->with(['passenger', 'driver.user', 'driver.vehicle', 'driver.city']);
        if ($s = $request->query('status')) $s === 'active' ? $q->active() : $q->where('status', $s);
        if ($from = $request->query('from')) $q->whereDate('created_at', '>=', $from);
        if ($to = $request->query('to')) $q->whereDate('created_at', '<=', $to);
        if ($term = $request->query('q')) {
            $q->where(fn ($w) => $w->where('reference', 'like', "%{$term}%")
                ->orWhere('pickup_address', 'like', "%{$term}%")->orWhere('dest_address', 'like', "%{$term}%")
                ->orWhereHas('driver', fn ($d) => $d->where('driver_code', 'like', "%{$term}%"))
                ->orWhereHas('driver.vehicle', fn ($v) => $v->where('plate_no', 'like', "%{$term}%")));
        }
        return $this->tablePage($request, $q->latest(), ['reference' => 'reference', 'booked' => 'created_at', 'distance' => 'distance_m', 'status' => 'status'])
            ->through(fn ($b) => BookingView::forAdmin($b));
    }

    public function show(Request $request, Booking $booking)
    {
        $this->ensureCity($request->user(), $booking->city_id);
        Audit::log('booking.viewed', $booking);
        return BookingView::forAdmin($booking) + [
            'timeline' => BookingStatusLog::where('booking_id', $booking->id)->orderBy('id')->get(),
            'message_count' => $booking->messages()->count(),
            'sos' => $booking->sosIncidents()->get(['id', 'reference', 'status']),
        ];
    }

    public function cancel(Request $request, Booking $booking, BookingService $bookings)
    {
        $this->ensureCity($request->user(), $booking->city_id);
        $d = $request->validate(['reason' => 'required|string|max:200']);
        return BookingView::forAdmin($bookings->transition($booking, 'cancelled', $request->user(), 'admin', 'Admin: '.$d['reason']));
    }
}
