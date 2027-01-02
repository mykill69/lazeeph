<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Support LazeePH donations. The money goes straight into LazeePH's own GCash or bank account, outside the app, so the
 * app never sees it: the super admin records each donation seen in that account, and the dashboard adds them up by day,
 * week and month. A wrong entry is voided with a reason, never deleted, so the totals can always be traced.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('donations', function (Blueprint $t) {
            $t->id();
            $t->date('received_on');
            $t->decimal('amount', 10, 2);
            $t->string('channel', 10);                       // gcash | bank | cash | other
            $t->string('reference', 80)->nullable();         // the GCash or bank reference; one entry per reference
            $t->string('donor_name', 80)->nullable();        // empty = anonymous
            $t->string('note', 200)->nullable();
            $t->foreignId('recorded_by')->constrained('users');
            $t->timestamp('voided_at')->nullable();
            $t->foreignId('voided_by')->nullable()->constrained('users');
            $t->string('void_reason', 200)->nullable();
            $t->timestamps();
            $t->unique(['channel', 'reference']);
            $t->index(['voided_at', 'received_on']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('donations');
    }
};
