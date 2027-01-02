<?php

namespace App\Console;

use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Foundation\Console\Kernel as ConsoleKernel;

class Kernel extends ConsoleKernel
{
    /**
     * Define the application's command schedule.
     *
     * @param  \Illuminate\Console\Scheduling\Schedule  $schedule
     * @return void
     */
    protected function schedule(Schedule $schedule)
    {
        // Lock times in minutes: a run killed mid-way (reboot, out of memory) frees the lock soon instead of after 24 hours.
        $schedule->command('trike:expire-bookings')->everyMinute()->withoutOverlapping(5);
        $schedule->command('trike:reconcile-archive')->everyFiveMinutes()->withoutOverlapping(15);
        $schedule->call(fn () => \App\Models\Rider::approveDue())->name('riders:approve-due')->everyMinute()->withoutOverlapping(5);
        $schedule->command('trike:prune')->dailyAt('03:00')->onOneServer();
        $schedule->command('trike:billing')->dailyAt('00:30')->withoutOverlapping(30)->onOneServer(); // weekly statements are made on Monday's run
        $schedule->command('trike:flush-ad-stats')->everyMinute()->withoutOverlapping(5);
        $schedule->command('ilista:remind')->everyMinute()->withoutOverlapping(5)->onOneServer(); // iLista reminders (each one is sent once: unique key + claim)
        $schedule->command('queue:prune-failed --hours=720')->daily(); // failed jobs kept 30 days
    }

    /**
     * Register the commands for the application.
     *
     * @return void
     */
    protected function commands()
    {
        $this->load(__DIR__.'/Commands');

        require base_path('routes/console.php');
    }
}
