<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Main application database (connection: mysql / trike_main)
return new class extends Migration
{
    public function up()
    {
        Schema::create('cities', function (Blueprint $t) {
            $t->id();
            $t->string('slug', 60)->unique();
            $t->string('name');
            $t->string('province')->nullable();
            $t->string('code', 6)->unique();              // prefix for driver IDs, e.g. KAB
            $t->string('app_name')->nullable();           // overrides platform name in this city
            $t->string('office_name');                    // e.g. City Tricycle Regulatory and Management Office
            $t->string('office_short_name', 30);          // e.g. CTRAMO
            $t->string('office_phone')->nullable();
            $t->string('office_email')->nullable();
            $t->string('office_address')->nullable();
            $t->string('logo_url')->nullable();
            $t->string('primary_color', 9)->default('#15803D');
            $t->decimal('map_center_lat', 10, 7);
            $t->decimal('map_center_lng', 10, 7);
            $t->unsignedTinyInteger('map_zoom')->default(14);
            $t->json('emergency_contacts')->nullable();   // [{label, number}]
            $t->json('driver_requirements')->nullable();  // list of required documents shown on application form
            $t->json('settings')->nullable();             // overrides of config('trike.city_defaults')
            $t->boolean('active')->default(true);
            $t->timestamps();
        });

        Schema::create('barangays', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->constrained()->cascadeOnDelete();
            $t->string('name');
            $t->unique(['city_id', 'name']);
        });

        Schema::create('users', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->nullable()->constrained()->nullOnDelete(); // null only for super_admin
            $t->string('name')->nullable();
            $t->string('phone', 20)->nullable()->unique();
            $t->string('email')->nullable()->unique();
            $t->string('password')->nullable();           // staff only; passengers & drivers use OTP
            $t->string('role', 20)->index();
            $t->string('status', 20)->default('active');  // active | suspended
            $t->boolean('is_guest')->default(false);
            $t->json('emergency_contact')->nullable();
            $t->json('saved_places')->nullable();
            $t->unsignedSmallInteger('false_sos_count')->default(0);
            $t->timestamp('last_login_at')->nullable();
            $t->timestamps();
            $t->index(['city_id', 'role']);
        });

        Schema::create('otp_codes', function (Blueprint $t) {
            $t->id();
            $t->string('phone', 20)->index();
            $t->string('code_hash');
            $t->unsignedTinyInteger('attempts')->default(0);
            $t->dateTime('expires_at');
            $t->timestamp('consumed_at')->nullable();
            $t->string('ip', 45)->nullable();
            $t->timestamps();
        });

        Schema::create('personal_access_tokens', function (Blueprint $t) {
            $t->id();
            $t->morphs('tokenable');
            $t->string('name');
            $t->string('token', 64)->unique();
            $t->text('abilities')->nullable();
            $t->timestamp('last_used_at')->nullable();
            $t->timestamp('expires_at')->nullable();
            $t->timestamps();
        });

        Schema::create('device_tokens', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();
            $t->string('platform', 10);                   // android | ios | web
            $t->string('token', 255)->unique();
            $t->timestamps();
        });

        // In-app notification inbox (push is a best-effort copy of these)
        Schema::create('app_notifications', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();
            $t->string('type', 40);
            $t->string('title');
            $t->string('body')->nullable();
            $t->json('data')->nullable();
            $t->timestamp('read_at')->nullable();
            $t->timestamp('created_at')->nullable();
            $t->index(['user_id', 'read_at']);
        });

        Schema::create('jobs', function (Blueprint $t) {
            $t->bigIncrements('id');
            $t->string('queue')->index();
            $t->longText('payload');
            $t->unsignedTinyInteger('attempts');
            $t->unsignedInteger('reserved_at')->nullable();
            $t->unsignedInteger('available_at');
            $t->unsignedInteger('created_at');
        });

        Schema::create('failed_jobs', function (Blueprint $t) {
            $t->id();
            $t->string('uuid')->unique();
            $t->text('connection');
            $t->text('queue');
            $t->longText('payload');
            $t->longText('exception');
            $t->timestamp('failed_at')->useCurrent();
        });
    }

    public function down()
    {
        foreach (['failed_jobs', 'jobs', 'app_notifications', 'device_tokens', 'personal_access_tokens',
                     'otp_codes', 'users', 'barangays', 'cities'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
