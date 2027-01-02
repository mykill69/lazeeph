<?php

namespace App\Console\Commands;

use App\Models\City;
use App\Models\OtpCode;
use App\Models\SosIncident;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Retention: old OTPs, chat of archived bookings, SOS location trails of closed incidents past the city's retention,
 * rejected rider applications' documents (90 days), Pabakal receipts and order chat (180 days).
 */
class PruneData extends Command
{
    protected $signature = 'trike:prune';
    protected $description = 'Apply data retention policies';

    /** Delete in small batches so a big clean-up never locks a busy table for long. */
    private function chunkDelete(\Illuminate\Database\Query\Builder $q, int $size = 2000): void
    {
        do { $n = (clone $q)->limit($size)->delete(); } while ($n === $size);
    }

    public function handle(): int
    {
        OtpCode::where('created_at', '<', now()->subDay())->delete();
        // Face data kept after a suspended rider deleted their account: gone after the retention period.
        $due = \App\Models\FaceCheck::whereNotNull('purge_after')->where('purge_after', '<', now());
        $users = (clone $due)->distinct()->pluck('user_id');
        $due->update(['embedding' => null, 'purge_after' => null]);
        if ($users->isNotEmpty()) \App\Models\Rider::whereIn('user_id', $users)->update(['id_number' => '', 'id_number_hash' => null]);   // and the licence number kept with it
        // Prescription photos are medical data: keep them 30 days, then delete the file and the row.
        \App\Models\Prescription::where('created_at', '<', now()->subDays(30))->chunkById(200, function ($rows) {
            foreach ($rows as $rx) {
                \Illuminate\Support\Facades\Storage::disk('local')->delete($rx->path);
                $rx->delete();
            }
        });
        // Padala pickup photos: 30 days after delivery is enough to settle a dispute.
        DB::table((new \App\Models\PasugoOrder)->getTable())->where('type', 'padala')->whereNotNull('pickup_photo_path')->where('updated_at', '<', now()->subDays(30))
            ->orderBy('id')->chunkById(200, function ($rows) {
                foreach ($rows as $o) \Illuminate\Support\Facades\Storage::disk('local')->delete($o->pickup_photo_path);
                DB::table((new \App\Models\PasugoOrder)->getTable())->whereIn('id', $rows->pluck('id'))->update(['pickup_photo_path' => null]);
            });
        // Rejected rider applications: the licence, OR/CR and selfie are not needed after 90 days (they can apply again).
        \App\Models\Rider::where('status', 'rejected')->where('updated_at', '<', now()->subDays(90))
            ->where(fn ($q) => $q->whereNotNull('id_photo_path')->orWhereNotNull('selfie_path')->orWhereNotNull('or_photo_path'))
            ->chunkById(100, function ($rows) {
                foreach ($rows as $r) {
                    foreach (['id_photo_path', 'selfie_path', 'or_photo_path', 'cr_photo_path'] as $k) \App\Support\SecureFile::delete($r->$k);
                    $r->update(['id_photo_path' => null, 'selfie_path' => null, 'or_photo_path' => null, 'cr_photo_path' => null]);   // stays "rejected"
                    \App\Models\FaceCheck::where('user_id', $r->user_id)->update(['embedding' => null]);
                }
            });
        // Pabakal receipts and order chat: 180 days is enough for any dispute or bill.
        DB::table((new \App\Models\PasugoOrder)->getTable())->whereNotNull('receipt_path')->where('updated_at', '<', now()->subDays(180))
            ->orderBy('id')->chunkById(200, function ($rows) {
                foreach ($rows as $o) \App\Support\SecureFile::delete($o->receipt_path);
                DB::table((new \App\Models\PasugoOrder)->getTable())->whereIn('id', $rows->pluck('id'))->update(['receipt_path' => null]);
            });
        $this->chunkDelete(DB::table((new \App\Models\OrderMessage)->getTable())->where('created_at', '<', now()->subDays(180)));

        foreach (City::all() as $city) {
            $days = $city->setting('location_retention_days');
            $cutoff = now()->subDays($days);
            DB::table((new \App\Models\Message)->getTable())->whereIn('booking_id', fn ($q) => $q->select('id')->from((new \App\Models\Booking)->getTable())
                ->where('city_id', $city->id)->whereNotNull('archived_at')->where('updated_at', '<', $cutoff))->delete();
            DB::table((new \App\Models\SosLocationUpdate)->getTable())->whereIn('sos_incident_id', SosIncident::where('city_id', $city->id)
                ->whereIn('status', ['resolved', 'closed'])->whereRaw('COALESCE(closed_at, resolved_at) < ?', [$cutoff])->select('id'))->delete();
        }
        // Tables that only ever grow: keep each one to the window it is useful for.
        $r = config('trike.retention');
        // Inbox updates: read ones after 60 days, any after 180 (the Inbox shows the latest 50 anyway).
        $this->chunkDelete(DB::table('app_notifications')->whereNotNull('read_at')->where('created_at', '<', now()->subDays($r['notifications_read_days'])));
        $this->chunkDelete(DB::table('app_notifications')->where('created_at', '<', now()->subDays($r['notifications_days'])));
        // Expired sign-in tokens (phone apps 30 days, console 12 hours).
        $this->chunkDelete(DB::table('personal_access_tokens')->whereNotNull('expires_at')->where('expires_at', '<', now()->subDay()));
        // Audit database: routine logs for a year. SOS logs are evidence and are never pruned here.
        // Kinds that are no longer written at all (older rows from before the skip list).
        $this->chunkDelete(DB::connection('audit')->table('activity_logs')->whereIn('action', config('trike.audit.skip')));
        // Everyday actions go sooner (config trike.audit.routine); the ones a later check needs stay the full year.
        $this->chunkDelete(DB::connection('audit')->table('activity_logs')->whereIn('action', config('trike.audit.routine'))
            ->where('created_at', '<', now()->subDays($r['audit_routine_days'])));
        foreach (['activity_logs', 'login_history', 'security_events', 'booking_status_logs'] as $t) {
            $this->chunkDelete(DB::connection('audit')->table($t)->where('created_at', '<', now()->subDays($r['audit_days'])));
        }
        $this->info('Retention applied.');
        return self::SUCCESS;
    }
}
