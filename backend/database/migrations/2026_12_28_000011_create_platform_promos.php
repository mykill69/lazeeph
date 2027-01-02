<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Promos run and paid for by LazeePH itself (super admin), e.g. "free delivery on your first order".
 * - promos gets: an order cap (max_order), which services it covers, automatic apply (no code to type),
 *   first-order-only, and a peso budget with a running total of what was given away.
 * - promo_redemptions gets phone_hash (first-order promos survive deleting and re-making an account).
 * - promo_payouts: the customer pays the rider less cash, so LazeePH owes that rider the discount. One row per
 *   delivered order; staff pay it out (cash at the office) and mark it paid. Kept apart from the weekly fee bills.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table(config('database.domains.food').'.promos', function (Blueprint $t) {
            $t->decimal('max_order', 9, 2)->nullable()->after('min_order');
            $t->json('services')->nullable()->after('max_order');                  // ["store","pabakal","padala"]; null = all
            $t->boolean('auto_apply')->default(false)->after('services');
            $t->boolean('first_order_only')->default(false)->after('new_customers_only');
            $t->decimal('budget', 10, 2)->nullable()->after('uses_count');          // most pesos LazeePH gives away in total
            $t->decimal('given_total', 10, 2)->default(0)->after('budget');         // discounts on orders not cancelled
            $t->index(['city_id', 'kind', 'active']);
        });
        // A keyed hash of the customer's phone (never the number): a first-order promo stays used even if the
        // account is deleted and the same number signs up again.
        Schema::table(config('database.domains.food').'.promo_redemptions', function (Blueprint $t) {
            $t->char('phone_hash', 64)->nullable()->after('user_id')->index();
        });

        Schema::create('promo_payouts', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->constrained();
            $t->unsignedBigInteger('promo_id');
            $t->unsignedBigInteger('food_order_id');                               // food_orders or pasugo_orders (see order_type)
            $t->string('order_type', 10);
            $t->string('reference', 30);
            $t->string('payee_type', 8);                                           // rider | driver
            $t->unsignedBigInteger('payee_id');
            $t->string('payee_name', 120);
            $t->decimal('amount', 9, 2);
            $t->string('status', 10)->default('owed');                             // owed | paid
            $t->dateTime('earned_at');
            $t->timestamp('paid_at')->nullable();
            $t->foreignId('paid_by')->nullable()->constrained('users')->nullOnDelete();
            $t->string('payment_ref', 60)->nullable();
            $t->timestamps();
            $t->unique(['order_type', 'food_order_id']);
            $t->index(['city_id', 'status', 'earned_at']);
            $t->index(['payee_type', 'payee_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('promo_payouts');
        Schema::table(config('database.domains.food').'.promo_redemptions', fn (Blueprint $t) => $t->dropColumn('phone_hash'));
        Schema::table(config('database.domains.food').'.promos', function (Blueprint $t) {
            $t->dropIndex(['city_id', 'kind', 'active']);
            $t->dropColumn(['max_order', 'services', 'auto_apply', 'first_order_only', 'budget', 'given_total']);
        });
    }
};
