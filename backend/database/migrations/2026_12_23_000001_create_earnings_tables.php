<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
| KLIK's earnings. Customers pay riders and stores in cash, so KLIK never holds money: it records its share of each
| delivered order (ledger_entries) and bills stores and rider groups once a week (statements). Payment happens outside
| the app (office or bank deposit) and staff mark the statement paid. Tricycle rides are never charged.
|
| ledger_entries are written once, when the order is delivered, with the rate used at that moment, and never edited.
*/
return new class extends Migration
{
    public function up()
    {
        Schema::create('statements', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->constrained();
            $t->string('number', 24)->unique();                // e.g. KAB-2026W51-G0003
            $t->string('payer_type', 12);                      // merchant | rider_group | rider (a rider with no group)
            $t->unsignedBigInteger('payer_id');
            $t->string('payer_name', 120);
            $t->date('period_start');
            $t->date('period_end');
            $t->unsignedInteger('jobs')->default(0);
            $t->decimal('gross', 12, 2)->default(0);           // food sales (stores) or delivery fees earned (riders)
            $t->decimal('amount_due', 12, 2)->default(0);
            $t->string('status', 12)->default('open');         // open | paid | waived
            $t->date('due_on');
            $t->timestamp('reminded_at')->nullable();
            $t->timestamp('paid_at')->nullable();
            $t->foreignId('settled_by')->nullable()->constrained('users')->nullOnDelete();
            $t->string('payment_ref', 60)->nullable();         // OR number or bank reference
            $t->string('note', 200)->nullable();
            $t->timestamps();
            $t->index(['payer_type', 'payer_id', 'status']);
            $t->index(['city_id', 'status', 'due_on']);
        });

        Schema::create('ledger_entries', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->constrained();
            $t->foreignId('food_order_id')->constrained();
            $t->string('kind', 16);                            // store_commission | job_fee
            $t->string('order_type', 10);                      // store | pabakal | padala
            $t->string('reference', 30);
            $t->string('payer_type', 12);
            $t->unsignedBigInteger('payer_id');
            $t->foreignId('merchant_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('rider_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('rider_group_id')->nullable()->constrained()->nullOnDelete(); // the rider's group when the job was done
            $t->decimal('base', 10, 2);                        // what the payer earned on this order
            $t->decimal('rate', 8, 2);                         // percent (commission) or pesos (job fee)
            $t->decimal('amount', 10, 2);                      // KLIK's share
            $t->foreignId('statement_id')->nullable()->constrained()->nullOnDelete();
            // dateTime, not timestamp: MariaDB would silently reset a table's first timestamp column on every update.
            $t->dateTime('earned_at');                         // the delivery time; decides the billing week
            $t->timestamp('created_at')->useCurrent();
            $t->unique(['food_order_id', 'kind']);
            $t->index(['payer_type', 'payer_id', 'statement_id', 'earned_at'], 'ledger_payer_idx');
            $t->index(['rider_group_id', 'earned_at']);
            $t->index(['rider_id', 'earned_at']);
            $t->index(['merchant_id', 'earned_at']);
        });

        // An unpaid bill past its due date pauses the account until it is settled (separate from an admin suspension).
        foreach (['merchants', 'rider_groups', 'riders'] as $table) {
            Schema::table($table, fn (Blueprint $t) => $t->timestamp('billing_hold_at')->nullable());
        }
    }

    public function down()
    {
        foreach (['merchants', 'rider_groups', 'riders'] as $table) {
            Schema::table($table, fn (Blueprint $t) => $t->dropColumn('billing_hold_at'));
        }
        Schema::dropIfExists('ledger_entries');
        Schema::dropIfExists('statements');
    }
};
