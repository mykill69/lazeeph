<?php

namespace Database\Seeders;

use App\Models\AppNotification;
use App\Models\Statement;
use App\Services\EarningsService;
use Illuminate\Database\Seeder;

/**
 * Demo: LazeePH fees for the demo orders, and weekly bills. Bills already past due are marked paid (DEMO receipts)
 * so no demo store or rider group starts out paused; last week's bill stays open to show how paying works.
 */
class BillingDemoSeeder extends Seeder
{
    public function run()
    {
        if (! app()->environment(['local', 'testing'])) return; // it marks bills paid: never on a server
        $e = app(EarningsService::class);
        $n = $e->backfill();
        $made = $e->bill();
        $past = Statement::where('status', 'open')->where('due_on', '<', today())->get();
        $past->each(fn ($s) => $s->update(['status' => 'paid', 'paid_at' => $s->due_on->copy()->subDay()->setTime(10, 0), 'payment_ref' => 'DEMO-OR-'.$s->id, 'note' => 'Demo payment']));
        // Their "new bill" notices would only clutter the demo inboxes.
        AppNotification::where('type', 'billing.statement')->get()
            ->filter(fn ($x) => $past->contains('id', $x->data['statement_id'] ?? 0))->each->delete();
        $this->command?->info("Billing demo: fees for {$n} orders, {$made} weekly bills (past ones marked paid).");
    }
}
