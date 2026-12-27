<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Ads: who the advertiser is (prices differ by type), a content review by the super admin before an ad runs,
 * and a per-city rate card (per day / week / month, by advertiser type and placement).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('ads', function (Blueprint $t) {
            $t->string('advertiser_type', 20)->default('local_business')->after('advertiser');
            $t->string('advertiser_contact', 80)->nullable()->after('advertiser_type');
            // Existing ads were already running, so they count as approved.
            $t->string('review_status', 10)->default('approved')->after('active')->index(); // pending|approved|rejected
            $t->string('review_note', 200)->nullable()->after('review_status');
            $t->foreignId('reviewed_by')->nullable()->after('review_note')->constrained('users')->nullOnDelete();
            $t->timestamp('reviewed_at')->nullable()->after('reviewed_by');
            $t->timestamp('paid_at')->nullable()->after('paid');
        });

        Schema::create('ad_rates', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->constrained();
            $t->string('advertiser_type', 20);
            $t->string('placement', 10);                 // all | home | food
            $t->decimal('per_day', 9, 2)->default(0);
            $t->decimal('per_week', 9, 2)->default(0);
            $t->decimal('per_month', 10, 2)->default(0);
            $t->timestamps();
            $t->unique(['city_id', 'advertiser_type', 'placement']);
        });

        // Starter rate card (PHP). The super admin changes it in the console.
        $base = ['home' => [1, 6, 22], 'food' => [0.8, 5, 18], 'all' => [1.5, 9, 32]];
        $types = ['kaon_store' => 50, 'local_business' => 80, 'brand' => 200, 'rider_group' => 40, 'government' => 0];
        $rows = [];
        foreach (DB::table('cities')->pluck('id') as $city) {
            foreach ($types as $type => $day) {
                foreach ($base as $place => [$d, $w, $m]) {
                    $rows[] = ['city_id' => $city, 'advertiser_type' => $type, 'placement' => $place,
                        'per_day' => round($day * $d), 'per_week' => round($day * $w), 'per_month' => round($day * $m),
                        'created_at' => now(), 'updated_at' => now()];
                }
            }
        }
        if ($rows) DB::table('ad_rates')->insert($rows);
        DB::table('ads')->where('paid', true)->update(['paid_at' => DB::raw('updated_at')]);
    }

    public function down(): void
    {
        Schema::dropIfExists('ad_rates');
        Schema::table('ads', function (Blueprint $t) {
            $t->dropConstrainedForeignId('reviewed_by');
            $t->dropColumn(['advertiser_type', 'advertiser_contact', 'review_status', 'review_note', 'reviewed_at', 'paid_at']);
        });
    }
};
