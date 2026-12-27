<?php

namespace App\Jobs;

use App\Services\ArchiveService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Support\Facades\Log;

/** Copies a finished booking into the transaction DB. Safe to retry: ArchiveService is idempotent. */
class ArchiveBooking implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable;

    public int $tries = 5;
    public array $backoff = [10, 60, 300];

    public function __construct(public int $bookingId) {}

    public function handle(ArchiveService $archive): void
    {
        try {
            $archive->archive($this->bookingId);
        } catch (\Throwable $e) {
            // Left un-archived; `php artisan trike:reconcile-archive` (scheduled) retries it.
            Log::warning('Booking archive failed', ['booking_id' => $this->bookingId, 'error' => $e->getMessage()]);
            if ($this->job) throw $e;
        }
    }
}
