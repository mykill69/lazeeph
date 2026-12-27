<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Main application database: accreditation, drivers, vehicles
return new class extends Migration
{
    public function up()
    {
        Schema::create('driver_applications', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->constrained();
            $t->string('reference', 20)->unique();
            $t->string('full_name');
            $t->string('phone', 20)->index();
            $t->string('address');
            $t->foreignId('barangay_id')->nullable()->constrained()->nullOnDelete();
            $t->string('license_no', 40);
            $t->date('license_expiry');
            $t->string('plate_no', 20);
            $t->string('body_no', 20)->nullable();
            $t->string('franchise_no', 40);
            $t->date('franchise_expiry')->nullable();
            $t->string('vehicle_make')->nullable();
            $t->string('vehicle_color', 40)->nullable();
            $t->string('photo_path')->nullable();          // private disk
            $t->string('vehicle_photo_path')->nullable();
            $t->json('documents')->nullable();             // [{label, path}]
            $t->string('status', 20)->default('pending')->index(); // pending|needs_documents|approved|rejected
            $t->foreignId('reviewer_id')->nullable()->constrained('users')->nullOnDelete();
            $t->text('review_notes')->nullable();
            $t->timestamp('reviewed_at')->nullable();
            $t->timestamps();
            $t->index(['city_id', 'status']);
        });

        Schema::create('drivers', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->unique()->constrained()->cascadeOnDelete();
            $t->foreignId('city_id')->constrained();
            $t->foreignId('application_id')->nullable()->constrained('driver_applications')->nullOnDelete();
            $t->string('driver_code', 20)->unique();       // official ID, e.g. KAB-000123
            $t->string('verify_token', 40)->unique();      // QR verification token (not guessable)
            $t->string('status', 20)->default('active')->index(); // active|suspended|revoked
            $t->string('status_reason')->nullable();
            $t->string('license_no', 40);
            $t->date('license_expiry');
            $t->string('franchise_no', 40);
            $t->date('franchise_expiry')->nullable();
            $t->date('accredited_at');
            $t->date('renewal_due')->nullable();
            $t->string('photo_path')->nullable();
            // Live availability (only meaningful when online and location is fresh)
            $t->boolean('is_online')->default(false);
            $t->decimal('lat', 10, 7)->nullable();
            $t->decimal('lng', 10, 7)->nullable();
            $t->unsignedSmallInteger('accuracy_m')->nullable();
            $t->unsignedSmallInteger('heading')->nullable();
            $t->timestamp('location_at')->nullable();
            // Denormalised stats
            $t->decimal('rating_avg', 3, 2)->default(0);
            $t->unsignedInteger('rating_count')->default(0);
            $t->unsignedInteger('trips_count')->default(0);
            $t->timestamps();
            $t->index(['city_id', 'is_online', 'status', 'location_at'], 'drivers_availability_idx');
        });

        Schema::create('vehicles', function (Blueprint $t) {
            $t->id();
            $t->foreignId('driver_id')->constrained()->cascadeOnDelete();
            $t->foreignId('city_id')->constrained();
            $t->string('plate_no', 20)->unique();
            $t->string('body_no', 20)->nullable();
            $t->string('make')->nullable();
            $t->string('color', 40)->nullable();
            $t->string('photo_path')->nullable();
            $t->boolean('active')->default(true);
            $t->timestamps();
        });
    }

    public function down()
    {
        Schema::dropIfExists('vehicles');
        Schema::dropIfExists('drivers');
        Schema::dropIfExists('driver_applications');
    }
};
