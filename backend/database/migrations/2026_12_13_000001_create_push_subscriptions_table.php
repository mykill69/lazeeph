<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Web Push subscriptions (one per browser per signed-in user). Main database.
return new class extends Migration
{
    public function up()
    {
        Schema::create('push_subscriptions', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();
            $t->text('endpoint');
            $t->char('endpoint_hash', 64);               // sha256(endpoint): endpoints can exceed index length
            $t->string('p256dh', 120);
            $t->string('auth', 40);
            $t->string('user_agent', 255)->nullable();
            $t->timestamps();
            // The same browser may be signed in as a passenger and as a driver at once.
            $t->unique(['user_id', 'endpoint_hash']);
            $t->index('endpoint_hash');
        });
    }

    public function down()
    {
        Schema::dropIfExists('push_subscriptions');
    }
};
