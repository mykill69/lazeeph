<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\DomainException;
use App\Http\Controllers\Api\Concerns\Tabular;
use App\Http\Controllers\Api\Controller;
use App\Models\Booking;
use App\Models\Driver;
use App\Models\Rating;
use App\Models\User;
use App\Models\Vehicle;
use App\Services\BookingService;
use App\Services\Notifier;
use App\Support\Audit;
use Illuminate\Http\Request;

class DriverController extends Controller
{
    use Tabular;

    public function index(Request $request)
    {
        $q = Driver::visibleTo($request->user(), $request->integer('city_id') ?: null)->with(['user:id,name,phone,status', 'vehicle', 'city']);
        if ($s = $request->query('status')) $q->where('status', $s);
        if ($request->query('expiring')) {
            $q->where(fn ($w) => $w->where('license_expiry', '<=', today()->addDays(30))->orWhere('franchise_expiry', '<=', today()->addDays(30)));
        }
        if ($term = $request->query('q')) {
            $q->where(fn ($w) => $w->where('driver_code', 'like', "%{$term}%")
                ->orWhereHas('user', fn ($u) => $u->where('name', 'like', "%{$term}%"))
                ->orWhereHas('vehicle', fn ($v) => $v->where('plate_no', 'like', "%{$term}%")));
        }
        return $this->tablePage($request, $q->orderBy('driver_code'), [
            'code' => 'driver_code', 'status' => 'status', 'license_expiry' => 'license_expiry', 'franchise_expiry' => 'franchise_expiry',
            'rating' => 'rating_avg', 'trips' => 'trips_count',
            'name' => fn ($q, $dir) => $q->orderBy(User::select('name')->whereColumn('users.id', 'drivers.user_id'), $dir),
            'plate' => fn ($q, $dir) => $q->orderBy(Vehicle::select('plate_no')->whereColumn('vehicles.driver_id', 'drivers.id')->where('active', true)->limit(1), $dir),
        ])->through(fn (Driver $d) => $this->row($d));
    }

    public function show(Request $request, Driver $driver)
    {
        $this->ensureCity($request->user(), $driver->city_id);
        $driver->load(['user', 'vehicle', 'application:id,reference', 'city']);
        Audit::log('driver.viewed', $driver);
        return $this->row($driver) + [
            'license_no' => $driver->license_no,
            'verify_url' => $driver->verifyUrl(),
            'application_reference' => $driver->application?->reference,
            'bookings' => Booking::where('driver_id', $driver->id)->latest()->limit(15)->get()
                ->map(fn ($b) => $b->only(['id', 'reference', 'status', 'pickup_address', 'dest_address']) + ['created_at' => $b->created_at->toIso8601String()]),
            'ratings' => Rating::where('ratee_id', $driver->user_id)->latest()->limit(15)
                ->get(['id', 'stars', 'comment', 'moderation_status', 'flagged', 'created_at']),
            'stats' => [
                'completed' => Booking::where('driver_id', $driver->id)->where('status', 'completed')->count(),
                'cancelled_by_driver' => Booking::where('driver_id', $driver->id)->where('status', 'cancelled')->where('cancelled_by', 'driver')->count(),
                'rejected' => Booking::where('driver_id', $driver->id)->where('status', 'rejected')->count(),
                'expired' => Booking::where('driver_id', $driver->id)->where('status', 'expired')->count(),
            ],
        ];
    }

    public function setStatus(Request $request, Driver $driver, BookingService $bookings, Notifier $notifier)
    {
        $this->ensureCity($request->user(), $driver->city_id);
        $d = $request->validate(['status' => 'required|in:active,suspended,revoked', 'reason' => 'required|string|max:255']);
        if ($driver->status === 'revoked' && $d['status'] !== 'revoked' && ! $request->user()->hasPermission('city.settings')) {
            throw new DomainException('Only a city administrator can restore a revoked driver.', 'forbidden', 403);
        }
        $from = $driver->status;
        $driver->update(['status' => $d['status'], 'status_reason' => $d['reason'],
            'is_online' => $d['status'] === 'active' ? $driver->is_online : false]);

        // Immediate effect: release every ride not yet started (the passenger is free to book again, with no strike, since
        // staff cancelled it) and end the driver's app sessions. A trip already under way is left for staff to finish on
        // the Bookings page: the passenger is in the tricycle.
        $onTrip = 0;
        if ($d['status'] !== 'active') {
            foreach (Booking::where('active_driver_id', $driver->id)->whereIn('status', ['pending', 'accepted', 'driver_arriving', 'arrived'])->get() as $b) {
                $bookings->transition($b, 'cancelled', $request->user(), 'admin', 'Your driver is no longer available. Please book again.');
            }
            $onTrip = Booking::where('active_driver_id', $driver->id)->where('status', 'in_progress')->count();
            $driver->user->tokens()->delete();
        }
        Audit::log('driver.status_changed', $driver, ['from' => $from, 'to' => $d['status'], 'reason' => $d['reason'], 'trip_in_progress' => $onTrip]);
        $notifier->notify($driver->user_id, 'driver.status', 'Authorization '.$d['status'], $d['reason']);
        return $this->row($driver->fresh(['user', 'vehicle', 'city']));
    }

    public function updateCredentials(Request $request, Driver $driver)
    {
        $this->ensureCity($request->user(), $driver->city_id);
        $d = $request->validate([
            'license_no' => 'sometimes|string|max:40', 'license_expiry' => 'sometimes|date',
            'franchise_no' => 'sometimes|string|max:40', 'franchise_expiry' => 'sometimes|nullable|date',
            'renewal_due' => 'sometimes|nullable|date',
            'plate_no' => 'sometimes|string|max:20', 'body_no' => 'sometimes|nullable|string|max:20',
            'make' => 'sometimes|nullable|string|max:60', 'color' => 'sometimes|nullable|string|max:40',
        ]);
        $driver->update(collect($d)->only(['license_no', 'license_expiry', 'franchise_no', 'franchise_expiry', 'renewal_due'])->all());
        $v = collect($d)->only(['plate_no', 'body_no', 'make', 'color']);
        if ($v->isNotEmpty() && $driver->vehicle) {
            if ($v->has('plate_no')) $v['plate_no'] = strtoupper(preg_replace('/\s+/', '', $v['plate_no']));
            $driver->vehicle->update($v->all());
        }
        Audit::log('driver.credentials_updated', $driver, ['fields' => array_keys($d)]);
        return $this->row($driver->fresh(['user', 'vehicle', 'city']));
    }

    private function row(Driver $d): array
    {
        return [
            'id' => $d->id, 'driver_code' => $d->driver_code, 'name' => $d->user?->name, 'phone' => $d->user?->phone,
            'status' => $d->status, 'status_reason' => $d->status_reason,
            'plate_no' => $d->vehicle?->plate_no, 'body_no' => $d->vehicle?->body_no,
            'vehicle' => trim(($d->vehicle?->color ?? '').' '.($d->vehicle?->make ?? '')),
            'franchise_no' => $d->franchise_no,
            'license_expiry' => $d->license_expiry?->toDateString(), 'franchise_expiry' => $d->franchise_expiry?->toDateString(),
            'accredited_at' => $d->accredited_at?->toDateString(), 'renewal_due' => $d->renewal_due?->toDateString(),
            'is_online' => $d->is_online && $d->hasFreshLocation(),
            'rating_avg' => round($d->rating_avg, 2), 'rating_count' => $d->rating_count, 'trips_count' => $d->trips_count,
            'issues' => $d->ineligibilityReasons(),
            'photo_url' => $d->photo_path ? url('api/v1/media/driver/'.$d->verify_token) : null,
        ];
    }
}
