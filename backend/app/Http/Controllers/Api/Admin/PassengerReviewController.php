<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\Controller;
use App\Models\User;
use App\Services\PassengerReliability;
use App\Support\Audit;
use Illuminate\Http\Request;

/** Passengers held back by fake-booking protection: red-flagged for review, or paused from booking right now. */
class PassengerReviewController extends Controller
{
    public function __construct(private PassengerReliability $reliability) {}

    public function index(Request $request)
    {
        $actor = $request->user();
        return User::where('role', 'passenger')
            ->when(! $actor->isSuperAdmin(), fn ($q) => $q->where('city_id', $actor->city_id))
            ->where(fn ($q) => $q->whereNotNull('red_flag_at')->orWhere('booking_paused_until', '>', now()))
            ->orderByRaw('red_flag_at IS NULL')->orderByDesc('red_flag_at')->orderByDesc('booking_paused_until')
            ->limit(200)->get()
            ->map(fn (User $u) => ['id' => $u->id, 'name' => $u->name, 'phone' => $u->maskedPhone(), 'status' => $u->status,
                'joined' => $u->created_at?->toDateString()] + $this->reliability->summary($u))
            ->values();
    }

    /** clear: lift the flag and any pause. suspend: close the account (signs it out everywhere). */
    public function decide(Request $request, User $user)
    {
        if ($user->role !== 'passenger') abort(404);
        $this->ensureCity($request->user(), $user->city_id);
        $d = $request->validate(['decision' => 'required|in:clear,suspend', 'note' => 'nullable|string|max:200']);
        if ($d['decision'] === 'clear') {
            // A fresh start: earlier strikes and today's fake-GPS count no longer count toward the next flag.
            $user->forceFill(['red_flag_at' => null, 'red_flag_reason' => null, 'booking_paused_until' => null, 'strikes_cleared_at' => now()])->save();
            \Illuminate\Support\Facades\Cache::forget("fakegps:{$user->id}");
        } else {
            $user->forceFill(['status' => 'suspended'])->save();
            $user->tokens()->delete();
        }
        Audit::log("passenger.review_{$d['decision']}", $user, ['note' => $d['note'] ?? null]);
        return ['id' => $user->id, 'status' => $user->status] + $this->reliability->summary($user->fresh());
    }
}
