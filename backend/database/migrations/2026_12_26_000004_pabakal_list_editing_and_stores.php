<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Pabakal:
 * - The shopping list can change after ordering (add items, substitutes, out of stock). The customer and the
 *   rider can both edit it, one at a time: an edit lock (who, until when) plus a version number, so two edits
 *   never overwrite each other.
 * - Buying at more than one store: the extra stores and the extra fee charged for them.
 * - Chat messages get a kind, so a list change shows as a list update, not as an ordinary message.
 * Order columns go on BOTH order tables (food_orders and pasugo_orders share one shape).
 */
return new class extends Migration
{
    private function tables(): array
    {
        return [config('database.domains.food').'.food_orders', config('database.domains.pasugo').'.pasugo_orders'];
    }

    public function up(): void
    {
        foreach ($this->tables() as $table) {
            Schema::table($table, function (Blueprint $t) {
                $t->unsignedInteger('list_version')->default(1)->after('request_text');
                $t->unsignedBigInteger('list_lock_by')->nullable()->after('list_version');   // user id editing right now
                $t->timestamp('list_lock_until')->nullable()->after('list_lock_by');
                $t->json('extra_stores')->nullable()->after('store_lng');                    // [{name, address, lat, lng}]
                $t->decimal('extra_store_fee', 8, 2)->default(0)->after('extra_stores');      // total for the extra stores
            });
        }
        Schema::table(config('database.domains.pasugo').'.order_messages', function (Blueprint $t) {
            $t->string('kind', 10)->default('text')->after('sender_id');                     // text | list
        });
    }

    public function down(): void
    {
        foreach ($this->tables() as $table) {
            Schema::table($table, fn (Blueprint $t) => $t->dropColumn(['list_version', 'list_lock_by', 'list_lock_until', 'extra_stores', 'extra_store_fee']));
        }
        Schema::table(config('database.domains.pasugo').'.order_messages', fn (Blueprint $t) => $t->dropColumn('kind'));
    }
};
