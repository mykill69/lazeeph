<?php

namespace App\Console\Commands;

use App\Services\EarningsService;
use Illuminate\Console\Command;

/** Daily: bill every finished week, remind before due dates, pause overdue accounts and release settled ones. */
class RunBilling extends Command
{
    protected $signature = 'trike:billing {--backfill : Record LazeePH fees for orders delivered before billing existed (uses today\'s rates)}';
    protected $description = 'Make weekly LazeePH statements and apply reminders and pauses';

    public function handle(EarningsService $earnings): int
    {
        if ($this->option('backfill')) $this->info('Ledger entries for '.$earnings->backfill().' past orders.');
        $made = $earnings->bill();
        $e = $earnings->enforce();
        $this->info("Statements made: {$made}. Reminders: {$e['reminded']}. Paused: {$e['paused']}. Released: {$e['released']}.");
        return self::SUCCESS;
    }
}
