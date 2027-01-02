<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\DomainException;
use App\Http\Controllers\Api\Concerns\Tabular;
use App\Http\Controllers\Api\Controller;
use App\Models\City;
use App\Models\Promo;
use App\Models\PromoPayout;
use App\Models\PromoRedemption;
use App\Models\User;
use App\Services\PromoService;
use App\Support\Audit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Super admin: promos LazeePH runs and pays for (e.g. free delivery on a first order, for orders up to ₱250, this
 * month only). Always on the delivery fee and always inside a peso budget. The customer pays the rider less cash;
 * each delivered promo order becomes a payout LazeePH owes that rider, which staff pay and mark here.
 */
class PlatformPromoController extends Controller
{
    use Tabular;

    public function __construct(private PromoService $promos) {}

    public function index(Request $request)
    {
        $city = $this->city($request);
        $list = Promo::where('city_id', $city->id)->where('kind', 'platform')->latest()->get();
        $delivered = PromoRedemption::whereIn('promo_id', $list->pluck('id'))->where('status', 'used')
            ->selectRaw('promo_id, count(*) n')->groupBy('promo_id')->pluck('n', 'promo_id');
        // owed: what is still left to pay back; paid: everything settled, in cash or by covering fees.
        $payouts = PromoPayout::where('city_id', $city->id)->selectRaw("status, count(*) n, sum(CASE WHEN status = 'owed' THEN amount - used_amount ELSE amount END) total, sum(used_amount) by_fees")
            ->groupBy('status')->get()->keyBy('status');
        return [
            'city' => ['id' => $city->id, 'name' => $city->name],
            'cities' => $request->user()->isSuperAdmin() ? City::orderBy('name')->get(['id', 'name']) : [],
            'enabled' => (bool) $city->setting('promos.enabled'),
            'promos' => $list->map(fn (Promo $p) => $p->view(true) + ['delivered_uses' => (int) ($delivered[$p->id] ?? 0)])->values(),
            'payouts' => [
                'owed' => round((float) ($payouts['owed']->total ?? 0), 2), 'owed_count' => (int) ($payouts['owed']->n ?? 0),
                'paid' => round((float) ($payouts['paid']->total ?? 0), 2), 'paid_count' => (int) ($payouts['paid']->n ?? 0),
                'by_fees' => round((float) ($payouts['paid']->by_fees ?? 0) + (float) ($payouts['owed']->by_fees ?? 0), 2),
            ],
        ];
    }

    public function store(Request $request)
    {
        $d = $request->validate(self::rules(true));
        $city = $this->city($request);
        $promo = $this->save($city, $d, null, $request->user());
        return response()->json(['promo' => $promo->view(true)], 201);
    }

    public function update(Request $request, Promo $promo)
    {
        abort_unless($promo->isPlatform() && $request->user()->canAccessCity($promo->city_id), 404);
        $d = $request->validate(self::rules(false));
        return ['promo' => $this->save(City::findOrFail($promo->city_id), $d, $promo, $request->user())->view(true)];
    }

    public function payouts(Request $request)
    {
        $city = $this->city($request);
        $d = $request->validate(['status' => 'nullable|in:owed,paid', 'q' => 'nullable|string|max:60']);
        $query = PromoPayout::with('promo:id,title')->where('city_id', $city->id)
            ->when($d['status'] ?? null, fn ($q, $s) => $q->where('status', $s))
            ->when($d['q'] ?? null, fn ($q, $s) => $q->where(fn ($w) => $w->where('payee_name', 'like', '%'.addcslashes($s, '%_\\').'%')->orWhere('reference', $s)))
            ->latest('earned_at')->latest('id');
        $page = $this->tablePage($request, $query, ['date' => 'earned_at', 'payee' => 'payee_name', 'amount' => 'amount', 'status' => 'status']);
        // How many LazeePH-promo jobs each payee did in the last 7 days: a rider ordering to themselves from extra
        // SIM cards shows up as an unusual count here, before staff hand over cash.
        $week = PromoPayout::where('city_id', $city->id)->where('earned_at', '>=', now()->subDays(7))
            ->whereIn('payee_id', $page->getCollection()->pluck('payee_id')->unique())
            ->selectRaw("CONCAT(payee_type, ':', payee_id) k, count(*) n")->groupBy('payee_type', 'payee_id')->pluck('n', 'k');
        return $page->through(fn (PromoPayout $p) => $p->view() + ['payee_week' => (int) ($week["{$p->payee_type}:{$p->payee_id}"] ?? 0)]);
    }

    /** Staff paid the rider (cash at the office, or a transfer): mark it, with a receipt or reference number. */
    public function markPaid(Request $request, PromoPayout $payout)
    {
        abort_unless($request->user()->canAccessCity($payout->city_id), 404);
        $d = $request->validate(['payment_ref' => 'nullable|string|max:60']);
        $p = DB::transaction(function () use ($payout, $d, $request) {
            $p = PromoPayout::whereKey($payout->id)->lockForUpdate()->firstOrFail();
            if ($p->status !== 'owed') throw new DomainException('This payout is already paid.', 'payout_paid', 409);
            $p->update(['status' => 'paid', 'paid_at' => now(), 'paid_by' => $request->user()->id, 'payment_ref' => $d['payment_ref'] ?? null]);
            return $p;
        });
        Audit::log('promo.payout_paid', $p, ['amount' => round($p->amount - $p->used_amount, 2), 'ref' => $p->payment_ref]);
        return ['payout' => $p->load('promo:id,title')->view()];
    }

    public static function rules(bool $creating): array
    {
        $req = $creating ? 'required' : 'sometimes';
        return [
            'title' => "{$req}|string|min:3|max:80", 'code' => 'nullable|string|regex:/^[A-Za-z0-9-]{4,16}$/',
            'discount_type' => "{$req}|in:percent,fixed", 'value' => "{$req}|numeric|min:1|max:1000",
            'max_discount' => 'nullable|numeric|min:1|max:1000',
            'min_order' => 'nullable|numeric|min:0|max:100000', 'max_order' => 'nullable|numeric|min:1|max:100000',
            'services' => "{$req}|array|min:1", 'services.*' => 'in:'.implode(',', Promo::SERVICES),
            'auto_apply' => 'sometimes|boolean', 'first_order_only' => 'sometimes|boolean',
            'per_user' => 'sometimes|integer|min:1|max:10', 'max_uses' => 'nullable|integer|min:1|max:1000000',
            'budget' => "{$req}|numeric|min:1|max:10000000",
            'starts_at' => 'nullable|date', 'ends_at' => 'nullable|date'.($creating ? '|after:now' : ''), 'active' => 'sometimes|boolean',
        ];
    }

    private function save(City $city, array $d, ?Promo $promo, User $by): Promo
    {
        $get = fn (string $k) => array_key_exists($k, $d) ? $d[$k] : $promo?->{$k};
        if ($get('discount_type') === 'percent' && (float) $get('value') > 100) {
            throw new DomainException('A percent discount can be at most 100% (free delivery).', 'promo_too_big');
        }
        if ($get('max_order') !== null && (float) $get('max_order') < (float) ($get('min_order') ?? 0)) {
            throw new DomainException('The order cap must be at least the minimum order.', 'promo_range');
        }
        if ($get('starts_at') && $get('ends_at') && strtotime((string) $get('ends_at')) <= strtotime((string) $get('starts_at'))) {
            throw new DomainException('The end must be after the start.', 'promo_dates');
        }
        if ($promo && array_key_exists('budget', $d) && (float) $d['budget'] < $promo->given_total) {
            throw new DomainException('The budget can\'t be lower than the ₱'.number_format($promo->given_total, 2).' already given.', 'promo_budget');
        }
        if (! empty($d['code'])) {
            $d['code'] = strtoupper($d['code']);
            $taken = Promo::where('city_id', $city->id)->where('code', $d['code'])->when($promo, fn ($q) => $q->whereKeyNot($promo->id))->exists()
                || User::where('referral_code', $d['code'])->exists();
            if ($taken) throw new DomainException('That code is already used. Pick another.', 'code_taken');
        } else {
            unset($d['code']);   // blank: make one on create, keep it on edit
        }
        if (array_key_exists('min_order', $d)) $d['min_order'] = (float) ($d['min_order'] ?? 0);
        if ($get('first_order_only')) $d['per_user'] = 1;
        $d['services'] = array_values(array_unique($d['services'] ?? $promo?->services ?? Promo::SERVICES));

        if ($promo) {
            $promo->update($d);
        } else {
            $promo = Promo::create($d + ['city_id' => $city->id, 'kind' => 'platform', 'created_by' => $by->id,
                'code' => $d['code'] ?? $this->promos->uniqueCode($city->id, 'LZ'), 'min_order' => $d['min_order'] ?? 0]);
        }
        Audit::log('promo.platform_saved', $promo, collect($d)->only(['title', 'discount_type', 'value', 'budget', 'active', 'ends_at'])->all(), $by);
        return $promo->fresh();
    }

    private function city(Request $request): City
    {
        $u = $request->user();
        $id = $u->isSuperAdmin() ? ((int) $request->input('city_id') ?: City::where('slug', config('trike.default_city'))->value('id') ?: City::min('id')) : $u->city_id;
        return City::findOrFail($id);
    }
}
