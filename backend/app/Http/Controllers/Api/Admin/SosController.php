<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\Controller;
use App\Models\Audit\SosLog;
use App\Models\SosIncident;
use App\Models\User;
use App\Services\SosService;
use App\Support\Audit;
use Illuminate\Http\Request;

/** CTRAMO emergency console. Every detail view is itself logged (access audit trail). */
class SosController extends Controller
{
    public function __construct(private SosService $sos) {}

    public function index(Request $request)
    {
        $q = SosIncident::visibleTo($request->user(), $request->integer('city_id') ?: null)->with('assignee:id,name');
        $status = $request->query('status', 'open');
        if ($status === 'open') $q->whereIn('status', SosIncident::OPEN);
        elseif ($status !== 'all') $q->where('status', $status);
        return $q->latest()->paginate(25)->through(fn ($s) => $this->summary($s));
    }

    public function show(Request $request, SosIncident $sos)
    {
        $user = $request->user();
        $this->ensureCity($user, $sos->city_id);
        $sensitive = $user->hasPermission('sos.view_sensitive');
        // The console re-polls every few seconds: record one "viewed" entry per officer per 10 minutes, not one per poll.
        $recentlyViewed = SosLog::where('sos_incident_id', $sos->id)->where('actor_id', $user->id)->where('action', 'viewed')
            ->where('created_at', '>=', now()->subMinutes(10))->exists();
        if (! $recentlyViewed) Audit::sos($sos, 'viewed', ['notes' => $sensitive ? 'full details' : 'summary only'], $user);

        $sos->load(['booking', 'passenger', 'driver.user', 'driver.vehicle', 'assignee:id,name', 'locations']);
        $actors = User::whereIn('id', SosLog::where('sos_incident_id', $sos->id)->pluck('actor_id')->filter())->pluck('name', 'id');

        $data = $this->summary($sos) + [
            'booking' => ['id' => $sos->booking->id, 'reference' => $sos->booking->reference, 'status' => $sos->booking->status,
                'pickup' => $sos->booking->pickup_address, 'destination' => $sos->booking->dest_address],
            'driver' => ['driver_code' => $sos->driver_code, 'name' => $sos->driver_name, 'plate_no' => $sos->plate_no,
                'current' => $sos->driver && $sos->driver->lat ? ['lat' => $sos->driver->lat, 'lng' => $sos->driver->lng,
                    'at' => $sos->driver->location_at?->toIso8601String(), 'stale' => ! $sos->driver->hasFreshLocation()] : null],
            'resolution' => $sos->resolution,
            'false_alarm' => $sos->false_alarm,
            'log' => SosLog::where('sos_incident_id', $sos->id)->orderBy('id')->get()->map(fn ($l) => [
                'action' => $l->action, 'from' => $l->from_status, 'to' => $l->to_status, 'notes' => $l->notes,
                'actor' => $l->actor_id ? ($actors[$l->actor_id] ?? "#{$l->actor_id}") : 'system',
                'actor_role' => $l->actor_role, 'at' => $l->created_at->toIso8601String()]),
            'responders' => $user->hasPermission('sos.manage') ? User::staff()->where('status', 'active')
                ->where(fn ($q) => $q->where('city_id', $sos->city_id)->orWhere('role', 'super_admin'))->get()
                ->filter(fn ($u) => $u->hasPermission('sos.manage'))->map->only(['id', 'name', 'role'])->values() : [],
            'can_manage' => $user->hasPermission('sos.manage'),
            'sensitive' => $sensitive,
        ];

        if ($sensitive) {
            $data['passenger'] = ['name' => $sos->passenger->name, 'phone' => $sos->passenger->phone, 'is_guest' => $sos->passenger->is_guest,
                'emergency_contact' => $sos->passenger->emergency_contact, 'previous_false_alarms' => $sos->passenger->false_sos_count];
            $data['trigger'] = ['lat' => $sos->lat, 'lng' => $sos->lng, 'accuracy_m' => $sos->accuracy_m,
                'at' => $sos->triggered_at->toIso8601String(), 'approximate' => false];
            $data['driver']['at_trigger'] = $sos->driver_lat ? ['lat' => $sos->driver_lat, 'lng' => $sos->driver_lng,
                'at' => $sos->driver_location_at?->toIso8601String()] : null;
            $data['trail'] = $sos->locations->map(fn ($l) => ['source' => $l->source, 'lat' => $l->lat, 'lng' => $l->lng,
                'accuracy_m' => $l->accuracy_m, 'at' => $l->created_at->toIso8601String()])->values();
        } else {
            $data['trigger'] = ['lat' => $sos->lat !== null ? round($sos->lat, 3) : null, 'lng' => $sos->lng !== null ? round($sos->lng, 3) : null,
                'approximate' => true, 'at' => $sos->triggered_at->toIso8601String()];
        }
        return $data;
    }

    public function status(Request $request, SosIncident $sos)
    {
        $this->ensureCity($request->user(), $sos->city_id);
        $d = $request->validate(['status' => 'required|in:acknowledged,assigned,responding,resolved,closed',
            'notes' => 'nullable|string|max:2000', 'false_alarm' => 'boolean']);
        return $this->summary($this->sos->updateStatus($sos, $request->user(), $d['status'], $d['notes'] ?? null, (bool) ($d['false_alarm'] ?? false)));
    }

    public function assign(Request $request, SosIncident $sos)
    {
        $this->ensureCity($request->user(), $sos->city_id);
        $d = $request->validate(['user_id' => 'required|integer|exists:users,id']);
        return $this->summary($this->sos->assign($sos, $request->user(), User::findOrFail($d['user_id'])));
    }

    public function note(Request $request, SosIncident $sos)
    {
        $this->ensureCity($request->user(), $sos->city_id);
        $d = $request->validate(['notes' => 'required|string|max:2000']);
        Audit::sos($sos, 'note', ['notes' => $d['notes']]);
        return response()->json(['ok' => true], 201);
    }

    private function summary(SosIncident $s): array
    {
        return [
            'id' => $s->id, 'reference' => $s->reference, 'status' => $s->status, 'city_id' => $s->city_id,
            'plate_no' => $s->plate_no, 'driver_code' => $s->driver_code, 'driver_name' => $s->driver_name,
            'assigned_to' => $s->assignee?->only(['id', 'name']),
            'created_at' => $s->created_at->toIso8601String(),
            'acknowledged_at' => $s->acknowledged_at?->toIso8601String(),
            'resolved_at' => $s->resolved_at?->toIso8601String(),
            'passenger_cancelled' => (bool) $s->passenger_cancelled_at,
            'passenger_cancel_reason' => $s->passenger_cancel_reason,
        ];
    }
}
