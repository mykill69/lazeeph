<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\DomainException;
use App\Http\Controllers\Api\Concerns\Tabular;
use App\Http\Controllers\Api\Controller;
use App\Models\Audit\SosLog;
use App\Models\Barangay;
use App\Models\SosIncident;
use App\Models\User;
use App\Services\MapService;
use App\Support\Audit;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * The CTRAMO team: who is on the roster, where each officer is posted, who is on duty,
 * and what each officer has done on SOS incidents (read from the audit database).
 */
class TeamController extends Controller
{
    use Tabular;

    /** Actions on an incident that count as "took action" (views and passenger events are excluded). */
    private const SOS_ACTIONS = ['status', 'assigned', 'note'];

    public function index(Request $request)
    {
        $actor = $request->user();
        $cityId = $actor->isSuperAdmin() ? ($request->integer('city_id') ?: null) : $actor->city_id;

        $staff = User::staff()->with('postBarangay:id,name')
            // Platform administrators appear only to other platform administrators (their contact details stay private).
            ->when($cityId, fn ($q) => $q->where(fn ($w) => $w->where('city_id', $cityId)->when($actor->isSuperAdmin(), fn ($s) => $s->orWhere('role', 'super_admin'))))
            ->when(! $actor->isSuperAdmin(), fn ($q) => $q->where('role', '!=', 'super_admin'))
            ->orderByDesc('on_duty')->orderBy('name')->get();

        // Per-officer SOS activity in one grouped query on the audit DB.
        $stats = SosLog::whereIn('actor_id', $staff->pluck('id'))->whereIn('action', self::SOS_ACTIONS)
            ->when($cityId, fn ($q) => $q->where('city_id', $cityId))
            ->selectRaw("actor_id, COUNT(*) AS actions, COUNT(DISTINCT sos_incident_id) AS incidents,
                SUM(action = 'status' AND to_status = 'resolved') AS resolved, MAX(created_at) AS last_at")
            ->groupBy('actor_id')->get()->keyBy('actor_id');
        $openAssigned = SosIncident::whereIn('status', SosIncident::OPEN)->whereNotNull('assigned_to')
            ->selectRaw('assigned_to, COUNT(*) AS n')->groupBy('assigned_to')->pluck('n', 'assigned_to');

        return [
            'staff' => $staff->map(fn (User $u) => $this->row($u) + [
                'sos' => [
                    'incidents' => (int) ($stats[$u->id]->incidents ?? 0),
                    'actions' => (int) ($stats[$u->id]->actions ?? 0),
                    'resolved' => (int) ($stats[$u->id]->resolved ?? 0),
                    'open_assigned' => (int) ($openAssigned[$u->id] ?? 0),
                    'last_action_at' => isset($stats[$u->id]) ? \Carbon\Carbon::parse($stats[$u->id]->last_at)->toIso8601String() : null,
                ],
            ])->values(),
            'barangays' => $cityId ? Barangay::where('city_id', $cityId)->orderBy('name')->get(['id', 'name']) : [],
            'can_deploy' => $actor->hasPermission('staff.deploy'),
            'can_manage' => $actor->hasPermission('users.manage'),
            'assignable_roles' => $actor->hasPermission('users.manage') ? ManagementController::rolesAssignableBy($actor) : [],
        ];
    }

    public function deploy(Request $request, User $user)
    {
        $actor = $request->user();
        if (! $user->isStaff()) abort(404);
        if (! $actor->isSuperAdmin()) $this->ensureCity($actor, $user->city_id);
        // Only staff in the actor's own chain of command (never a higher rank, e.g. an emergency admin editing a city admin).
        if ($user->id !== $actor->id && ! in_array($user->role, ManagementController::roleList($actor), true)) abort(403);
        $d = $request->validate([
            'badge_no' => 'nullable|string|max:30',
            'post_name' => 'nullable|string|max:80',
            'post_barangay_id' => ['nullable', 'integer', Rule::exists('barangays', 'id')->where('city_id', $user->city_id)],
            'post_lat' => 'nullable|numeric|between:-90,90|required_with:post_lng',
            'post_lng' => 'nullable|numeric|between:-180,180|required_with:post_lat',
            'shift' => 'nullable|string|max:40',
            'on_duty' => 'sometimes|boolean',
        ]);
        if (isset($d['post_lat']) && $user->city) {
            $limit = $user->city->setting('service_radius_km') * 1000;
            if (MapService::haversine($user->city->map_center_lat, $user->city->map_center_lng, $d['post_lat'], $d['post_lng']) > $limit) {
                throw new DomainException('That post is outside the city service area.', 'outside_service_area');
            }
        }
        if (array_key_exists('on_duty', $d) && $d['on_duty'] !== $user->on_duty) $d['duty_changed_at'] = now();
        $user->update($d);
        Audit::log('staff.deployed', $user, ['fields' => array_keys($d)]);
        return $this->row($user->fresh('postBarangay'));
    }

    /** Any staff member can mark themselves on or off duty from the console header. */
    public function duty(Request $request)
    {
        $d = $request->validate(['on_duty' => 'required|boolean']);
        $user = $request->user();
        if ($user->on_duty !== $d['on_duty']) {
            $user->update(['on_duty' => $d['on_duty'], 'duty_changed_at' => now()]);
            Audit::log($d['on_duty'] ? 'staff.on_duty' : 'staff.off_duty', $user);
        }
        return ['on_duty' => $user->on_duty, 'duty_changed_at' => $user->duty_changed_at?->toIso8601String()];
    }

    /** Who took which action on which SOS incident, newest first. */
    public function sosActions(Request $request)
    {
        $actor = $request->user();
        $cityId = $actor->isSuperAdmin() ? ($request->integer('city_id') ?: null) : $actor->city_id;
        $page = SosLog::whereIn('action', self::SOS_ACTIONS)->whereNotNull('actor_id')
            ->when($cityId, fn ($q) => $q->where('city_id', $cityId))
            ->when($request->integer('actor_id'), fn ($q, $id) => $q->where('actor_id', $id))
            ->orderByDesc('id');
        // Logs live in the audit database: officer names and incident references are looked up first, then matched by id.
        $page = $this->tablePage($request, $page, ['at' => 'created_at', 'action' => 'action'], fn ($q, $s, $like) => $q->where(fn ($w) => $w
            ->where('notes', 'like', $like)
            ->orWhereIn('actor_id', User::where('name', 'like', $like)->limit(200)->pluck('id'))
            ->orWhereIn('sos_incident_id', SosIncident::where('reference', 'like', $like)->limit(200)->pluck('id'))), 30);

        $names = User::whereIn('id', $page->pluck('actor_id')->unique())->pluck('name', 'id');
        $refs = SosIncident::whereIn('id', $page->pluck('sos_incident_id')->unique())->pluck('reference', 'id');
        return $page->through(fn ($l) => [
            'id' => $l->id, 'at' => $l->created_at->toIso8601String(), 'action' => $l->action,
            'from' => $l->from_status, 'to' => $l->to_status, 'notes' => $l->notes,
            'actor' => ['id' => $l->actor_id, 'name' => $names[$l->actor_id] ?? "#{$l->actor_id}", 'role' => $l->actor_role],
            'incident' => ['id' => $l->sos_incident_id, 'reference' => $refs[$l->sos_incident_id] ?? null],
        ]);
    }

    private function row(User $u): array
    {
        return [
            'id' => $u->id, 'name' => $u->name, 'email' => $u->email, 'phone' => $u->phone, 'badge_no' => $u->badge_no,
            'role' => $u->role, 'status' => $u->status, 'city_id' => $u->city_id,
            'last_login_at' => $u->last_login_at?->toIso8601String(),
            'post' => [
                'name' => $u->post_name, 'barangay_id' => $u->post_barangay_id, 'barangay' => $u->postBarangay?->name,
                'lat' => $u->post_lat, 'lng' => $u->post_lng, 'shift' => $u->shift,
            ],
            'on_duty' => (bool) $u->on_duty,
            'duty_changed_at' => $u->duty_changed_at?->toIso8601String(),
        ];
    }
}
