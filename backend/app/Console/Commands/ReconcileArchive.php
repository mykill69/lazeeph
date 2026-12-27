<?php

namespace App\Console\Commands;

use App\Models\Booking;
use App\Services\ArchiveService;
use Illuminate\Console\Command;

/** Re-archives finished bookings whose archive step failed or never ran. Idempotent. */
class ReconcileArchive extends Command
{
    protected $signature = 'trike:reconcile-archive {--older-than=2 : minutes since the booking ended}';
    protected $description = 'Copy finished bookings missing from the transaction database';

    public function handle(ArchiveService $archive): int
    {
        $ids = Booking::whereIn('status', Booking::TERMINAL)->whereNull('archived_at')
            ->where('updated_at', '<', now()->subMinutes((int) $this->option('older-than')))->pluck('id');
        $done = $failed = 0;
        foreach ($ids as $id) {
            try { $archive->archive($id); $done++; }
            catch (\Throwable $e) { $failed++; $this->error("Booking {$id}: {$e->getMessage()}"); }
        }
        $this->info("Reconciled {$done}, failed {$failed}.");
        return $failed ? self::FAILURE : self::SUCCESS;
    }
}
