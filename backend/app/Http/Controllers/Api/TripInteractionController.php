<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DomainException;
use App\Models\Booking;
use App\Models\Driver;
use App\Models\Message;
use App\Models\Rating;
use App\Models\SafetyReport;
use App\Services\Notifier;
use App\Support\Audit;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Chat, ratings and safety reports: all restricted to booking participants. */
class TripInteractionController extends Controller
{
    public function __construct(private Notifier $notifier) {}

    private function participantBooking(Request $request, Booking $booking): Booking
    {
        if (! $booking->isParticipant($request->user())) {
            Audit::security('authz.not_participant', ['booking_id' => $booking->id], 'warning');
            abort(404);
        }
        return $booking;
    }

    public function messages(Request $request, Booking $booking)
    {
        $b = $this->participantBooking($request, $booking);
        $after = (int) $request->query('after', 0);
        $me = $request->user()->id;
        Message::where('booking_id', $b->id)->where('sender_id', '!=', $me)->whereNull('read_at')->update(['read_at' => now()]);
        return ['messages' => Message::where('booking_id', $b->id)->where('id', '>', $after)->orderBy('id')->limit(200)->get()
            ->map(fn ($m) => ['id' => $m->id, 'body' => $m->body, 'mine' => $m->sender_id === $me,
                'read' => (bool) $m->read_at, 'created_at' => $m->created_at->toIso8601String()]),
            'can_send' => $b->isActive() && $b->status !== 'pending'];
    }

    public function sendMessage(Request $request, Booking $booking)
    {
        $b = $this->participantBooking($request, $booking);
        if (! $b->isActive() || $b->status === 'pending') {
            throw new DomainException('Messaging is available only during an accepted, active booking.', 'chat_closed', 409);
        }
        $d = $request->validate(['body' => 'required|string|max:500']);
        $user = $request->user();
        $m = Message::create(['booking_id' => $b->id, 'sender_id' => $user->id, 'body' => strip_tags(trim($d['body']))]);

        $recipient = $user->id === $b->passenger_id ? $b->driver->user_id : $b->passenger_id;
        // Shown in the phone's notification bar: sender's first name (or role) and the message itself.
        $from = strtok((string) $user->name, ' ') ?: ($user->id === $b->passenger_id ? 'Your passenger' : 'Your driver');
        $this->notifier->notify($recipient, 'message.new', $from, $m->body, ['booking_id' => $b->id]);
        return response()->json(['message' => ['id' => $m->id, 'body' => $m->body, 'mine' => true, 'read' => false,
            'created_at' => $m->created_at->toIso8601String()]], 201);
    }

    public function rate(Request $request, Booking $booking)
    {
        $b = $this->participantBooking($request, $booking);
        if ($b->status !== 'completed') {
            throw new DomainException('Only completed trips can be rated.', 'not_ratable', 409);
        }
        $d = $request->validate(['stars' => 'required|integer|between:1,5', 'comment' => 'nullable|string|max:500']);
        $user = $request->user();
        $isPassenger = $user->id === $b->passenger_id;
        $rateeId = $isPassenger ? $b->driver->user_id : $b->passenger_id;

        try {
            $rating = DB::transaction(function () use ($b, $user, $isPassenger, $rateeId, $d) {
                $rating = Rating::create([
                    'booking_id' => $b->id, 'city_id' => $b->city_id, 'rater_id' => $user->id, 'ratee_id' => $rateeId,
                    'rater_role' => $isPassenger ? 'passenger' : 'driver', 'stars' => $d['stars'],
                    'comment' => isset($d['comment']) ? strip_tags($d['comment']) : null,
                ]);
                if ($isPassenger) self::refreshDriverRating($b->driver_id);
                return $rating;
            });
        } catch (QueryException $e) {
            if (($e->errorInfo[1] ?? null) === 1062) throw new DomainException('You already rated this trip.', 'already_rated', 409);
            throw $e;
        }
        Audit::log('rating.submitted', $rating, ['stars' => $rating->stars]);
        return response()->json(['rating' => $rating->only(['id', 'stars', 'comment'])], 201);
    }

    public static function refreshDriverRating(int $driverId): void
    {
        $driver = Driver::find($driverId);
        $stats = Rating::where('ratee_id', $driver->user_id)->where('rater_role', 'passenger')->where('moderation_status', 'visible')
            ->selectRaw('AVG(stars) avg, COUNT(*) cnt')->first();
        $driver->update(['rating_avg' => round((float) $stats->avg, 2), 'rating_count' => (int) $stats->cnt]);
    }

    public function report(Request $request)
    {
        $d = $request->validate([
            'booking_id' => ['nullable', 'integer', 'exists:'.config('database.default').'.'.(new \App\Models\Booking)->getTable().',id'],
            'category' => 'required|in:abusive,suspicious,overcharging,unsafe_driving,other',
            'details' => 'required|string|max:2000',
        ]);
        $user = $request->user();
        $subject = null;
        if (! empty($d['booking_id'])) {
            $b = $this->participantBooking($request, Booking::findOrFail($d['booking_id']));
            $subject = $user->id === $b->passenger_id ? $b->driver?->user_id : $b->passenger_id;
        }
        $report = SafetyReport::create([
            'city_id' => $user->city_id ?? $this->cityFor($user)->id, 'booking_id' => $d['booking_id'] ?? null,
            'reporter_id' => $user->id, 'subject_user_id' => $subject, 'category' => $d['category'], 'details' => strip_tags($d['details']),
        ]);
        Audit::log('safety_report.created', $report, ['category' => $report->category]);
        $this->notifier->notifyStaff($report->city_id, 'drivers.manage', 'report.new', 'New safety report', ucfirst($report->category), ['report_id' => $report->id]);
        return response()->json(['id' => $report->id, 'message' => 'Report submitted. The city office will review it.'], 201);
    }

    public function notifications(Request $request)
    {
        $q = \App\Models\AppNotification::where('user_id', $request->user()->id);
        if ($after = (int) $request->query('after')) $q->where('id', '>', $after);
        // Each carries the screen it opens, so the apps can show it as a phone notification and open it on tap.
        $user = $request->user();
        $notifier = app(\App\Services\Notifier::class);
        $rows = $q->latest('id')->limit(30)->get()->each(fn ($n) => $n->setAttribute('url', $notifier->urlFor($user, $n->type, $n->data ?? [])));
        return ['notifications' => $rows, 'unread' =>
            \App\Models\AppNotification::where('user_id', $request->user()->id)->whereNull('read_at')->count()];
    }

    public function readNotifications(Request $request)
    {
        \App\Models\AppNotification::where('user_id', $request->user()->id)->whereNull('read_at')->update(['read_at' => now()]);
        return response()->noContent();
    }
}
