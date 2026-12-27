<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** KLIK's charge rates over time: each change takes effect on its date; jobs taken before it keep the old rate. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('rate_changes', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->constrained();
            $t->json('rates');          // store_commission_pct, job_fee, job_fee_pabakal, job_fee_padala
            $t->json('previous');       // the rates in force when this change was made (for the history)
            $t->dateTime('effective_at');
            $t->string('note', 200);
            $t->foreignId('created_by')->constrained('users');
            $t->dateTime('cancelled_at')->nullable();
            $t->foreignId('cancelled_by')->nullable()->constrained('users');
            $t->timestamps();
            $t->index(['city_id', 'effective_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('rate_changes');
    }
};
