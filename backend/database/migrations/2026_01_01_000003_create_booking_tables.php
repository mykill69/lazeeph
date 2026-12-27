<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Main application database: live bookings, chat, ratings, safety reports, SOS
return new class extends Migration
{
    public function up()
    {
        Schema::create('bookings', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->constrained();
            $t->string('reference', 20)->unique();
            $t->foreignId('passenger_id')->constrained('users');
            $t->foreignId('driver_id')->nullable()->constrained('drivers');
            $t->string('status', 20)->index();
            $t->string('dispatch_mode', 10)->default('nearest'); // nearest | selected
            $t->decimal('pickup_lat', 10, 7);
            $t->decimal('pickup_lng', 10, 7);
            $t->string('pickup_address')->nullable();
            $t->decimal('dest_lat', 10, 7);
            $t->decimal('dest_lng', 10, 7);
            $t->string('dest_address')->nullable();
            $t->unsignedInteger('distance_m')->nullable();
            $t->unsignedInteger('duration_s')->nullable();
            $t->boolean('route_approximate')->default(false);
            $t->decimal('fare_estimate', 8, 2)->nullable();
            $t->string('passenger_note', 200)->nullable();
            $t->string('idempotency_key', 64);
            $t->timestamp('expires_at')->nullable();
            $t->timestamp('accepted_at')->nullable();
            $t->timestamp('arriving_at')->nullable();
            $t->timestamp('arrived_at')->nullable();
            $t->timestamp('started_at')->nullable();
            $t->timestamp('completed_at')->nullable();
            $t->timestamp('cancelled_at')->nullable();
            $t->string('cancelled_by', 20)->nullable();  // passenger|driver|admin|system
            $t->string('cancel_reason')->nullable();
            $t->timestamp('archived_at')->nullable();
            // Concurrency guards: set to the passenger/driver id while the booking is active, NULL otherwise.
            // The UNIQUE indexes make a second concurrent active booking impossible at the database level.
            $t->unsignedBigInteger('active_passenger_id')->nullable()->unique();
            $t->unsignedBigInteger('active_driver_id')->nullable()->unique();
            $t->timestamps();

            $t->unique(['passenger_id', 'idempotency_key']);
            $t->index(['city_id', 'status', 'created_at']);
            $t->index(['driver_id', 'status']);
            $t->index(['status', 'archived_at']);
        });

        Schema::create('messages', function (Blueprint $t) {
            $t->id();
            $t->foreignId('booking_id')->constrained()->cascadeOnDelete();
            $t->foreignId('sender_id')->constrained('users');
            $t->string('body', 500);
            $t->timestamp('read_at')->nullable();
            $t->timestamp('created_at')->nullable();
            $t->index(['booking_id', 'id']);
        });

        Schema::create('ratings', function (Blueprint $t) {
            $t->id();
            $t->foreignId('booking_id')->constrained();
            $t->foreignId('city_id')->constrained();
            $t->foreignId('rater_id')->constrained('users');
            $t->foreignId('ratee_id')->constrained('users');
            $t->string('rater_role', 10);                  // passenger | driver
            $t->unsignedTinyInteger('stars');
            $t->string('comment', 500)->nullable();
            $t->boolean('flagged')->default(false);
            $t->string('moderation_status', 20)->default('visible'); // visible | hidden
            $t->foreignId('moderated_by')->nullable()->constrained('users')->nullOnDelete();
            $t->string('moderation_note')->nullable();
            $t->timestamps();
            $t->unique(['booking_id', 'rater_id']);        // one rating per participant per trip
            $t->index(['ratee_id', 'moderation_status']);
        });

        Schema::create('safety_reports', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->constrained();
            $t->foreignId('booking_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('reporter_id')->constrained('users');
            $t->foreignId('subject_user_id')->nullable()->constrained('users')->nullOnDelete();
            $t->string('category', 30);                    // abusive | suspicious | overcharging | other
            $t->text('details');
            $t->string('status', 20)->default('open');
            $t->timestamps();
            $t->index(['city_id', 'status']);
        });

        Schema::create('sos_incidents', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->constrained();
            $t->string('reference', 24)->unique();
            $t->uuid('client_ref')->unique();              // idempotency key from the passenger device
            $t->foreignId('booking_id')->constrained();
            $t->foreignId('passenger_id')->constrained('users');
            $t->foreignId('driver_id')->nullable()->constrained('drivers');
            // Snapshot at trigger time (survives later changes to driver/vehicle records)
            $t->string('driver_code', 20)->nullable();
            $t->string('driver_name')->nullable();
            $t->string('plate_no', 20)->nullable();
            $t->decimal('lat', 10, 7)->nullable();
            $t->decimal('lng', 10, 7)->nullable();
            $t->unsignedSmallInteger('accuracy_m')->nullable();
            $t->decimal('driver_lat', 10, 7)->nullable();
            $t->decimal('driver_lng', 10, 7)->nullable();
            $t->timestamp('driver_location_at')->nullable();
            $t->dateTime('triggered_at');                 // device time of press
            $t->string('status', 20)->default('new')->index(); // new|acknowledged|assigned|responding|resolved|closed
            $t->foreignId('assigned_to')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamp('acknowledged_at')->nullable();
            $t->timestamp('resolved_at')->nullable();
            $t->timestamp('closed_at')->nullable();
            $t->timestamp('passenger_cancelled_at')->nullable(); // record kept; never deleted
            $t->string('passenger_cancel_reason')->nullable();
            $t->boolean('false_alarm')->default(false);
            $t->text('resolution')->nullable();
            $t->timestamps();
            $t->index(['city_id', 'status', 'created_at']);
        });

        Schema::create('sos_location_updates', function (Blueprint $t) {
            $t->id();
            $t->foreignId('sos_incident_id')->constrained()->cascadeOnDelete();
            $t->string('source', 10);                      // passenger | driver
            $t->decimal('lat', 10, 7);
            $t->decimal('lng', 10, 7);
            $t->unsignedSmallInteger('accuracy_m')->nullable();
            $t->timestamp('created_at')->nullable();
            $t->index(['sos_incident_id', 'id']);
        });
    }

    public function down()
    {
        foreach (['sos_location_updates', 'sos_incidents', 'safety_reports', 'ratings', 'messages', 'bookings'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
