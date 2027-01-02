<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Rider groups were removed on 2026-12-28, but weekly bills still open against them stayed open: nobody can pay them,
 * and they would show as overdue (and in the daily unpaid-bills alert) forever. Close them as waived with the reason.
 * Paid group bills stay as history.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::table('statements')->where('payer_type', 'rider_group')->where('status', 'open')
            ->update(['status' => 'waived', 'paid_at' => now(), 'note' => 'Rider groups were removed (2026-12-28); bill closed.', 'updated_at' => now()]);
    }

    public function down(): void {}
};
