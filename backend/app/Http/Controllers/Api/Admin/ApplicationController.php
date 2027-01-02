<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\DomainException;
use App\Http\Controllers\Api\Concerns\Tabular;
use App\Http\Controllers\Api\Controller;
use App\Models\Booking;
use App\Models\Driver;
use App\Models\DriverApplication;
use App\Models\User;
use App\Models\Vehicle;
use App\Services\Notifier;
use App\Support\Audit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class ApplicationController extends Controller
{
    use Tabular;

    public function index(Request $request)
    {
        $q = DriverApplication::visibleTo($request->user(), $request->integer('city_id') ?: null)->with('barangay');
        if ($s = $request->query('status')) $q->where('status', $s);
        if ($term = $request->query('q')) {
            $q->where(fn ($w) => $w->where('full_name', 'like', "%{$term}%")->orWhere('plate_no', 'like', "%{$term}%")
                ->orWhere('reference', 'like', "%{$term}%")->orWhere('phone', 'like', "%{$term}%"));
        }
        // Search stays the endpoint's own `q` above; the table adds rows per page and sorting.
        return $this->tablePage($request, $q->latest(), ['reference' => 'reference', 'applicant' => 'full_name', 'plate' => 'plate_no',
            'franchise' => 'franchise_no', 'license_expiry' => 'license_expiry', 'submitted' => 'created_at', 'status' => 'status'], null, 20);
    }

    public function show(Request $request, DriverApplication $application)
    {
        $this->ensureCity($request->user(), $application->city_id);
        $application->load(['barangay', 'reviewer:id,name', 'driver:id,application_id,driver_code']);
        Audit::log('application.viewed', $application);
        $files = [];
        if ($application->photo_path) $files[] = ['key' => 'photo', 'label' => 'Driver photo'];
        if ($application->vehicle_photo_path) $files[] = ['key' => 'vehicle_photo', 'label' => 'Vehicle photo'];
        foreach ($application->documents ?? [] as $i => $doc) $files[] = ['key' => "doc{$i}", 'label' => $doc['label']];
        return $application->toArray() + ['files' => $files];
    }

    public function file(Request $request, DriverApplication $application, string $key)
    {
        $this->ensureCity($request->user(), $application->city_id);
        $path = match (true) {
            $key === 'photo' => $application->photo_path,
            $key === 'vehicle_photo' => $application->vehicle_photo_path,
            str_starts_with($key, 'doc') => $application->documents[(int) substr($key, 3)]['path'] ?? null,
            default => null,
        };
        if (! \App\Support\SecureFile::exists($path)) abort(404);
        Audit::log('application.file_viewed', $application, ['file' => $key]);
        return \App\Support\SecureFile::response($path);
    }

    public function approve(Request $request, DriverApplication $application, Notifier $notifier)
    {
        $this->ensureCity($request->user(), $application->city_id);
        if (! in_array($application->status, ['pending', 'needs_documents'], true)) {
            throw new DomainException('Only pending applications can be approved.', 'invalid_state', 409);
        }
        $d = $request->validate(['notes' => 'nullable|string|max:1000', 'renewal_due' => 'nullable|date|after:today',
            'franchise_expiry' => 'nullable|date|after:today']);

        if (Vehicle::where('plate_no', $application->plate_no)->exists()) {
            throw new DomainException('This plate number is already registered to another driver.', 'plate_taken', 409);
        }
        $existing = User::where('phone', $application->phone)->first();
        if ($existing && $existing->role !== 'passenger') {
            throw new DomainException("This phone number already belongs to a {$existing->role} account.", 'phone_taken', 409);
        }
        // The form doesn't prove the phone is the applicant's: never revive a suspended account through it.
        if ($existing && $existing->status !== 'active') {
            throw new DomainException('This phone number belongs to a passenger account that is not active. Resolve that account first.', 'phone_taken', 409);
        }
        if ($existing && Booking::where('active_passenger_id', $existing->id)->exists()) {
            throw new DomainException('The applicant has an active passenger booking. Try again after it ends.', 'active_booking', 409);
        }

        $driver = DB::transaction(function () use ($application, $existing, $d, $request) {
            $user = $existing ?? new User();
            $user->fill(['name' => $application->full_name, 'phone' => $application->phone, 'role' => 'driver',
                'is_guest' => false, 'city_id' => $application->city_id, 'status' => 'active'])->save();

            $driver = Driver::create([
                'user_id' => $user->id, 'city_id' => $application->city_id, 'application_id' => $application->id,
                'driver_code' => 'TMP-'.Str::random(10), 'verify_token' => Str::random(40), 'status' => 'active',
                'license_no' => $application->license_no, 'license_expiry' => $application->license_expiry,
                'franchise_no' => $application->franchise_no,
                'franchise_expiry' => $d['franchise_expiry'] ?? $application->franchise_expiry,
                'accredited_at' => today(), 'renewal_due' => $d['renewal_due'] ?? today()->addYear(),
                'photo_path' => $application->photo_path,
            ]);
            // Official ID derived from the row id: unique without a separate sequence.
            $driver->update(['driver_code' => strtoupper($application->city->code).'-'.str_pad((string) $driver->id, 6, '0', STR_PAD_LEFT)]);
            Vehicle::create(['driver_id' => $driver->id, 'city_id' => $application->city_id, 'plate_no' => $application->plate_no,
                'body_no' => $application->body_no, 'make' => $application->vehicle_make, 'color' => $application->vehicle_color,
                'photo_path' => $application->vehicle_photo_path]);
            $application->update(['status' => 'approved', 'reviewer_id' => $request->user()->id,
                'review_notes' => $d['notes'] ?? null, 'reviewed_at' => now()]);
            return $driver;
        });

        Audit::log('application.approved', $application, ['driver_code' => $driver->driver_code]);
        $notifier->notify($driver->user_id, 'accreditation.approved', 'Driver application approved',
            "Your driver ID is {$driver->driver_code}. You can now sign in to the driver app.");
        return ['driver_id' => $driver->id, 'driver_code' => $driver->driver_code];
    }

    public function decide(Request $request, DriverApplication $application, string $decision)
    {
        $this->ensureCity($request->user(), $application->city_id);
        if (! in_array($decision, ['reject', 'request-documents'], true)) abort(404);
        if (! in_array($application->status, ['pending', 'needs_documents'], true)) {
            throw new DomainException('This application has already been decided.', 'invalid_state', 409);
        }
        $d = $request->validate(['notes' => 'required|string|max:1000']);
        $status = $decision === 'reject' ? 'rejected' : 'needs_documents';
        $application->update(['status' => $status, 'reviewer_id' => $request->user()->id, 'review_notes' => $d['notes'], 'reviewed_at' => now()]);
        Audit::log("application.{$status}", $application, ['notes' => $d['notes']]);
        return $application->fresh();
    }
}
