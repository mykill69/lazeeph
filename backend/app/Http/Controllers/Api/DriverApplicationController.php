<?php

namespace App\Http\Controllers\Api;

use App\Models\City;
use App\Models\DriverApplication;
use App\Models\Vehicle;
use App\Services\Notifier;
use App\Services\OtpService;
use App\Support\Audit;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/** Public driver accreditation application. Files go to the private disk, never the web root. */
class DriverApplicationController extends Controller
{
    public function store(Request $request, Notifier $notifier)
    {
        $data = $request->validate([
            'city' => 'required|exists:cities,slug',
            'full_name' => 'required|string|max:120',
            'phone' => 'required|string|max:20',
            'address' => 'required|string|max:255',
            'barangay_id' => 'nullable|integer|exists:barangays,id',
            'license_no' => 'required|string|max:40',
            'license_expiry' => 'required|date|after:today',
            'plate_no' => 'required|string|max:20',
            'body_no' => 'nullable|string|max:20',
            'franchise_no' => 'required|string|max:40',
            'franchise_expiry' => 'nullable|date|after:today',
            'vehicle_make' => 'nullable|string|max:60',
            'vehicle_color' => 'nullable|string|max:40',
            'photo' => 'required|image|mimes:jpg,jpeg,png,webp|max:4096',
            'vehicle_photo' => 'required|image|mimes:jpg,jpeg,png,webp|max:4096',
            'documents' => 'nullable|array|max:6',
            'documents.*' => 'file|mimes:jpg,jpeg,png,webp,pdf|max:6144',
        ]);

        $city = City::where('slug', $data['city'])->firstOrFail();
        $phone = OtpService::normalizePhone($data['phone']);
        if (! $phone) throw ValidationException::withMessages(['phone' => 'Enter a valid PH mobile number.']);
        $plate = strtoupper(preg_replace('/\s+/', '', $data['plate_no']));

        if (DriverApplication::where('phone', $phone)->whereIn('status', ['pending', 'needs_documents'])->exists()) {
            throw ValidationException::withMessages(['phone' => 'An application for this number is already being reviewed.']);
        }
        if (Vehicle::where('plate_no', $plate)->exists()) {
            throw ValidationException::withMessages(['plate_no' => 'This plate number is already registered to an accredited driver.']);
        }

        $dir = 'applications/'.now()->format('Y/m');
        $docs = collect($request->file('documents', []))->map(fn ($f) => [
            'label' => Str::limit($f->getClientOriginalName(), 80), 'path' => \App\Support\SecureFile::put($f, $dir),
        ])->values()->all();

        $app = DriverApplication::create([
            'city_id' => $city->id,
            'reference' => 'APP-'.strtoupper($city->code).'-'.strtoupper(Str::random(6)),
            'full_name' => $data['full_name'],
            'phone' => $phone,
            'address' => $data['address'],
            'barangay_id' => $data['barangay_id'] ?? null,
            'license_no' => strtoupper($data['license_no']),
            'license_expiry' => $data['license_expiry'],
            'plate_no' => $plate,
            'body_no' => $data['body_no'] ?? null,
            'franchise_no' => strtoupper($data['franchise_no']),
            'franchise_expiry' => $data['franchise_expiry'] ?? null,
            'vehicle_make' => $data['vehicle_make'] ?? null,
            'vehicle_color' => $data['vehicle_color'] ?? null,
            'photo_path' => \App\Support\SecureFile::put($request->file('photo'), $dir),
            'vehicle_photo_path' => \App\Support\SecureFile::put($request->file('vehicle_photo'), $dir),
            'documents' => $docs,
        ]);

        Audit::log('application.submitted', $app, ['reference' => $app->reference], null, $city->id);
        $notifier->notifyStaff($city->id, 'applications.review', 'application.new', 'New driver application', $app->reference, ['application_id' => $app->id]);

        return response()->json([
            'reference' => $app->reference,
            'status' => $app->status,
            'message' => "Application received. Keep your reference number {$app->reference}. {$city->office_short_name} will contact you.",
        ], 201);
    }

    public function status(Request $request)
    {
        $d = $request->validate(['reference' => 'required|string|max:20', 'phone' => 'required|string|max:20']);
        $app = DriverApplication::where('reference', strtoupper($d['reference']))
            ->where('phone', OtpService::normalizePhone($d['phone']))->first();
        if (! $app) abort(404, 'No application matches that reference and phone number.');
        return ['reference' => $app->reference, 'status' => $app->status, 'notes' => $app->status === 'pending' ? null : $app->review_notes,
            'submitted_at' => $app->created_at->toIso8601String()];
    }
}
