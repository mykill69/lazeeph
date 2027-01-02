<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Announcement;
use App\Models\AppNotification;
use App\Models\Promo;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;

/**
 * The passenger Inbox, in three parts:
 *   updates  personal messages (ride and order updates, vouchers earned, SOS updates, welcome); the app_notifications rows
 *   deals    store and LazeePH promos in the user's city: live now, and starting within 30 days
 *   news     announcements from the city or business admins
 * Chat messages are not repeated here; they live in each trip or order.
 * Unread: personal rows without read_at, plus deals and news newer than users.inbox_seen_at.
 */
class InboxController extends Controller
{
    /** Notification types that are chat, not updates. */
    private const CHAT = ['message.new', 'order.message'];
    public const CACHE_SECONDS = 60;

    public function index(Request $request)
    {
        $user = $request->user();
        $seen = $user->inbox_seen_at;
        $city = $this->cityFeed($user->city_id);
        $new = fn (string $at) => ! $seen || $at > $seen->toIso8601String();

        $updates = AppNotification::where('user_id', $user->id)->whereNotIn('type', self::CHAT)
            ->latest('id')->limit(50)->get()
            ->map(fn (AppNotification $n) => [
                'id' => 'n'.$n->id, 'kind' => $this->kindOf($n->type), 'title' => $n->title, 'body' => $n->body,
                'link' => $this->linkFor($n), 'at' => $n->created_at?->toIso8601String(), 'unread' => $n->read_at === null,
            ]);

        return [
            'updates' => $updates->values(),
            'news' => collect($city['news'])->map(fn ($a) => $a + ['unread' => $new($a['at'])])->values(),
            'deals' => [
                'live' => collect($city['live'])->map(fn ($d) => $d + ['unread' => $new($d['at'])])->values(),
                'upcoming' => collect($city['upcoming'])->map(fn ($d) => $d + ['unread' => $new($d['at'])])->values(),
            ],
            'unread' => $this->countUnread($user, $city),
        ];
    }

    /** Badge count for the tab bar (polled). */
    public function unread(Request $request)
    {
        $user = $request->user();
        return ['unread' => $this->countUnread($user, $this->cityFeed($user->city_id))];
    }

    /** Opening the Inbox marks everything in it as read. */
    public function read(Request $request)
    {
        $user = $request->user();
        AppNotification::where('user_id', $user->id)->whereNull('read_at')->whereNotIn('type', self::CHAT)->update(['read_at' => now()]);
        $user->forceFill(['inbox_seen_at' => now()])->save();
        return ['unread' => 0];
    }

    public static function forgetCity(?int $cityId): void
    {
        Cache::forget('inbox:city:'.($cityId ?? 'all'));
    }

    private function countUnread(User $user, array $city): int
    {
        $seen = $user->inbox_seen_at?->toIso8601String();
        $personal = AppNotification::where('user_id', $user->id)->whereNull('read_at')->whereNotIn('type', self::CHAT)->count();
        $shared = collect([...$city['news'], ...$city['live'], ...$city['upcoming']])->filter(fn ($x) => ! $seen || $x['at'] > $seen)->count();
        return min(99, $personal + $shared);
    }

    /** What everyone in a city sees; the same for every user, so cached briefly (one query set per city per minute). */
    private function cityFeed(?int $cityId): array
    {
        return Cache::remember('inbox:city:'.($cityId ?? 'all'), self::CACHE_SECONDS, function () use ($cityId) {
            $news = Announcement::liveFor($cityId)->latest('id')->limit(30)->get()
                ->sortByDesc(fn ($a) => $a->at())->map->view()->values()->all();
            $promos = Promo::with('merchant')->where('city_id', $cityId)->whereIn('kind', ['code', 'platform'])->where('active', true)
                ->where(fn ($q) => $q->whereNull('ends_at')->orWhere('ends_at', '>', now()))
                ->where(fn ($q) => $q->whereNull('starts_at')->orWhere('starts_at', '<=', now()->addDays(30)))
                ->latest('id')->limit(60)->get();
            $deal = fn (Promo $p) => $p->view() + [
                'at' => $p->created_at->toIso8601String(),
                'link' => $p->merchant_id ? '/ride/food/m/'.$p->merchant_id : '/ride/food',
                'store_type' => $p->merchant?->store_type,
            ];
            return [
                'news' => $news,
                'live' => $promos->filter->isLive()->map($deal)->values()->all(),
                'upcoming' => $promos->filter(fn ($p) => $p->starts_at && $p->starts_at->isFuture())->sortBy('starts_at')->map($deal)->values()->all(),
            ];
        });
    }

    private function kindOf(string $type): string
    {
        return match (true) {
            str_starts_with($type, 'booking.') => 'ride',
            str_starts_with($type, 'food.') => 'order',
            str_starts_with($type, 'promo.') => 'deal',
            str_starts_with($type, 'sos.') => 'safety',
            str_starts_with($type, 'ilista.') => 'ilista',
            default => 'system',
        };
    }

    private function linkFor(AppNotification $n): ?string
    {
        $d = $n->data ?? [];
        if (isset($d['food_order_id'])) return '/ride/food/orders/'.(int) $d['food_order_id'];
        if (isset($d['ilista_task_id'])) return '/ride/ilista/tasks/'.(int) $d['ilista_task_id'];
        if (isset($d['ilista_list_id'])) return '/ride/food/pabakal?list='.(int) $d['ilista_list_id'];
        if (str_starts_with($n->type, 'ilista.')) return '/ride/ilista'.(isset($d['ilista_page']) ? '/'.preg_replace('/[^a-z]/', '', (string) $d['ilista_page']) : '');
        if (isset($d['booking_id'])) return '/ride/book';
        if (str_starts_with($n->type, 'promo.')) return '/ride/account?deals=1';
        return null;
    }
}
