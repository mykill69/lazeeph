<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\Concerns\Tabular;
use App\Exceptions\DomainException;
use App\Http\Controllers\Api\Controller;
use App\Models\Donation;
use App\Support\Audit;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Support LazeePH donations: totals by day, week and month for the super admin, LazeePH staff and partners
 * (donations.view); only the super admin records or voids one (donations.record). Voided entries never count.
 */
class DonationController extends Controller
{
    use Tabular;

    public function index(Request $request)
    {
        $f = $request->validate([
            'from' => 'nullable|date', 'to' => 'nullable|date|after_or_equal:from', 'by' => 'nullable|in:auto,day,week,month',
            'channel' => 'nullable|in:'.implode(',', array_keys(Donation::CHANNELS)), 'status' => 'nullable|in:counted,voided',
        ]);
        $full = $request->user()->hasPermission('donations.record');
        $today = CarbonImmutable::today();
        $to = isset($f['to']) ? CarbonImmutable::parse($f['to'])->startOfDay() : $today;
        $from = isset($f['from']) ? CarbonImmutable::parse($f['from'])->startOfDay() : $to->subDays(29);
        if ($from->diffInDays($to) > 731) $from = $to->subDays(731);   // two years at most in one view
        $days = $from->diffInDays($to) + 1;
        $by = ($f['by'] ?? 'auto') !== 'auto' ? $f['by'] : ($days <= 31 ? 'day' : ($days <= 120 ? 'week' : 'month'));
        $channel = $f['channel'] ?? null;

        $live = Donation::query()->whereNull('voided_at')->when($channel, fn ($q, $v) => $q->where('channel', $v));
        $sum = fn ($a, $b = null) => round((float) (clone $live)->where('received_on', '>=', $a->toDateString())
            ->when($b, fn ($q) => $q->where('received_on', '<=', $b->toDateString()))->sum('amount'), 2);

        // Per day in the range (at most 732 rows), then grouped here into days, weeks (Monday start) or months.
        $perDay = (clone $live)->whereBetween('received_on', [$from->toDateString(), $to->toDateString()])
            ->selectRaw('received_on as d, SUM(amount) as s, COUNT(*) as n')->groupBy('received_on')->get();
        $series = [];
        $start = fn (CarbonImmutable $d) => match ($by) { 'week' => $d->startOfWeek(), 'month' => $d->startOfMonth(), default => $d };
        for ($d = $start($from); $d <= $to; $d = $d->add($by, 1)) {
            $series[$d->toDateString()] = ['key' => $d->toDateString(), 'amount' => 0.0, 'count' => 0,
                'label' => match ($by) { 'week' => 'Wk of '.$d->format('M j'), 'month' => $d->format('M Y'), default => $d->format('M j') }];
        }
        foreach ($perDay as $r) {
            $k = $start(CarbonImmutable::parse(substr((string) $r->d, 0, 10)))->toDateString();
            if (! isset($series[$k])) continue;
            $series[$k]['amount'] = round($series[$k]['amount'] + (float) $r->s, 2);
            $series[$k]['count'] += (int) $r->n;
        }
        $total = round(array_sum(array_column($series, 'amount')), 2);
        $count = array_sum(array_column($series, 'count'));

        $rows = Donation::query()->with(['recorder:id,name', 'voider:id,name'])
            ->whereBetween('received_on', [$from->toDateString(), $to->toDateString()])
            ->when($channel, fn ($q, $v) => $q->where('channel', $v))
            ->when(($f['status'] ?? null) === 'counted', fn ($q) => $q->whereNull('voided_at'))
            ->when(($f['status'] ?? null) === 'voided', fn ($q) => $q->whereNotNull('voided_at'));
        return [
            'can_record' => $full,
            'channels' => Donation::CHANNELS,
            // Fixed periods, whatever the range: today, this week (from Monday), this month, this year, ever.
            'totals' => [
                'today' => $sum($today), 'week' => $sum($today->startOfWeek()), 'month' => $sum($today->startOfMonth()),
                'year' => $sum($today->startOfYear()), 'all_time' => round((float) (clone $live)->sum('amount'), 2),
            ],
            'range' => ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'by' => $by, 'total' => $total, 'count' => $count,
                'previous' => $sum($from->subDays($days), $from->subDay()), 'average' => $count ? round($total / $count, 2) : 0],
            'series' => array_values($series),
            'donations' => $this->tablePage($request, $rows->latest('received_on')->latest('id'), ['date' => 'received_on', 'amount' => 'amount', 'channel' => 'channel'],
                $full ? fn ($q, $raw, $like) => $q->where(fn ($w) => $w->where('reference', $raw)->orWhere('donor_name', 'like', $like)->orWhere('note', 'like', $like)) : null)
                ->through(fn (Donation $d) => $d->view($full)),
        ];
    }

    public function store(Request $request)
    {
        $d = $request->validate([
            'received_on' => 'required|date|before_or_equal:today|after_or_equal:2026-01-01',
            'amount' => 'required|numeric|min:1|max:1000000',
            'channel' => 'required|in:'.implode(',', array_keys(Donation::CHANNELS)),
            'reference' => 'nullable|string|max:80',
            'donor_name' => 'nullable|string|max:80',
            'note' => 'nullable|string|max:200',
        ]);
        $ref = trim((string) ($d['reference'] ?? '')) ?: null;
        if ($ref && Donation::where('channel', $d['channel'])->where('reference', $ref)->exists()) {
            throw new DomainException('This reference is already recorded.', 'duplicate_reference', 422);
        }
        try {
            $don = Donation::create(['received_on' => $d['received_on'], 'amount' => round((float) $d['amount'], 2), 'channel' => $d['channel'],
                'reference' => $ref, 'donor_name' => trim((string) ($d['donor_name'] ?? '')) ?: null, 'note' => $d['note'] ?? null,
                'recorded_by' => $request->user()->id]);
        } catch (\Illuminate\Database\QueryException $e) {
            // Two staff saving the same reference at once: the unique index keeps one.
            if ((int) ($e->errorInfo[1] ?? 0) !== 1062) throw $e;
            throw new DomainException('This reference is already recorded.', 'duplicate_reference', 422);
        }
        Audit::log('donation.recorded', $don, ['amount' => $don->amount, 'channel' => $don->channel, 'received_on' => $d['received_on']], $request->user());
        return response()->json(['donation' => $don->load('recorder:id,name')->view(true)], 201);
    }

    public function void(Request $request, Donation $donation)
    {
        $d = $request->validate(['reason' => 'required|string|min:3|max:200']);
        $don = DB::transaction(function () use ($donation, $d, $request) {
            $x = Donation::whereKey($donation->id)->lockForUpdate()->firstOrFail();
            if ($x->voided_at) throw new DomainException('This donation is already voided.', 'already_voided', 409);
            $x->forceFill(['voided_at' => now(), 'voided_by' => $request->user()->id, 'void_reason' => $d['reason']])->save();
            return $x;
        });
        Audit::log('donation.voided', $don, ['amount' => $don->amount, 'reason' => $d['reason']], $request->user());
        return ['donation' => $don->load(['recorder:id,name', 'voider:id,name'])->view(true)];
    }
}
