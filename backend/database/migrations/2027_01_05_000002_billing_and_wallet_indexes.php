<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * - ledger_entries (statement_id, earned_at): the weekly bill run looks for unbilled entries before a date; without it
 *   the run reads the whole ledger every night, and that grows forever.
 * - wallet_transactions.provider_ref unique: one payment provider reference credits a wallet once, even if two staff
 *   confirm cash-ins with the same reference at the same moment (NULL, the usual value, is allowed many times).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('ledger_entries', fn (Blueprint $t) => $t->index(['statement_id', 'earned_at'], 'ledger_unbilled_idx'));
        Schema::table('wallet_transactions', fn (Blueprint $t) => $t->unique('provider_ref', 'wallet_provider_ref_unique'));
    }

    public function down(): void
    {
        Schema::table('ledger_entries', fn (Blueprint $t) => $t->dropIndex('ledger_unbilled_idx'));
        Schema::table('wallet_transactions', fn (Blueprint $t) => $t->dropUnique('wallet_provider_ref_unique'));
    }
};
