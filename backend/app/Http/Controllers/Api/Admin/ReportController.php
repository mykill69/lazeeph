<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\Controller;
use App\Models\Driver;
use App\Models\SafetyReport;
use App\Models\SosIncident;
use App\Support\Audit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** City-scoped reports. format=csv streams a download; PDF is the browser's print of the report view. */
class ReportController extends Controller
{
    public function show(Request $request, string $type)
    {
        $user = $request->user();
        $d = $request->validate(['from' => 'nullable|date', 'to' => 'nullable|date', 'format' => 'nullable|in:json,csv', 'city_id' => 'nullable|integer']);
        $from = $d['from'] ?? today()->subDays(29)->toDateString();
        $to = $d['to'] ?? today()->toDateString();
        $cityId = $user->isSuperAdmin() ? ($d['city_id'] ?? $user->city_id) : $user->city_id;

        [$columns, $rows, $summary] = match ($type) {
            'drivers' => $this->drivers($cityId),
            'bookings' => $this->bookings($cityId, $from, $to),
            'sos' => $this->sos($cityId, $from, $to),
            'complaints' => $this->complaints($cityId, $from, $to),
            default => abort(404),
        };
        Audit::log('report.generated', null, ['type' => $type, 'from' => $from, 'to' => $to, 'format' => $d['format'] ?? 'json'], null, $cityId);

        if (($d['format'] ?? 'json') === 'csv') {
            return response()->streamDownload(function () use ($columns, $rows) {
                $out = fopen('php://output', 'w');
                fputcsv($out, $columns);
                foreach ($rows as $r) {
                    // Neutralise spreadsheet formula injection.
                    fputcsv($out, \App\Support\Csv::row(array_values((array) $r)));
                }
                fclose($out);
            }, "{$type}-report-{$from}-to-{$to}.csv", ['Content-Type' => 'text/csv']);
        }
        return ['type' => $type, 'from' => $from, 'to' => $to, 'columns' => $columns, 'rows' => $rows, 'summary' => $summary];
    }

    private function drivers(?int $cityId): array
    {
        $all = Driver::when($cityId, fn ($q) => $q->where('city_id', $cityId));
        $rows = (clone $all)->with(['user', 'vehicle'])->orderBy('driver_code')->get()
            ->map(fn ($d) => [$d->driver_code, $d->user->name, $d->vehicle?->plate_no, $d->status, $d->accredited_at?->toDateString(),
                $d->license_expiry?->toDateString(), $d->franchise_expiry?->toDateString(), $d->trips_count, round($d->rating_avg, 2)]);
        return [['Driver ID', 'Name', 'Plate', 'Status', 'Accredited', 'License expiry', 'Franchise expiry', 'Trips', 'Rating'], $rows, [
            'registered' => (clone $all)->count(), 'approved' => (clone $all)->where('status', 'active')->count(),
            'suspended' => (clone $all)->where('status', 'suspended')->count(), 'revoked' => (clone $all)->where('status', 'revoked')->count(),
            'expired_permits' => (clone $all)->where(fn ($q) => $q->where('license_expiry', '<', today())->orWhere('franchise_expiry', '<', today()))->count(),
        ]];
    }

    private function bookings(?int $cityId, string $from, string $to): array
    {
        $q = DB::connection('transactions')->table('trips')->when($cityId, fn ($q) => $q->where('city_id', $cityId))
            ->whereBetween('requested_at', [$from.' 00:00:00', $to.' 23:59:59']);
        $rows = (clone $q)->orderByDesc('requested_at')->limit(5000)->get()
            ->map(fn ($t) => [$t->reference, $t->requested_at, $t->final_status, $t->driver_code, $t->plate_no, $t->pickup_address,
                $t->dest_address, $t->distance_m ? round($t->distance_m / 1000, 2) : null, $t->trip_seconds ? round($t->trip_seconds / 60) : null, $t->cancel_reason]);
        $byStatus = (clone $q)->selectRaw('final_status, COUNT(*) c')->groupBy('final_status')->pluck('c', 'final_status');
        $daily = (clone $q)->selectRaw('DATE(requested_at) d, final_status s, COUNT(*) c')->groupBy('d', 's')->orderBy('d')->get();
        return [['Reference', 'Requested', 'Status', 'Driver', 'Plate', 'Pickup', 'Destination', 'Km', 'Trip min', 'Cancel reason'], $rows,
            ['by_status' => $byStatus, 'daily' => $daily, 'total' => $byStatus->sum()]];
    }

    private function sos(?int $cityId, string $from, string $to): array
    {
        $q = SosIncident::when($cityId, fn ($q) => $q->where('city_id', $cityId))->whereBetween('created_at', [$from.' 00:00:00', $to.' 23:59:59']);
        $rows = (clone $q)->latest()->get()->map(fn ($s) => [$s->reference, $s->created_at->toDateTimeString(), $s->status, $s->plate_no, $s->driver_code,
            $s->acknowledged_at ? $s->acknowledged_at->diffInSeconds($s->created_at) : null,
            $s->resolved_at ? round($s->resolved_at->diffInSeconds($s->created_at) / 60) : null, $s->false_alarm ? 'yes' : 'no']);
        return [['Reference', 'Triggered', 'Status', 'Plate', 'Driver', 'Ack seconds', 'Resolve minutes', 'False alarm'], $rows, [
            'total' => (clone $q)->count(), 'resolved' => (clone $q)->whereIn('status', ['resolved', 'closed'])->count(),
            'false_alarms' => (clone $q)->where('false_alarm', true)->count(),
            'avg_ack_seconds' => (int) (clone $q)->whereNotNull('acknowledged_at')->selectRaw('AVG(TIMESTAMPDIFF(SECOND, created_at, acknowledged_at)) a')->value('a'),
        ]];
    }

    private function complaints(?int $cityId, string $from, string $to): array
    {
        $q = SafetyReport::when($cityId, fn ($q) => $q->where('city_id', $cityId))->whereBetween('created_at', [$from.' 00:00:00', $to.' 23:59:59']);
        $rows = (clone $q)->with('reporter:id,role')->latest()->get()
            ->map(fn ($r) => [$r->id, $r->created_at->toDateTimeString(), $r->reporter?->role, $r->category, $r->status, $r->details]);
        return [['#', 'Date', 'Reporter role', 'Category', 'Status', 'Details'], $rows,
            ['total' => (clone $q)->count(), 'open' => (clone $q)->where('status', 'open')->count()]];
    }
}
