<?php

namespace App\Console\Commands;

use App\Services\BillWatch;
use App\Services\EarningsService;
use App\Services\Notifier;
use Illuminate\Console\Command;

/** Daily: bill every finished week, remind before due dates, pause overdue accounts, release settled ones, and tell staff what is unpaid. */
class RunBilling extends Command
{
    protected $signature = 'trike:billing {--backfill : Record LazeePH fees for orders delivered before billing existed (uses today\'s rates)}';
    protected $description = 'Make weekly LazeePH statements and apply reminders and pauses';

    public function handle(EarningsService $earnings, Notifier $notifier): int
    {
        if ($this->option('backfill')) $this->info('Ledger entries for '.$earnings->backfill().' past orders.');
        $made = $earnings->bill();
        $e = $earnings->enforce();
        $alerts = (new BillWatch((int) config('trike.advisor.soon_days')))->alertStaff($notifier);
        $this->info("Statements made: {$made}. Reminders: {$e['reminded']}. Paused: {$e['paused']}. Released: {$e['released']}. Unpaid alerts: {$alerts} cities.");
        return self::SUCCESS;
    }
}
