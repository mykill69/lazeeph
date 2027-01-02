<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\DomainException;
use App\Http\Controllers\Api\Concerns\Tabular;
use App\Http\Controllers\Api\Controller;
use App\Http\Presenters\FoodOrderView;
use App\Models\Ad;
use App\Models\AdRate;
use App\Models\AdStat;
use App\Models\City;
use App\Models\FoodOrder;
use App\Models\Merchant;
use App\Models\Promo;
use App\Models\PromoRedemption;
use App\Models\User;
use App\Services\FoodService;
use App\Services\OtpService;
use App\Support\Audit;
use App\Support\Media;
use App\Services\Notifier;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/** Business admin: Kaon merchants and orders (commerce.manage) and the ad inventory (ads.manage). */
class CommerceController extends Controller
{
    use Tabular;

    // ---------- Promos (run by stores; the Business office can switch one off) ----------

    public function promos(Request $request)
    {
        $city = $this->cityId($request);
        $q = Promo::with('merchant')->where('city_id', $city)->whereIn('kind', ['code', 'referral']);
        if ($request->query('status') === 'live') $q->where('active', true);
        $list = $q->latest()->limit(300)->get();
        $used = PromoRedemption::whereIn('promo_id', $list->pluck('id'))->where('status', 'used')
            ->selectRaw('promo_id, count(*) n, sum(amount) total')->groupBy('promo_id')->get()->keyBy('promo_id');
        return ['promos' => $list->map(fn (Promo $p) => $p->view(true) + [
            'owner_type' => 'store',
            'delivered_uses' => (int) ($used[$p->id]->n ?? 0), 'discount_given' => round((float) ($used[$p->id]->total ?? 0), 2),
        ])];
    }

    /** Switch a promo off (misleading, abusive or unpaid). The owner sees the note and can't switch it back on. */
    public function suspendPromo(Request $request, Promo $promo)
    {
        $this->guardCity($request, $promo->city_id);
        abort_if($promo->isPlatform(), 404);   // LazeePH's own promos are managed by the super admin
        $d = $request->validate(['suspend' => 'required|boolean', 'note' => 'required_if:suspend,true|nullable|string|max:200']);
        $promo->update($d['suspend'] ? ['active' => false, 'suspended_note' => $d['note']] : ['suspended_note' => null]);
        Audit::log($d['suspend'] ? 'promo.suspended' : 'promo.unsuspended', $promo, ['note' => $d['note'] ?? null]);
        return ['promo' => $promo->fresh('merchant')->view(true)];
    }

    private function cityId(Request $request): int
    {
        $u = $request->user();
        if (! $u->isSuperAdmin()) return $u->city_id;
        return (int) ($request->input('city_id') ?: City::where('slug', config('trike.default_city'))->value('id'));
    }

    private function guardCity(Request $request, ?int $cityId): void
    {
        if (! $request->user()->canAccessCity($cityId)) abort(404);
    }

    // ---------- Overview ----------

    public function overview(Request $request)
    {
        $city = $this->cityId($request);
        $orders = FoodOrder::anyKind()->where('city_id', $city); // food and Pasugo orders together
        $since = now()->subDays(29)->startOfDay();
        $adIds = Ad::where('city_id', $city)->pluck('id');
        return [
            'food' => [
                'open' => (clone $orders)->whereIn('status', FoodOrder::OPEN)->count(),
                'waiting_rider' => (clone $orders)->whereNull('driver_id')->whereNull('rider_id')->where(fn ($q) => $q->where(fn ($s) => $s->where('type', 'store')->whereIn('status', FoodOrder::CLAIMABLE))->orWhere(fn ($p) => $p->whereIn('type', ['pabakal', 'padala'])->where('status', 'placed')))->count(),
                'riders_online' => \App\Models\Rider::where('city_id', $city)->where('status', 'active')->where('is_online', true)->where('location_at', '>=', now()->subMinutes(5))->count(),
                'riders_pending' => \App\Models\Rider::where('city_id', $city)->where('status', 'pending')->count(),
                'today' => (clone $orders)->whereDate('created_at', today())->count(),
                'delivered_30d' => (clone $orders)->where('status', 'delivered')->where('delivered_at', '>=', $since)->count(),
                'gmv_30d' => (float) (clone $orders)->where('status', 'delivered')->where('delivered_at', '>=', $since)->sum('total'),
                'merchants' => Merchant::where('city_id', $city)->where('status', 'active')->count(),
                'merchants_open' => Merchant::where('city_id', $city)->where('status', 'active')->where('is_open', true)->count(),
            ],
            'ads' => [
                'live' => Ad::live($city, 'home')->count() + Ad::live($city, 'food')->where('placement', 'food')->count(),
                'impressions_30d' => (int) AdStat::whereIn('ad_id', $adIds)->where('date', '>=', $since)->sum('impressions'),
                'clicks_30d' => (int) AdStat::whereIn('ad_id', $adIds)->where('date', '>=', $since)->sum('clicks'),
                'revenue_paid' => (float) Ad::where('city_id', $city)->where('paid', true)->sum('contract_amount'),
                'revenue_unpaid' => (float) Ad::where('city_id', $city)->where('paid', false)->sum('contract_amount'),
            ],
        ];
    }

    // ---------- Merchants ----------

    public function merchants(Request $request)
    {
        $city = $this->cityId($request);
        return ['merchants' => Merchant::with('owner')->where('city_id', $city)->withCount(['orders as open_orders' => fn ($q) => $q->whereIn('status', FoodOrder::OPEN)])
            ->orderBy('name')->get()->map(fn (Merchant $m) => $m->card() + [
                'status' => $m->status, 'phone' => $m->phone, 'orders_count' => $m->orders_count, 'open_orders' => $m->open_orders,
                'owner' => $m->owner ? ['name' => $m->owner->name, 'phone' => $m->owner->phone] : null,
            ])];
    }

    /** Create a store and its owner's Store-app login (phone + OTP). */
    public function storeMerchant(Request $request)
    {
        $city = City::findOrFail($this->cityId($request));
        $d = $request->validate([
            'name' => 'required|string|max:80', 'category' => 'required|string|max:30', 'store_type' => 'nullable|in:food,grocery,pharmacy', 'tagline' => 'nullable|string|max:120',
            'address' => 'required|string|max:200', 'lat' => 'required|numeric|between:-90,90', 'lng' => 'required|numeric|between:-180,180',
            'phone' => 'nullable|string|max:20', 'prep_minutes' => 'nullable|integer|between:5,120', 'brand_color' => ['nullable', 'regex:/^#[0-9A-Fa-f]{6}$/'],
            'owner_name' => 'required|string|min:2|max:80', 'owner_phone' => 'required|string|max:20',
        ]);
        $phone = OtpService::normalizePhone($d['owner_phone']);
        if (! $phone) throw new DomainException('Enter a valid PH mobile number for the owner.', 'invalid_phone');
        $owner = User::where('phone', $phone)->first();
        if ($owner && $owner->role !== 'merchant') {
            throw new DomainException('That number already belongs to a '.str_replace('_', ' ', $owner->role).' account. Use another number for the store.', 'phone_in_use', 409);
        }
        if ($owner && Merchant::where('owner_id', $owner->id)->exists()) throw new DomainException('That owner already runs a store.', 'owner_has_store', 409);

        $m = DB::transaction(function () use ($d, $city, $phone, $owner) {
            $owner ??= User::create(['phone' => $phone, 'name' => $d['owner_name'], 'role' => 'merchant', 'city_id' => $city->id]);
            return Merchant::create([
                'city_id' => $city->id, 'owner_id' => $owner->id, 'name' => $d['name'], 'slug' => Str::slug($d['name']).'-'.Str::lower(Str::random(4)),
                'category' => $d['category'], 'store_type' => $d['store_type'] ?? 'food', 'tagline' => $d['tagline'] ?? null, 'address' => $d['address'], 'lat' => $d['lat'], 'lng' => $d['lng'],
                'phone' => $d['phone'] ?? $phone, 'prep_minutes' => $d['prep_minutes'] ?? 20, 'brand_color' => $d['brand_color'] ?? '#C24B06', 'is_open' => false,
            ]);
        });
        Audit::log('merchant.created', $m);
        return response()->json(['merchant' => $m->card()], 201);
    }

    public function updateMerchant(Request $request, Merchant $merchant)
    {
        $this->guardCity($request, $merchant->city_id);
        $d = $request->validate([
            'status' => 'sometimes|in:active,suspended', 'name' => 'sometimes|string|max:80', 'category' => 'sometimes|string|max:30', 'store_type' => 'sometimes|in:food,grocery,pharmacy',
            'tagline' => 'sometimes|nullable|string|max:120', 'address' => 'sometimes|string|max:200', 'phone' => 'sometimes|nullable|string|max:20',
            'lat' => 'sometimes|numeric|between:-90,90', 'lng' => 'sometimes|numeric|between:-180,180', 'brand_color' => ['sometimes', 'regex:/^#[0-9A-Fa-f]{6}$/'],
        ]);
        $merchant->update($d);
        if (($d['status'] ?? null) === 'suspended') $merchant->update(['is_open' => false]);
        Audit::log('merchant.updated', $merchant, ['fields' => array_keys($d)]);
        return ['merchant' => $merchant->card() + ['status' => $merchant->status]];
    }

    public function orders(Request $request)
    {
        $q = FoodOrder::anyKind()->with(FoodOrderView::WITH)->where('city_id', $this->cityId($request));
        if (in_array($t = $request->query('type'), ['store', 'pabakal', 'padala'], true)) $q->where('type', $t);
        $view = $request->query('view', 'open');
        if ($view === 'open') $q->whereIn('status', FoodOrder::OPEN);
        elseif ($view === 'problem') $q->whereIn('status', ['rejected', 'cancelled', 'expired']);
        if ($s = $request->query('q')) $q->where('reference', 'like', '%'.str_replace(['%', '_'], '', $s).'%');
        // q (order number) is handled above, so the table helper only adds rows per page and sorting.
        return $this->tablePage($request, $q->latest(), ['date' => 'created_at', 'order' => 'reference', 'status' => 'status', 'total' => 'total'])
            ->through(fn ($o) => FoodOrderView::make($o, 'admin'));
    }

    public function cancelOrder(Request $request, FoodOrder $order, FoodService $food)
    {
        $this->guardCity($request, $order->city_id);
        $reason = $request->validate(['reason' => 'required|string|max:200'])['reason'];
        return ['order' => FoodOrderView::make($food->transition($order, 'cancelled', $request->user(), 'admin', $reason), 'admin')];
    }

    /** The courier vanished after pickup and the customer confirms they got it: staff close the order (fee recorded). */
    public function deliverOrder(Request $request, FoodOrder $order, FoodService $food)
    {
        $this->guardCity($request, $order->city_id);
        $reason = $request->validate(['reason' => 'required|string|max:200'])['reason'];
        return ['order' => FoodOrderView::make($food->transition($order, 'delivered', $request->user(), 'admin', $reason), 'admin')];
    }

    // ---------- Ads ----------

    public function ads(Request $request)
    {
        $city = $this->cityId($request);
        $since = now()->subDays(29)->toDateString();
        $stats = AdStat::selectRaw('ad_id, SUM(impressions) i, SUM(clicks) c, SUM(CASE WHEN date >= ? THEN impressions ELSE 0 END) i30, SUM(CASE WHEN date >= ? THEN clicks ELSE 0 END) c30', [$since, $since])
            ->groupBy('ad_id')->get()->keyBy('ad_id');
        $names = User::whereIn('id', Ad::where('city_id', $city)->pluck('created_by')->filter()->unique())->pluck('name', 'id');
        return [
            'can_review' => $request->user()->hasPermission('ads.approve'),
            'can_set_rates' => $request->user()->hasPermission('ads.rates'),
            'types' => AdRate::TYPES, 'placements' => AdRate::PLACEMENTS,
            'rates' => AdRate::where('city_id', $city)->get(['advertiser_type', 'placement', 'per_day', 'per_week', 'per_month']),
            'ads' => Ad::where('city_id', $city)->orderByRaw("review_status = 'pending' DESC")->orderByDesc('active')->orderByDesc('id')->get()->map(function (Ad $a) use ($stats, $names) {
                $s = $stats->get($a->id);
                $state = $a->review_status === 'pending' ? 'in review' : ($a->review_status === 'rejected' ? 'rejected'
                    : (! $a->active ? 'paused' : ($a->ends_on && $a->ends_on->isPast() && ! $a->ends_on->isToday() ? 'ended'
                    : ($a->starts_on && $a->starts_on->isFuture() ? 'scheduled' : 'live'))));
                return $a->publicView() + [
                    'advertiser_type' => $a->advertiser_type, 'advertiser_contact' => $a->advertiser_contact,
                    'placement' => $a->placement, 'active' => $a->active, 'state' => $state, 'weight' => $a->weight,
                    'review_status' => $a->review_status, 'review_note' => $a->review_note, 'reviewed_at' => $a->reviewed_at?->toIso8601String(),
                    'created_by' => $names[$a->created_by] ?? null,
                    'starts_on' => $a->starts_on?->toDateString(), 'ends_on' => $a->ends_on?->toDateString(),
                    'contract_amount' => $a->contract_amount, 'paid' => $a->paid, 'paid_at' => $a->paid_at?->toIso8601String(),
                    'impressions' => (int) ($s->i ?? 0), 'clicks' => (int) ($s->c ?? 0),
                    'impressions_30d' => (int) ($s->i30 ?? 0), 'clicks_30d' => (int) ($s->c30 ?? 0),
                ];
            })];
    }

    public function storeAd(Request $request)
    {
        $d = $this->adData($request);
        $city = $this->cityId($request);
        $approver = $request->user()->hasPermission('ads.approve');
        // No price given: bill from the rate card.
        if (! array_key_exists('contract_amount', $d)) {
            $d['contract_amount'] = AdRate::quote($city, $d['advertiser_type'] ?? 'local_business', $d['placement'], $d['starts_on'] ?? null, $d['ends_on'] ?? null)['amount'];
        }
        $ad = Ad::create($d + ['city_id' => $city, 'created_by' => $request->user()->id,
            'review_status' => $approver ? 'approved' : 'pending', 'reviewed_by' => $approver ? $request->user()->id : null, 'reviewed_at' => $approver ? now() : null,
            'paid_at' => ! empty($d['paid']) ? now() : null]);
        if ($request->hasFile('image')) $ad->update(['image_path' => $this->storeImage($request, null)]);
        Audit::log('ad.created', $ad, ['review' => $ad->review_status]);
        if (! $approver) $this->askForReview($ad);
        return response()->json(['ad' => $ad->publicView() + ['review_status' => $ad->review_status]], 201);
    }

    /** POST (not PATCH) so the form can carry a new image as multipart. */
    public function updateAd(Request $request, Ad $ad)
    {
        $this->guardCity($request, $ad->city_id);
        $d = $this->adData($request, true);
        if (array_key_exists('paid', $d) && (bool) $d['paid'] !== $ad->paid) $d['paid_at'] = $d['paid'] ? now() : null;
        $ad->fill($d);
        $contentChanged = $ad->isDirty(array_diff(Ad::CONTENT, ['image'])) || $request->hasFile('image') || $request->boolean('remove_image');
        // Only the super admin approves what customers see: a Business admin's content edit goes back to review.
        if ($contentChanged && ! $request->user()->hasPermission('ads.approve')) {
            $ad->fill(['review_status' => 'pending', 'review_note' => null, 'reviewed_by' => null, 'reviewed_at' => null]);
        }
        $ad->save();
        if ($request->hasFile('image')) $ad->update(['image_path' => $this->storeImage($request, $ad->image_path)]);
        if ($request->boolean('remove_image') && $ad->image_path) {
            Media::delete($ad->image_path);
            $ad->update(['image_path' => null]);
        }
        Audit::log('ad.updated', $ad, ['review' => $ad->review_status]);
        if ($ad->wasChanged('review_status') && $ad->review_status === 'pending') $this->askForReview($ad);
        return ['ad' => $ad->fresh()->publicView()];
    }

    /** Super admin: approve or reject an ad's content before it can run. */
    public function reviewAd(Request $request, Ad $ad)
    {
        $this->guardCity($request, $ad->city_id);
        $d = $request->validate(['decision' => 'required|in:approve,reject', 'note' => 'nullable|string|max:200|required_if:decision,reject']);
        $ad->update(['review_status' => $d['decision'] === 'approve' ? 'approved' : 'rejected', 'review_note' => $d['note'] ?? null,
            'reviewed_by' => $request->user()->id, 'reviewed_at' => now()]);
        Audit::log('ad.reviewed', $ad, ['decision' => $d['decision'], 'note' => $d['note'] ?? null]);
        if ($ad->created_by && $ad->created_by !== $request->user()->id) {
            app(Notifier::class)->notify($ad->created_by, 'ad.reviewed', $d['decision'] === 'approve' ? 'Ad approved' : 'Ad not approved',
                $ad->advertiser.': '.($d['decision'] === 'approve' ? 'it can now run.' : ($d['note'] ?? '')), ['ad_id' => $ad->id, 'url' => '/admin/ads']);
        }
        return ['ad' => $ad->publicView() + ['review_status' => $ad->review_status]];
    }

    public function quoteAd(Request $request)
    {
        $d = $request->validate(['advertiser_type' => 'required|in:'.implode(',', array_keys(AdRate::TYPES)), 'placement' => 'required|in:all,home,food',
            'starts_on' => 'nullable|date', 'ends_on' => 'nullable|date']);
        return AdRate::quote($this->cityId($request), $d['advertiser_type'], $d['placement'], $d['starts_on'] ?? null, $d['ends_on'] ?? null);
    }

    /** Super admin: replace the city's rate card. */
    public function saveRates(Request $request)
    {
        $city = $this->cityId($request);
        $d = $request->validate(['rates' => 'required|array|max:30',
            'rates.*.advertiser_type' => 'required|in:'.implode(',', array_keys(AdRate::TYPES)), 'rates.*.placement' => 'required|in:all,home,food',
            'rates.*.per_day' => 'required|numeric|between:0,1000000', 'rates.*.per_week' => 'required|numeric|between:0,1000000', 'rates.*.per_month' => 'required|numeric|between:0,10000000']);
        DB::transaction(function () use ($d, $city) {
            foreach ($d['rates'] as $r) {
                AdRate::updateOrCreate(['city_id' => $city, 'advertiser_type' => $r['advertiser_type'], 'placement' => $r['placement']],
                    ['per_day' => $r['per_day'], 'per_week' => $r['per_week'], 'per_month' => $r['per_month']]);
            }
        });
        Audit::log('ad_rates.updated', null, ['city_id' => $city, 'lines' => count($d['rates'])]);
        return ['rates' => AdRate::where('city_id', $city)->get(['advertiser_type', 'placement', 'per_day', 'per_week', 'per_month'])];
    }

    private function askForReview(Ad $ad): void
    {
        User::where('role', 'super_admin')->where('status', 'active')->pluck('id')->each(fn ($id) => app(Notifier::class)->notify($id, 'ad.review',
            'Ad waiting for approval', $ad->advertiser.': '.$ad->headline, ['ad_id' => $ad->id, 'url' => '/admin/ads']));
    }

    public function deleteAd(Request $request, Ad $ad)
    {
        $this->guardCity($request, $ad->city_id);
        Media::delete($ad->image_path);
        $ad->delete();
        Audit::log('ad.deleted', null, ['ad_id' => $ad->id, 'advertiser' => $ad->advertiser]);
        return response()->noContent();
    }

    private function adData(Request $request, bool $partial = false): array
    {
        $req = $partial ? 'sometimes|' : '';
        $d = $request->validate([
            'advertiser' => $req.'required|string|max:80', 'advertiser_type' => 'sometimes|in:'.implode(',', array_keys(AdRate::TYPES)),
            'advertiser_contact' => 'sometimes|nullable|string|max:80', 'headline' => $req.'required|string|max:80', 'body' => 'sometimes|nullable|string|max:140',
            'cta_label' => 'sometimes|nullable|string|max:24',
            // Outside links must be https; in-app links are paths such as /ride/food/m/3.
            'link_url' => ['sometimes', 'nullable', 'string', 'max:500', 'regex:#^(https://|/(?!/))#'],
            'placement' => $req.'required|in:all,home,food', 'bg_color' => ['sometimes', 'regex:/^#[0-9A-Fa-f]{6}$/'],
            'starts_on' => 'sometimes|nullable|date', 'ends_on' => 'sometimes|nullable|date'.($request->filled('starts_on') ? '|after_or_equal:starts_on' : ''),
            'active' => 'sometimes|boolean', 'weight' => 'sometimes|integer|between:1,10',
            'contract_amount' => 'sometimes|numeric|between:0,10000000', 'paid' => 'sometimes|boolean',
            'image' => 'sometimes|image|mimes:jpg,jpeg,png,webp|max:4096',
        ]);
        unset($d['image']);
        // The price comes from the rate card, which only the super admin sets; only they may agree a different price.
        // Marking paid is a billing action.
        if (! $request->user()->hasPermission('ads.rates')) unset($d['contract_amount']);
        if (! $request->user()->hasPermission('billing.manage')) unset($d['paid']);
        return $d;
    }

    private function storeImage(Request $request, ?string $old): string
    {
        return Media::put($request->file('image'), $old);
    }
}
