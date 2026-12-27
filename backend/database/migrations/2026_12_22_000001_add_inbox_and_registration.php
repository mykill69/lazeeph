<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
| Passenger registration (first sign-in) and the Inbox.
| - users: birthdate, consent time for the Terms and Privacy Notice, opt-in for deal alerts, and when the
|   Inbox was last opened (anything newer than that counts as unread).
| - announcements: news, safety notices and deals posted by city or business admins to everyone in a city.
|   Personal updates (rides, orders, vouchers) are the existing app_notifications rows.
*/
return new class extends Migration
{
    public function up()
    {
        Schema::table('users', function (Blueprint $t) {
            $t->date('birthdate')->nullable()->after('email');
            $t->boolean('marketing_opt_in')->default(false)->after('birthdate');
            $t->timestamp('terms_accepted_at')->nullable()->after('marketing_opt_in');
            $t->timestamp('inbox_seen_at')->nullable()->after('terms_accepted_at');
        });

        Schema::create('announcements', function (Blueprint $t) {
            $t->id();
            $t->foreignId('city_id')->nullable()->constrained()->cascadeOnDelete(); // null: every city
            $t->string('kind', 20);              // news | safety | deal | system
            $t->string('title', 120);
            $t->string('body', 1000);
            $t->string('link_url', 300)->nullable(); // an in-app path such as /ride/food
            $t->timestamp('starts_at')->nullable();
            $t->timestamp('ends_at')->nullable();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
            $t->index(['city_id', 'starts_at']);
        });
    }

    public function down()
    {
        Schema::dropIfExists('announcements');
        Schema::table('users', function (Blueprint $t) {
            $t->dropColumn(['birthdate', 'marketing_opt_in', 'terms_accepted_at', 'inbox_seen_at']);
        });
    }
};
