<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
| Delivery riders and Pabakal ("buy it for me").
| Riders belong to a local group (or none), are verified by the Business admin before they see any job,
| and take jobs first-come-first-served. Pabakal orders have no merchant: the customer names any stall,
| the rider buys with their own cash, records the receipt amount (and photo), and collects on delivery.
*/
return new class extends Migration
{
    public function up()
    {
        Schema::create('rider_groups', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->constrained();
            $t->string('name', 80);
            $t->string('contact_phone', 20)->nullable();
            $t->string('color', 9)->default('#1D4ED8');
            $t->string('status', 20)->default('active');  // active | suspended
            $t->timestamps();
            $t->unique(['city_id', 'name']);
        });

        Schema::create('riders', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->constrained();
            $t->foreignId('user_id')->unique()->constrained();
            $t->foreignId('rider_group_id')->nullable()->constrained()->nullOnDelete();
            $t->string('rider_code', 20)->nullable()->unique(); // given on approval, e.g. KAB-R00012
            $t->string('status', 20)->default('pending');  // pending | active | rejected | suspended
            $t->string('vehicle_type', 20);                // motorcycle | ebike | bicycle | tricycle
            $t->string('plate_no', 20)->nullable();
            $t->string('id_type', 40);
            $t->string('id_number', 60);                   // never shown outside the Business admin
            $t->string('id_photo_path')->nullable();
            $t->string('selfie_path')->nullable();
            $t->string('review_note', 200)->nullable();
            $t->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamp('reviewed_at')->nullable();
            $t->boolean('is_online')->default(false);
            $t->decimal('lat', 10, 7)->nullable();
            $t->decimal('lng', 10, 7)->nullable();
            $t->unsignedSmallInteger('heading')->nullable();
            $t->timestamp('location_at')->nullable();
            $t->decimal('rating_avg', 3, 2)->default(0);
            $t->unsignedInteger('rating_count')->default(0);
            $t->unsignedInteger('jobs_count')->default(0);
            $t->timestamps();
            $t->index(['city_id', 'status', 'is_online']);
        });

        // Pabakal orders have no merchant row.
        DB::statement('ALTER TABLE food_orders MODIFY merchant_id BIGINT UNSIGNED NULL');
        Schema::table('food_orders', function (Blueprint $t) {
            $t->string('type', 10)->default('store')->after('reference');      // store | pabakal
            $t->foreignId('rider_id')->nullable()->after('active_driver_id')->constrained('riders');
            // One job per rider at a time (same idea as active_driver_id).
            $t->foreignId('active_rider_id')->nullable()->unique()->after('rider_id')->constrained('riders');
            $t->string('store_name', 120)->nullable()->after('merchant_id');   // Pabakal: any stall or restaurant
            $t->string('store_address', 200)->nullable()->after('store_name');
            $t->decimal('store_lat', 10, 7)->nullable()->after('store_address');
            $t->decimal('store_lng', 10, 7)->nullable()->after('store_lat');
            $t->text('request_text')->nullable()->after('store_lng');           // what to buy, in the customer's words
            $t->decimal('budget', 9, 2)->nullable()->after('request_text');     // customer's estimate of the item cost
            $t->decimal('items_total', 9, 2)->nullable()->after('budget');      // what the rider actually paid (receipt)
            $t->string('receipt_path')->nullable()->after('items_total');
            $t->timestamp('purchased_at')->nullable()->after('ready_at');
            $t->unsignedTinyInteger('rider_rating')->nullable()->after('customer_rating');
            $t->index(['city_id', 'type', 'status']);
        });

        Schema::create('order_messages', function (Blueprint $t) {
            $t->id();
            $t->foreignId('food_order_id')->constrained()->cascadeOnDelete();
            $t->foreignId('sender_id')->constrained('users');
            $t->string('body', 500);
            $t->timestamp('read_at')->nullable();
            $t->timestamp('created_at')->useCurrent();
            $t->index(['food_order_id', 'id']);
        });
    }

    public function down()
    {
        Schema::dropIfExists('order_messages');
        Schema::table('food_orders', function (Blueprint $t) {
            $t->dropIndex(['city_id', 'type', 'status']);
            $t->dropConstrainedForeignId('active_rider_id');
            $t->dropConstrainedForeignId('rider_id');
            $t->dropColumn(['type', 'store_name', 'store_address', 'store_lat', 'store_lng', 'request_text', 'budget', 'items_total', 'receipt_path', 'purchased_at', 'rider_rating']);
        });
        Schema::dropIfExists('riders');
        Schema::dropIfExists('rider_groups');
    }
};
