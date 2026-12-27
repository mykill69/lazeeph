<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Live face check at rider sign-up (face-service/face_service.py): the rider moves their head in a random order,
 * the face is compared with their licence photo, and checked for photos, screens and other accounts.
 * No face image is kept here; the face data (embedding) is stored encrypted, only to catch duplicate accounts.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('face_checks', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->constrained();
            $t->string('purpose', 30)->default('rider_signup');
            $t->json('steps');
            $t->string('status', 20)->default('issued');   // issued | passed | failed
            $t->json('reasons')->nullable();
            $t->decimal('match_score', 6, 4)->nullable();
            $t->decimal('real_score', 6, 4)->nullable();
            $t->text('embedding')->nullable();               // encrypted
            $t->json('device')->nullable();
            $t->dateTime('expires_at');
            $t->dateTime('completed_at')->nullable();
            $t->timestamps();
            $t->index(['user_id', 'created_at']);
            $t->index(['status', 'purpose']);
        });
        Schema::table(config('database.domains.pasugo').'.riders', function (Blueprint $t) {
            $t->string('face_status', 12)->nullable()->after('selfie_path');   // null (before face checks) | needed | passed | failed
            $t->decimal('face_score', 6, 4)->nullable()->after('face_status');
            $t->dateTime('face_checked_at')->nullable()->after('face_score');
        });
    }

    public function down(): void
    {
        Schema::table(config('database.domains.pasugo').'.riders', fn (Blueprint $t) => $t->dropColumn(['face_status', 'face_score', 'face_checked_at']));
        Schema::dropIfExists('face_checks');
    }
};
