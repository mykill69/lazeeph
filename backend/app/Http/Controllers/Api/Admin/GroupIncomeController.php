<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\GroupRemittance;
use App\Models\Rider;
use App\Models\RiderGroup;
use App\Services\GroupIncomeService;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;

/** Rider group owner: the group's share of every job, what each rider still owes, and the cash received. */
class GroupIncomeController extends Controller
{
    public function __construct(private GroupIncomeService $income) {}

    private function group(Request $request): RiderGroup
    {
        $id = $request->user()->rider_group_id;
        abort_unless($id, 403, 'Your account is not linked to a rider group.');
        return RiderGroup::findOrFail($id);
    }

    public function show(Request $request)
    {
        $d = $request->validate(['from' => 'nullable|date_format:Y-m-d', 'to' => 'nullable|date_format:Y-m-d']);
        $to = isset($d['to']) ? CarbonImmutable::parse($d['to'])->endOfDay() : CarbonImmutable::now()->endOfDay();
        $from = isset($d['from']) ? CarbonImmutable::parse($d['from'])->startOfDay() : $to->subDays(29)->startOfDay();
        if ($from->gt($to)) [$from, $to] = [$to->startOfDay(), $from->endOfDay()];
        if ($from->diffInDays($to) > 400) $from = $to->subDays(400)->startOfDay();
        return $this->income->overview($this->group($request), $from, $to);
    }

    /** Income per day, week, month or year. */
    public function report(Request $request)
    {
        $d = $request->validate(['by' => 'required|in:day,week,month,year']);
        return $this->income->report($this->group($request), $d['by']);
    }

    public function share(Request $request)
    {
        $d = $request->validate(['share_type' => 'required|in:fixed,percent', 'share_value' => 'required|numeric|min:0', 'share_extra' => 'nullable|numeric|min:0']);
        $g = $this->income->setShare($this->group($request), $d['share_type'], (float) $d['share_value'], $request->user(), (float) ($d['share_extra'] ?? 0));
        return ['share_type' => $g->share_type, 'share_value' => (float) $g->share_value, 'share_extra' => (float) $g->share_extra];
    }

    public function remit(Request $request)
    {
        $d = $request->validate(['rider_id' => 'required|integer', 'amount' => 'required|numeric|min:1|max:100000',
            'receipt_no' => 'nullable|string|max:40', 'note' => 'nullable|string|max:200']);
        $g = $this->group($request);
        $r = Rider::where('rider_group_id', $g->id)->findOrFail($d['rider_id']);
        $rem = $this->income->remit($g, $r, (float) $d['amount'], isset($d['receipt_no']) ? strip_tags($d['receipt_no']) : null,
            isset($d['note']) ? strip_tags($d['note']) : null, $request->user());
        return response()->json(['remittance' => $rem->load(['rider.user', 'receiver'])->view(), 'balance' => $this->income->balance($r)], 201);
    }

    public function void(Request $request, int $id)
    {
        $d = $request->validate(['reason' => 'required|string|min:3|max:200']);
        $rem = GroupRemittance::where('rider_group_id', $this->group($request)->id)->findOrFail($id);
        return ['remittance' => $this->income->void($rem, strip_tags($d['reason']), $request->user())->load(['rider.user', 'receiver'])->view()];
    }
}
