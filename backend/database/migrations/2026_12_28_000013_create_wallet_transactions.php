<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * E-wallet (prepared, switched off: config trike.wallet). Riders will cash in prepaid credits that only pay LazeePH's job
 * fees and can never be cashed out or sent to anyone; passengers' wallet is built but hidden. No payment provider is
 * connected yet, so nothing writes completed cash-ins. Every peso movement is one row; the balance is the sum of
 * completed rows (never a stored number that could be edited).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('wallet_transactions', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->constrained();
            $t->foreignId('user_id')->constrained();
            $t->string('owner_type', 10);                    // rider | passenger
            $t->string('type', 12);                          // cash_in | job_fee | refund | adjustment
            $t->decimal('amount', 10, 2);                    // + into the wallet, - out of it
            $t->string('method', 10)->nullable();            // gcash | maya | otc (cash-in only)
            $t->string('status', 10)->default('pending');    // pending | completed | failed | cancelled
            $t->string('reference', 24)->unique();           // ours, shown to the user and staff
            $t->string('provider_ref', 80)->nullable();      // the payment provider's reference, once connected
            $t->string('note', 200)->nullable();
            $t->foreignId('food_order_id')->nullable();      // job_fee: the job it paid for
            $t->timestamps();
            $t->index(['user_id', 'status', 'created_at']);
            $t->index(['city_id', 'type', 'status', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('wallet_transactions');
    }
};
