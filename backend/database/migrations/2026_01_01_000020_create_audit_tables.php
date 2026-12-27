<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Audit & monitoring database (connection: audit / trike_audit). Append-only by convention.
return new class extends Migration
{
    protected $connection = 'audit';

    public function up()
    {
        $s = Schema::connection($this->connection);

        $s->create('activity_logs', function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('city_id')->nullable()->index();
            $t->unsignedBigInteger('actor_id')->nullable()->index();
            $t->string('actor_role', 20)->nullable();
            $t->string('action', 60)->index();              // e.g. driver.approved, sos.viewed
            $t->string('subject_type', 40)->nullable();
            $t->unsignedBigInteger('subject_id')->nullable();
            $t->json('meta')->nullable();
            $t->string('ip', 45)->nullable();
            $t->string('user_agent', 255)->nullable();
            $t->dateTime('created_at')->index();
            $t->index(['subject_type', 'subject_id']);
        });

        $s->create('login_history', function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('user_id')->nullable()->index();
            $t->string('identifier', 120)->index();         // phone or email (never the secret)
            $t->string('method', 10);                        // otp | password
            $t->boolean('success');
            $t->string('reason', 60)->nullable();
            $t->string('ip', 45)->nullable();
            $t->string('user_agent', 255)->nullable();
            $t->dateTime('created_at')->index();
        });

        $s->create('booking_status_logs', function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('booking_id')->index();
            $t->unsignedBigInteger('city_id')->index();
            $t->string('from_status', 20)->nullable();
            $t->string('to_status', 20);
            $t->unsignedBigInteger('actor_id')->nullable();
            $t->string('actor_role', 20);
            $t->string('note')->nullable();
            $t->dateTime('created_at');
        });

        $s->create('sos_logs', function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('sos_incident_id')->index();
            $t->unsignedBigInteger('city_id')->index();
            $t->string('action', 40);                        // triggered|viewed|status|assigned|note|passenger_cancel
            $t->string('from_status', 20)->nullable();
            $t->string('to_status', 20)->nullable();
            $t->unsignedBigInteger('actor_id')->nullable();
            $t->string('actor_role', 20)->nullable();
            $t->text('notes')->nullable();
            $t->string('ip', 45)->nullable();
            $t->dateTime('created_at');
        });

        $s->create('security_events', function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('city_id')->nullable();
            $t->unsignedBigInteger('user_id')->nullable()->index();
            $t->string('type', 60)->index();                 // e.g. location.rejected, authz.denied
            $t->string('severity', 10)->default('info');
            $t->json('meta')->nullable();
            $t->string('ip', 45)->nullable();
            $t->dateTime('created_at')->index();
        });
    }

    public function down()
    {
        foreach (['security_events', 'sos_logs', 'booking_status_logs', 'login_history', 'activity_logs'] as $table) {
            Schema::connection($this->connection)->dropIfExists($table);
        }
    }
};
