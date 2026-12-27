<?php

namespace App\Jobs;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Support\Facades\DB;

class WriteAuditLog implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable;

    public int $tries = 5;
    public array $backoff = [5, 30, 120];

    public function __construct(public string $table, public array $row)
    {
        $this->onQueue('audit');
    }

    public function handle(): void
    {
        DB::connection('audit')->table($this->table)->insert($this->row);
    }
}
