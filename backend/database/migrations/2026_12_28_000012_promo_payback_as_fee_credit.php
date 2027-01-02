<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * What LazeePH owes a rider for its promos is paid back first by covering that rider's own LazeePH job fees
 * (₱5 a job), instead of cash: promo_payouts.used_amount is how much of it fees have used up, and
 * ledger_entries.promo_credit is how much of one job's fee was covered that way (the rider owes only `amount`).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('promo_payouts', fn (Blueprint $t) => $t->decimal('used_amount', 9, 2)->default(0)->after('amount'));
        Schema::table('ledger_entries', fn (Blueprint $t) => $t->decimal('promo_credit', 10, 2)->default(0)->after('amount'));
    }

    public function down(): void
    {
        Schema::table('promo_payouts', fn (Blueprint $t) => $t->dropColumn('used_amount'));
        Schema::table('ledger_entries', fn (Blueprint $t) => $t->dropColumn('promo_credit'));
    }
};
