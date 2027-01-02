<?php

namespace App\Console\Commands;

use App\Services\Ilista\Reminders;
use Illuminate\Console\Command;

/** Sends iLista reminders that are due, and the morning summaries. Runs every minute from the scheduler. */
class IlistaRemind extends Command
{
    protected $signature = 'ilista:remind';
    protected $description = 'Send due iLista reminders and daily summaries';

    public function handle(Reminders $reminders): int
    {
        $n = $reminders->run();
        if ($n) $this->info("Sent {$n} reminder(s).");
        return self::SUCCESS;
    }
}
