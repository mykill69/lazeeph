<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Share my ride (Sakay): a passenger adds registered KLIK users as trusted contacts (they must accept), then picks
 * which of them may follow a trip live. A share ends with the trip; contacts never see the passenger otherwise.
 */
return new class extends Migration
{
    private function shares(): string
    {
        return config('database.domains.rides').'.trip_shares';
    }

    public function up(): void
    {
        Schema::create('trusted_contacts', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();     // the passenger who shares
            $t->foreignId('contact_id')->constrained('users')->cascadeOnDelete(); // who may follow their trips
            $t->string('status', 10)->default('pending');                     // pending | accepted
            $t->timestamp('accepted_at')->nullable();
            $t->timestamps();
            $t->unique(['user_id', 'contact_id']);
            $t->index(['contact_id', 'status']);
        });
        Schema::table('users', function (Blueprint $t) {
            $t->boolean('auto_share_night')->default(false)->after('emergency_contact'); // share every ride 6 PM to 5 AM
        });
        // In the rides database: users live in the main one, so no foreign keys to them (the app checks them).
        Schema::create($this->shares(), function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('booking_id');
            $t->unsignedBigInteger('owner_id');
            $t->unsignedBigInteger('contact_id');
            $t->timestamp('last_viewed_at')->nullable();
            $t->timestamps();
            $t->unique(['booking_id', 'contact_id']);
            $t->index('contact_id');
            $t->foreign('booking_id')->references('id')->on('bookings')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists($this->shares());
        Schema::table('users', fn (Blueprint $t) => $t->dropColumn('auto_share_night'));
        Schema::dropIfExists('trusted_contacts');
    }
};
