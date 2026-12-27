<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\Controller;
use App\Models\Ad;
use App\Models\City;
use App\Models\LedgerEntry;
use App\Models\Merchant;
use App\Models\Rider;
use App\Models\RiderGroup;
use App\Models\Statement;
use Carbon\CarbonImmutable;
use Carbon\CarbonPeriod;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Universal dashboard → LazeePH income: what the platform itself earns, per service, over time (super admin).
 *   Pabakal, Padala: the job fee per delivered job (ledger_entries, earned when delivered).
 *   Kaon: store commission + job fee on store orders (paused for now, so usually 0).
 *   Ads: ad contracts paid (by the date they were paid).
 *   Sakay: tricycle rides carry no fee yet, so always 0 (kept so the comparison is complete).
 * Counts and money only; no customer data.
 */
class IncomeController extends Controller
{
    public const SERVICES = ['sakay' => 'Sakay', 'pabakal' => 'Pabakal', 'padala' => 'Padala', 'kaon' => 'Kaon', 'ads' => 'Ads'];
    private const FMT = [
        'day' => ['%Y-%m-%d', 'Y-m-d', 'M j', '1 day'], 'week' => ['%x-W%v', 'o-\WW', '\W\k \o\f M j', '1 week'],
        'month' => ['%Y-%m', 'Y-m', 'M Y', '1 month'], 'year' => ['%Y', 'Y', 'Y', '1 year'],
    ];

    public function overview(Request $request)
    {
        [$from, $to, $by, $cid] = $this->window($request);
        $span = $from->diffInDays($to);
        $prevTo = $from->subSecond();
        $prevFrom = $prevTo->subDays($span)->startOfDay();

        $totals = $this->totals($from, $to, $cid);
        $previous = $this->totals($prevFrom, $prevTo, $cid);
        $sum = array_sum($totals);

        $fees = fn () => Statement::query()->when($cid, fn ($q) => $q->where('city_id', $cid));
        $ads = fn () => Ad::query()->when($cid, fn ($q) => $q->where('city_id', $cid));

        return [
            'scope' => ['city' => $cid ? City::find($cid, ['id', 'name']) : null, 'cities' => City::orderBy('name')->get(['id', 'name'])],
            'range' => ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'by' => $by,
                'previous_from' => $prevFrom->toDateString(), 'previous_to' => $prevTo->toDateString()],
            'services' => collect(self::SERVICES)->map(fn ($label, $k) => [
                'key' => $k, 'label' => $label, 'amount' => $totals[$k], 'previous' => $previous[$k],
                'share' => $sum > 0 ? round($totals[$k] / $sum * 100, 1) : 0.0,
                'count' => $this->counts($from, $to, $cid)[$k],
                'note' => ['sakay' => 'No fee on tricycle rides yet', 'pabakal' => 'Job fee per delivered job', 'padala' => 'Job fee per delivered parcel',
                    'kaon' => 'Store commission and job fee (Kaon paused)', 'ads' => 'Ad contracts paid'][$k],
            ])->values(),
            'total' => round($sum, 2), 'total_previous' => round(array_sum($previous), 2),
            'series' => $this->series($from, $to, $by, $cid),
            // Money earned but not yet in hand: weekly bills not paid yet, and approved ads not paid yet.
            'owed' => [
                'fees' => round((float) $fees()->where('status', 'open')->sum('amount_due'), 2),
                'fees_bills' => $fees()->where('status', 'open')->count(),
                'fees_overdue' => round((float) $fees()->where('status', 'open')->where('due_on', '<', today())->sum('amount_due'), 2),
                'ads' => round((float) $ads()->where('review_status', 'approved')->where('paid', false)->sum('contract_amount'), 2),
                'ads_count' => $ads()->where('review_status', 'approved')->where('paid', false)->where('contract_amount', '>', 0)->count(),
            ],
            'collected' => [
                'fees' => round((float) $fees()->where('status', 'paid')->whereBetween('paid_at', [$from, $to])->sum('amount_due'), 2),
                'ads' => $totals['ads'],
            ],
        ];
    }

    /** Every income record in the window (job fees, commissions, paid ads), searchable, sortable, paged. CSV with format=csv. */
    public function records(Request $request)
    {
        [$from, $to, , $cid] = $this->window($request);
        $d = $request->validate(['service' => 'nullable|in:all,pabakal,padala,kaon,ads', 'q' => 'nullable|string|max:60',
            'sort' => 'nullable|in:at,amount,service', 'dir' => 'nullable|in:asc,desc', 'page' => 'nullable|integer|min:1', 'per_page' => 'nullable|integer|in:10,25,50,100']);
        $service = $d['service'] ?? 'all';
        $q = trim($d['q'] ?? '');

        $merchants = Merchant::domainTable('merchants');
        $groups = RiderGroup::domainTable('rider_groups');
        $riders = Rider::domainTable('riders');
        $ledger = DB::table('ledger_entries as l')
            ->leftJoin("{$merchants} as m", 'm.id', '=', 'l.merchant_id')
            ->leftJoin("{$groups} as g", 'g.id', '=', 'l.rider_group_id')
            ->leftJoin("{$riders} as r", 'r.id', '=', 'l.rider_id')
            ->leftJoin('users as ru', 'ru.id', '=', 'r.user_id')
            ->when($cid, fn ($w) => $w->where('l.city_id', $cid))
            ->whereBetween('l.earned_at', [$from, $to])
            ->when($service !== 'all' && $service !== 'ads', fn ($w) => $w->where('l.order_type', $service === 'kaon' ? 'store' : $service))
            ->selectRaw("l.id, l.earned_at at, CASE l.order_type WHEN 'store' THEN 'kaon' ELSE l.order_type END service,
                l.reference, CASE WHEN l.kind = 'store_commission' THEN 'Store commission' ELSE 'Job fee' END what,
                COALESCE(m.name, g.name, ru.name, 'Rider') payer, l.amount amount");
        $ads = DB::table('ads as a')
            ->when($cid, fn ($w) => $w->where('a.city_id', $cid))
            ->where('a.paid', true)->whereBetween('a.paid_at', [$from, $to])
            ->selectRaw("a.id, a.paid_at at, 'ads' service, CONCAT('AD-', a.id) reference, CONCAT('Ad (', a.placement, ')') what, a.advertiser payer, a.contract_amount amount");

        $parts = match ($service) { 'all' => $ledger->unionAll($ads), 'ads' => $ads, default => $ledger };
        $rows = DB::query()->fromSub($parts, 'x')
            ->when($q !== '', fn ($w) => $w->where(fn ($s) => $s->where('reference', 'like', "%{$q}%")->orWhere('payer', 'like', "%{$q}%")->orWhere('what', 'like', "%{$q}%")))
            ->orderBy($d['sort'] ?? 'at', $d['dir'] ?? 'desc')->orderBy('id', 'desc');

        if ($request->query('format') === 'csv') {
            return response()->streamDownload(function () use ($rows) {
                $out = fopen('php://output', 'w');
                fwrite($out, "\xEF\xBB\xBF");
                fputcsv($out, ['Date', 'Service', 'Reference', 'Type', 'Paid by', 'Amount (PHP)']);
                foreach ($rows->cursor() as $r) {
                    $line = [(string) $r->at, self::SERVICES[$r->service] ?? $r->service, $r->reference, $r->what, $r->payer, $r->amount];
                    fputcsv($out, \App\Support\Csv::row($line)); // CSV injection
                }
                fclose($out);
            }, "klik-income-{$from->toDateString()}-to-{$to->toDateString()}.csv", ['Content-Type' => 'text/csv; charset=UTF-8']);
        }
        $page = $rows->paginate($d['per_page'] ?? 25);
        $page->getCollection()->transform(fn ($r) => ['id' => $r->service.'-'.$r->id, 'at' => CarbonImmutable::parse($r->at)->toIso8601String(), 'service' => $r->service,
            'reference' => $r->reference, 'what' => $r->what, 'payer' => $r->payer, 'amount' => round((float) $r->amount, 2)]);
        return $page;
    }

    /** @return array{0: CarbonImmutable, 1: CarbonImmutable, 2: string, 3: ?int} */
    private function window(Request $request): array
    {
        $d = $request->validate(['from' => 'nullable|date_format:Y-m-d', 'to' => 'nullable|date_format:Y-m-d',
            'by' => 'nullable|in:day,week,month,year', 'city_id' => 'nullable|integer|exists:cities,id']);
        $to = isset($d['to']) ? CarbonImmutable::parse($d['to'])->endOfDay() : CarbonImmutable::now()->endOfDay();
        $from = isset($d['from']) ? CarbonImmutable::parse($d['from'])->startOfDay() : $to->subDays(29)->startOfDay();
        if ($from->gt($to)) [$from, $to] = [$to->startOfDay(), $from->endOfDay()];
        if ($from->diffInDays($to) > 1830) $from = $to->subDays(1830)->startOfDay(); // five years at most
        $span = $from->diffInDays($to);
        $by = $d['by'] ?? ($span > 730 ? 'year' : ($span > 120 ? 'month' : ($span > 45 ? 'week' : 'day')));
        return [$from, $to, $by, $d['city_id'] ?? null];
    }

    /** Income per service in one window. */
    private function totals(CarbonImmutable $from, CarbonImmutable $to, ?int $cid): array
    {
        $l = LedgerEntry::query()->when($cid, fn ($q) => $q->where('city_id', $cid))->whereBetween('earned_at', [$from, $to])
            ->groupBy('order_type')->selectRaw('order_type t, SUM(amount) s')->pluck('s', 't');
        $ads = Ad::query()->when($cid, fn ($q) => $q->where('city_id', $cid))->where('paid', true)->whereBetween('paid_at', [$from, $to])->sum('contract_amount');
        return ['sakay' => 0.0, 'pabakal' => round((float) ($l['pabakal'] ?? 0), 2), 'padala' => round((float) ($l['padala'] ?? 0), 2),
            'kaon' => round((float) ($l['store'] ?? 0), 2), 'ads' => round((float) $ads, 2)];
    }

    /** How many paid jobs or ads made that income. */
    private function counts(CarbonImmutable $from, CarbonImmutable $to, ?int $cid): array
    {
        static $memo = [];
        $key = $from.$to.$cid;
        if (isset($memo[$key])) return $memo[$key];
        $l = LedgerEntry::query()->when($cid, fn ($q) => $q->where('city_id', $cid))->whereBetween('earned_at', [$from, $to])
            ->groupBy('order_type')->selectRaw('order_type t, COUNT(DISTINCT food_order_id) n')->pluck('n', 't');
        $ads = Ad::query()->when($cid, fn ($q) => $q->where('city_id', $cid))->where('paid', true)->whereBetween('paid_at', [$from, $to])->count();
        return $memo[$key] = ['sakay' => 0, 'pabakal' => (int) ($l['pabakal'] ?? 0), 'padala' => (int) ($l['padala'] ?? 0), 'kaon' => (int) ($l['store'] ?? 0), 'ads' => $ads];
    }

    private function series(CarbonImmutable $from, CarbonImmutable $to, string $by, ?int $cid): array
    {
        [$sql, $php, $label, $step] = self::FMT[$by];
        $l = LedgerEntry::query()->when($cid, fn ($q) => $q->where('city_id', $cid))->whereBetween('earned_at', [$from, $to])
            ->selectRaw("DATE_FORMAT(earned_at, '$sql') k, order_type t, SUM(amount) s")->groupBy('k', 't')->get()
            ->groupBy('k')->map(fn ($rows) => $rows->pluck('s', 't'));
        $ads = Ad::query()->when($cid, fn ($q) => $q->where('city_id', $cid))->where('paid', true)->whereBetween('paid_at', [$from, $to])
            ->selectRaw("DATE_FORMAT(paid_at, '$sql') k, SUM(contract_amount) s")->groupBy('k')->pluck('s', 'k');
        $start = ['day' => $from, 'week' => $from->startOfWeek(), 'month' => $from->startOfMonth(), 'year' => $from->startOfYear()][$by];
        $out = [];
        foreach (CarbonPeriod::create($start, $step, $to) as $p) {
            $k = $p->format($php);
            $row = ['sakay' => 0.0, 'pabakal' => round((float) ($l[$k]['pabakal'] ?? 0), 2), 'padala' => round((float) ($l[$k]['padala'] ?? 0), 2),
                'kaon' => round((float) ($l[$k]['store'] ?? 0), 2), 'ads' => round((float) ($ads[$k] ?? 0), 2)];
            $out[] = ['key' => $k, 'label' => $p->format($label)] + $row + ['total' => round(array_sum($row), 2)];
        }
        return $out;
    }
}
