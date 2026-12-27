<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
| Growth features:
| - Rides: scheduled rides, up to 2 extra stops, and Sabay (a driver may carry a second booking that is on the way).
| - Padala: parcel delivery through the rider groups (a food_orders row of type "padala").
| - Promos and referrals: run by stores and rider groups, never paid out by the platform (no wallet).
| - Grocery and pharmacy stores; prescription photos for Rx items.
| - Indexes for the hot queries at city scale.
*/
return new class extends Migration
{
    public function up()
    {
        Schema::table('bookings', function (Blueprint $t) {
            $t->timestamp('scheduled_at')->nullable()->after('expires_at');
            $t->json('tried_driver_ids')->nullable()->after('scheduled_at');    // scheduled ride: drivers who already declined
            $t->json('stops')->nullable()->after('dest_address');                // [{lat,lng,address}] between pickup and destination
            $t->boolean('share_ok')->default(false)->after('passengers_discounted'); // passenger agrees to Sabay (shared ride)
            $t->foreignId('pool_with_id')->nullable()->after('share_ok');        // the trip this booking joined
            $t->decimal('pool_discount', 8, 2)->nullable()->after('fare_estimate');
            // A driver may hold two bookings at once (slot 1 and slot 2), only for Sabay.
            $t->unsignedTinyInteger('driver_slot')->default(1)->after('active_driver_id');
        });
        Schema::table('bookings', function (Blueprint $t) {
            $t->dropUnique('bookings_active_driver_id_unique');
            $t->unique(['active_driver_id', 'driver_slot']);
            $t->index(['status', 'scheduled_at']);
            $t->index(['status', 'expires_at']);
            $t->index(['passenger_id', 'status']);
        });

        Schema::table('food_orders', function (Blueprint $t) {
            // Padala
            $t->string('receiver_name', 80)->nullable()->after('request_text');
            $t->string('receiver_phone', 20)->nullable()->after('receiver_name');
            $t->string('parcel_size', 10)->nullable()->after('receiver_phone');       // small | medium | large
            $t->decimal('declared_value', 9, 2)->nullable()->after('parcel_size');
            $t->string('fee_payer', 10)->nullable()->after('declared_value');         // sender | receiver
            $t->string('handover_code', 6)->nullable()->after('fee_payer');           // receiver gives it to the rider
            $t->unsignedTinyInteger('handover_tries')->default(0)->after('handover_code');
            $t->string('pickup_photo_path')->nullable()->after('receipt_path');
            // Promos
            $t->unsignedBigInteger('promo_id')->nullable()->after('total')->index();
            $t->decimal('discount', 9, 2)->default(0)->after('promo_id');
            // Pharmacy
            $t->unsignedBigInteger('prescription_id')->nullable()->after('customer_note');
            $t->index(['status', 'updated_at']);
            $t->index(['customer_id', 'status']);
            $t->index(['rider_id', 'status']);
        });

        Schema::table('merchants', function (Blueprint $t) {
            $t->string('store_type', 12)->default('food')->after('category');          // food | grocery | pharmacy
            $t->index(['city_id', 'store_type', 'status']);
        });
        Schema::table('menu_items', function (Blueprint $t) {
            $t->string('unit', 20)->nullable()->after('price');                         // e.g. "1 kg", "pack of 10"
            $t->boolean('requires_rx')->default(false)->after('unit');                  // pharmacy: prescription needed
            $t->index(['merchant_id', 'available']);
        });

        Schema::create('prescriptions', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->constrained();
            $t->string('path');
            $t->foreignId('food_order_id')->nullable()->index();
            $t->timestamps();
        });

        // Promo codes, referral programmes and vouchers. Owned by a store or a rider group; they fund the discount.
        Schema::create('promos', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->constrained();
            $t->string('kind', 10);                          // code | referral | voucher
            $t->foreignId('merchant_id')->nullable()->constrained()->cascadeOnDelete();
            $t->foreignId('rider_group_id')->nullable()->constrained()->cascadeOnDelete();
            $t->foreignId('user_id')->nullable()->constrained();   // voucher: the only person who may use it
            $t->foreignId('source_promo_id')->nullable();          // voucher: the referral programme that issued it
            $t->string('code', 20)->nullable();
            $t->string('title', 80);
            $t->string('discount_type', 10);                 // percent | fixed
            $t->decimal('value', 8, 2);
            $t->decimal('max_discount', 8, 2)->nullable();   // cap for percent promos
            $t->decimal('reward_value', 8, 2)->nullable();   // referral: fixed voucher for the friend who referred
            $t->decimal('min_order', 9, 2)->default(0);
            $t->boolean('new_customers_only')->default(false);
            $t->unsignedInteger('max_uses')->nullable();     // all customers together
            $t->unsignedSmallInteger('per_user')->default(1);
            $t->unsignedInteger('uses_count')->default(0);
            $t->timestamp('starts_at')->nullable();
            $t->timestamp('ends_at')->nullable();
            $t->boolean('active')->default(true);
            $t->string('suspended_note', 200)->nullable();   // set by the Business admin when they switch one off
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
            $t->unique(['city_id', 'code']);
            $t->index(['merchant_id', 'active']);
            $t->index(['rider_group_id', 'active']);
            $t->index(['user_id', 'active']);
        });
        Schema::create('promo_redemptions', function (Blueprint $t) {
            $t->id();
            $t->foreignId('promo_id')->constrained()->cascadeOnDelete();
            $t->foreignId('user_id')->constrained();
            $t->foreignId('food_order_id')->unique()->constrained()->cascadeOnDelete(); // one promo per order
            $t->foreignId('referrer_id')->nullable()->constrained('users');
            $t->decimal('amount', 9, 2);
            $t->string('status', 10)->default('applied');    // applied | used | reverted
            $t->timestamps();
            $t->index(['promo_id', 'user_id', 'status']);
        });

        Schema::table('users', function (Blueprint $t) {
            $t->string('referral_code', 12)->nullable()->unique();
        });

        // Hot paths at city scale: "who is online near here".
        Schema::table('drivers', function (Blueprint $t) {
            $t->index(['city_id', 'is_online', 'status', 'location_at'], 'drivers_available_idx');
        });
        Schema::table('riders', function (Blueprint $t) {
            $t->index(['city_id', 'is_online', 'status', 'location_at'], 'riders_free_idx');
        });
    }

    public function down()
    {
        Schema::table('riders', fn (Blueprint $t) => $t->dropIndex('riders_free_idx'));
        Schema::table('drivers', fn (Blueprint $t) => $t->dropIndex('drivers_available_idx'));
        Schema::table('users', fn (Blueprint $t) => $t->dropColumn('referral_code'));
        Schema::dropIfExists('promo_redemptions');
        Schema::dropIfExists('promos');
        Schema::dropIfExists('prescriptions');
        Schema::table('menu_items', function (Blueprint $t) {
            $t->dropIndex(['merchant_id', 'available']);
            $t->dropColumn(['unit', 'requires_rx']);
        });
        Schema::table('merchants', function (Blueprint $t) {
            $t->dropIndex(['city_id', 'store_type', 'status']);
            $t->dropColumn('store_type');
        });
        Schema::table('food_orders', function (Blueprint $t) {
            $t->dropIndex(['status', 'updated_at']);
            $t->dropIndex(['customer_id', 'status']);
            $t->dropIndex(['rider_id', 'status']);
            $t->dropColumn(['receiver_name', 'receiver_phone', 'parcel_size', 'declared_value', 'fee_payer', 'handover_code',
                'handover_tries', 'pickup_photo_path', 'promo_id', 'discount', 'prescription_id']);
        });
        Schema::table('bookings', function (Blueprint $t) {
            $t->dropUnique(['active_driver_id', 'driver_slot']);
            $t->unique('active_driver_id');
            $t->dropIndex(['status', 'scheduled_at']);
            $t->dropIndex(['status', 'expires_at']);
            $t->dropIndex(['passenger_id', 'status']);
            $t->dropColumn(['scheduled_at', 'tried_driver_ids', 'stops', 'share_ok', 'pool_with_id', 'pool_discount', 'driver_slot']);
        });
    }
};
