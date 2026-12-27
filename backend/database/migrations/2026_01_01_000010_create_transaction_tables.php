<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Transaction database (connection: transactions / trike_transactions).
// No foreign keys across databases: ids are copied, with snapshots of display fields.
return new class extends Migration
{
    protected $connection = 'transactions';

    public function up()
    {
        Schema::connection($this->connection)->create('trips', function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('booking_id')->unique(); // archive-once guarantee
            $t->string('reference', 20)->unique();
            $t->unsignedBigInteger('city_id')->index();
            $t->unsignedBigInteger('passenger_id')->index();
            $t->boolean('passenger_is_guest')->default(false);
            $t->unsignedBigInteger('driver_id')->nullable()->index();
            $t->string('driver_code', 20)->nullable();
            $t->string('driver_name')->nullable();
            $t->string('plate_no', 20)->nullable();
            $t->string('final_status', 20);                  // completed|cancelled|rejected|expired
            $t->string('dispatch_mode', 10);
            $t->decimal('pickup_lat', 10, 7);
            $t->decimal('pickup_lng', 10, 7);
            $t->string('pickup_address')->nullable();
            $t->decimal('dest_lat', 10, 7);
            $t->decimal('dest_lng', 10, 7);
            $t->string('dest_address')->nullable();
            $t->unsignedInteger('distance_m')->nullable();
            $t->unsignedInteger('duration_s')->nullable();      // estimated
            $t->unsignedInteger('trip_seconds')->nullable();    // actual started→completed
            $t->decimal('fare_estimate', 8, 2)->nullable();
            $t->string('cancelled_by', 20)->nullable();
            $t->string('cancel_reason')->nullable();
            $t->dateTime('requested_at');
            $t->timestamp('accepted_at')->nullable();
            $t->timestamp('started_at')->nullable();
            $t->timestamp('ended_at')->nullable();
            $t->dateTime('archived_at');
            $t->index(['city_id', 'final_status', 'requested_at']);
            $t->index(['driver_id', 'requested_at']);
        });

        Schema::connection($this->connection)->create('daily_summaries', function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('city_id');
            $t->date('day');
            $t->unsignedInteger('completed')->default(0);
            $t->unsignedInteger('cancelled')->default(0);
            $t->unsignedInteger('rejected')->default(0);
            $t->unsignedInteger('expired')->default(0);
            $t->unsignedBigInteger('distance_m')->default(0);
            $t->timestamps();
            $t->unique(['city_id', 'day']);
        });
    }

    public function down()
    {
        Schema::connection($this->connection)->dropIfExists('daily_summaries');
        Schema::connection($this->connection)->dropIfExists('trips');
    }
};
