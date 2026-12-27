<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Fake-booking protection (PassengerReliability):
 * - a booking remembers whether it gave the passenger a strike (late cancel or no-show);
 * - a passenger can be paused from booking for a while, and red-flagged for staff review.
 */
return new class extends Migration
{
    private function bookings(): string
    {
        return config('database.domains.rides').'.bookings';
    }

    public function up(): void
    {
        Schema::table($this->bookings(), function (Blueprint $t) {
            $t->string('passenger_strike', 12)->nullable()->after('cancel_reason'); // late_cancel | no_show
            $t->index(['passenger_id', 'passenger_strike', 'cancelled_at'], 'bookings_passenger_strikes');
        });
        Schema::table('users', function (Blueprint $t) {
            $t->dateTime('booking_paused_until')->nullable()->after('false_sos_count');
            $t->dateTime('red_flag_at')->nullable()->after('booking_paused_until');
            $t->string('red_flag_reason', 200)->nullable()->after('red_flag_at');
            $t->index('red_flag_at');
        });
    }

    public function down(): void
    {
        Schema::table($this->bookings(), function (Blueprint $t) {
            $t->dropIndex('bookings_passenger_strikes');
            $t->dropColumn('passenger_strike');
        });
        Schema::table('users', function (Blueprint $t) {
            $t->dropIndex(['red_flag_at']);
            $t->dropColumn(['booking_paused_until', 'red_flag_at', 'red_flag_reason']);
        });
    }
};
