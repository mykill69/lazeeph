<?php

namespace App\Http\Controllers\Api;

use App\Models\SosIncident;
use App\Services\SosService;
use Illuminate\Http\Request;

/** Passenger-side SOS. Submission is a plain HTTPS request with a client-generated UUID so retries are safe. */
class SosController extends Controller
{
    public function __construct(private SosService $sos) {}

    public function store(Request $request)
    {
        $d = $request->validate([
            'client_ref' => 'required|uuid',
            'booking_id' => 'required|integer',
            'lat' => 'nullable|numeric|between:-90,90',
            'lng' => 'nullable|numeric|between:-180,180',
            'accuracy' => 'nullable|numeric|min:0',
            'triggered_at' => 'nullable|date',
        ]);
        [$incident, $created] = $this->sos->trigger($request->user(), $d);
        return response()->json($this->view($incident), $created ? 201 : 200);
    }

    public function show(Request $request, SosIncident $sos)
    {
        $this->own($request, $sos);
        return $this->view($sos);
    }

    public function location(Request $request, SosIncident $sos)
    {
        $this->own($request, $sos);
        $d = $request->validate(['lat' => 'required|numeric|between:-90,90', 'lng' => 'required|numeric|between:-180,180', 'accuracy' => 'nullable|numeric|min:0']);
        if (in_array($sos->status, SosIncident::OPEN, true)) {
            $sos->locations()->create(['source' => 'passenger', 'lat' => $d['lat'], 'lng' => $d['lng'],
                'accuracy_m' => isset($d['accuracy']) ? min(65535, (int) $d['accuracy']) : null]);
        }
        return ['recorded' => in_array($sos->status, SosIncident::OPEN, true)];
    }

    public function cancel(Request $request, SosIncident $sos)
    {
        $this->own($request, $sos);
        $d = $request->validate(['reason' => 'required|string|max:200']);
        return $this->view($this->sos->passengerCancel($sos, $request->user(), $d['reason']));
    }

    private function own(Request $request, SosIncident $sos): void
    {
        if ($sos->passenger_id !== $request->user()->id) abort(404);
    }

    private function view(SosIncident $s): array
    {
        $window = $s->city->setting('sos_cancel_window_seconds');
        return [
            'id' => $s->id, 'reference' => $s->reference, 'status' => $s->status,
            'created_at' => $s->created_at->toIso8601String(),
            'cancel_until' => $s->passenger_cancelled_at ? null : $s->created_at->copy()->addSeconds($window)->toIso8601String(),
            'passenger_cancelled' => (bool) $s->passenger_cancelled_at,
            'emergency_contacts' => $s->city->emergency_contacts ?? [],
        ];
    }
}
