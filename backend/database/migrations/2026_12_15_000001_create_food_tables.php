<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
| Kaon (food delivery). Merchants sell through the app; accredited tricycle drivers deliver.
| Cash on delivery: the rider pays the merchant the subtotal at pickup and collects the total from the customer.
*/
return new class extends Migration
{
    public function up()
    {
        Schema::create('merchants', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->constrained();
            $t->foreignId('owner_id')->nullable()->constrained('users')->nullOnDelete(); // the merchant's login (role merchant)
            $t->string('name', 80);
            $t->string('slug', 90)->unique();
            $t->string('category', 30);                   // e.g. Filipino, Grill, Bakery, Drinks
            $t->string('tagline', 120)->nullable();
            $t->string('address', 200);
            $t->decimal('lat', 10, 7);
            $t->decimal('lng', 10, 7);
            $t->string('phone', 20)->nullable();
            $t->string('cover_path')->nullable();
            $t->string('brand_color', 9)->default('#15803D'); // cover colour when there is no photo
            $t->unsignedTinyInteger('prep_minutes')->default(20);
            $t->decimal('min_order', 8, 2)->default(0);
            $t->boolean('is_open')->default(true);
            $t->string('status', 20)->default('active');  // active | suspended
            $t->decimal('rating_avg', 3, 2)->default(0);
            $t->unsignedInteger('rating_count')->default(0);
            $t->unsignedInteger('orders_count')->default(0);
            $t->timestamps();
            $t->index(['city_id', 'status']);
        });

        Schema::create('menu_categories', function (Blueprint $t) {
            $t->id();
            $t->foreignId('merchant_id')->constrained()->cascadeOnDelete();
            $t->string('name', 40);
            $t->unsignedSmallInteger('sort')->default(0);
        });

        Schema::create('menu_items', function (Blueprint $t) {
            $t->id();
            $t->foreignId('merchant_id')->constrained()->cascadeOnDelete();
            $t->foreignId('menu_category_id')->nullable()->constrained()->nullOnDelete();
            $t->string('name', 80);
            $t->string('description', 200)->nullable();
            $t->decimal('price', 8, 2);
            $t->string('photo_path')->nullable();
            $t->boolean('available')->default(true);
            $t->boolean('is_popular')->default(false);
            $t->unsignedSmallInteger('sort')->default(0);
            $t->timestamps();
        });

        Schema::create('food_orders', function (Blueprint $t) {
            $t->id();
            $t->string('reference', 30)->unique();
            $t->foreignId('city_id')->constrained();
            $t->foreignId('merchant_id')->constrained();
            $t->foreignId('customer_id')->constrained('users');
            $t->foreignId('driver_id')->nullable()->constrained('drivers');
            // Set while a rider holds the delivery; UNIQUE = one delivery per rider at a time.
            $t->foreignId('active_driver_id')->nullable()->unique()->constrained('drivers');
            $t->string('status', 20)->index();            // placed|accepted|ready|picked_up|delivered|rejected|cancelled|expired
            $t->decimal('subtotal', 9, 2);
            $t->decimal('delivery_fee', 8, 2);
            $t->decimal('total', 9, 2);
            $t->unsignedSmallInteger('items_count');
            $t->unsignedInteger('distance_m')->nullable();
            $t->decimal('deliver_lat', 10, 7);
            $t->decimal('deliver_lng', 10, 7);
            $t->string('deliver_address', 200)->nullable();
            $t->string('deliver_note', 200)->nullable();  // for the rider: landmark, gate colour
            $t->string('customer_note', 200)->nullable(); // for the kitchen
            $t->unsignedTinyInteger('prep_minutes')->nullable();
            $t->string('idempotency_key', 64);
            $t->timestamp('accepted_at')->nullable();
            $t->timestamp('ready_at')->nullable();
            $t->timestamp('driver_assigned_at')->nullable();
            $t->timestamp('picked_up_at')->nullable();
            $t->timestamp('delivered_at')->nullable();
            $t->timestamp('cancelled_at')->nullable();
            $t->string('cancel_reason', 200)->nullable();
            $t->string('cancelled_by', 20)->nullable();   // customer|merchant|driver|admin|system
            $t->unsignedTinyInteger('customer_rating')->nullable();
            $t->timestamps();
            $t->unique(['customer_id', 'idempotency_key']);
            $t->index(['merchant_id', 'status']);
            $t->index(['city_id', 'status', 'driver_id']);
        });

        Schema::create('food_order_items', function (Blueprint $t) {
            $t->id();
            $t->foreignId('food_order_id')->constrained()->cascadeOnDelete();
            $t->foreignId('menu_item_id')->nullable()->constrained()->nullOnDelete();
            $t->string('name', 80);                       // copied: the receipt never changes when the menu does
            $t->decimal('unit_price', 8, 2);
            $t->unsignedSmallInteger('qty');
            $t->string('note', 120)->nullable();
            $t->decimal('line_total', 9, 2);
        });

        Schema::create('ads', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->constrained();
            $t->string('advertiser', 80);
            $t->string('placement', 10)->default('all');  // all | home | food
            $t->string('headline', 80);
            $t->string('body', 140)->nullable();
            $t->string('cta_label', 24)->nullable();
            $t->string('link_url', 500)->nullable();      // https://… or an in-app path starting with /
            $t->string('image_path')->nullable();
            $t->string('bg_color', 9)->default('#111418');
            $t->date('starts_on')->nullable();
            $t->date('ends_on')->nullable();
            $t->boolean('active')->default(true);
            $t->unsignedTinyInteger('weight')->default(1); // higher shows first
            $t->decimal('contract_amount', 10, 2)->default(0); // what the advertiser pays for this run
            $t->boolean('paid')->default(false);
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
            $t->index(['city_id', 'active']);
        });

        Schema::create('ad_stats', function (Blueprint $t) {
            $t->id();
            $t->foreignId('ad_id')->constrained()->cascadeOnDelete();
            $t->date('date');
            $t->unsignedInteger('impressions')->default(0);
            $t->unsignedInteger('clicks')->default(0);
            $t->unique(['ad_id', 'date']);
        });
    }

    public function down()
    {
        Schema::dropIfExists('ad_stats');
        Schema::dropIfExists('ads');
        Schema::dropIfExists('food_order_items');
        Schema::dropIfExists('food_orders');
        Schema::dropIfExists('menu_items');
        Schema::dropIfExists('menu_categories');
        Schema::dropIfExists('merchants');
    }
};
