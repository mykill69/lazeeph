<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Store owners: how many of each dish they sell (stock, optionally refilled every morning) and photos of their stall.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('menu_items', function (Blueprint $t) {
            $t->unsignedInteger('stock')->nullable()->after('available');       // servings left; null = no limit
            $t->unsignedInteger('daily_stock')->nullable()->after('stock');      // refill to this each day; null = no refill
            $t->date('stock_date')->nullable()->after('daily_stock');            // day the stock was last refilled
        });
        Schema::create('merchant_photos', function (Blueprint $t) {
            $t->id();
            $t->foreignId('merchant_id')->constrained()->cascadeOnDelete();
            $t->string('path');
            $t->string('caption', 80)->nullable();
            $t->unsignedTinyInteger('sort')->default(0);
            $t->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('merchant_photos');
        Schema::table('menu_items', fn (Blueprint $t) => $t->dropColumn(['stock', 'daily_stock', 'stock_date']));
    }
};
