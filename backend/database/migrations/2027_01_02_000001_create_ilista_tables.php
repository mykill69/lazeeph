<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * iLista, the personal organizer, in its own database (config database.domains.ilista), like rides, pasugo and food.
 * Every row belongs to one user (user_id, no foreign key across databases: the app checks ownership on every query).
 * Instants are stored in the app time zone (APP_TIMEZONE, one fixed zone like the rest of LazeePH); the user's time zone (ilista_prefs.tz) is used to read "9:00 every Monday".
 * Money is DECIMAL, never float.
 */
return new class extends Migration
{
    public function up(): void
    {
        $db = config('database.domains.ilista');
        DB::statement("CREATE DATABASE IF NOT EXISTS `{$db}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");

        // Tasks, bills and appointments share one table: they all have a date, reminders and a repeat rule,
        // so the calendar and the reminder engine read one place.
        Schema::create("{$db}.ilista_tasks", function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('user_id');
            $t->string('kind', 8)->default('task');          // task | bill | event
            $t->string('title', 160);
            $t->text('notes')->nullable();
            $t->string('category', 40)->default('Personal');
            $t->json('tags')->nullable();
            $t->unsignedTinyInteger('priority')->default(1);   // 0 low, 1 normal, 2 high, 3 urgent
            $t->dateTime('due_at')->nullable();                // app time zone
            $t->boolean('all_day')->default(false);
            $t->json('remind')->nullable();                    // minutes before due_at; 0 = at the time
            $t->string('recur', 10)->nullable();               // daily | weekdays | weekly | monthly | yearly
            $t->date('recur_until')->nullable();
            $t->boolean('nag')->default(false);                // remind again while it stays undone
            $t->decimal('amount', 12, 2)->nullable();          // bills
            $t->unsignedBigInteger('list_id')->nullable();
            $t->unsignedBigInteger('parent_id')->nullable();   // a step of a bigger task
            $t->dateTime('done_at')->nullable();
            $t->timestamps();
            $t->softDeletes();
            $t->index(['user_id', 'done_at', 'due_at'], 'il_tasks_i1');
            $t->index(['user_id', 'updated_at'], 'il_tasks_i2');
            $t->index('parent_id', 'il_tasks_i3');
        });

        Schema::create("{$db}.ilista_lists", function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('user_id');
            $t->string('name', 80);
            $t->string('kind', 10)->default('shopping');      // shopping | checklist
            $t->string('note', 200)->nullable();
            $t->string('color', 12)->nullable();
            $t->json('store')->nullable();                     // {name, address, lat, lng}: where to buy, for Pabakal
            $t->dateTime('buy_at')->nullable();                // "buy this later": reminder, then offered in Pabakal
            $t->unsignedBigInteger('used_order_id')->nullable();
            $t->dateTime('used_at')->nullable();
            $t->dateTime('archived_at')->nullable();
            $t->timestamps();
            $t->softDeletes();
            $t->index(['user_id', 'archived_at', 'updated_at'], 'il_lists_i1');
        });

        Schema::create("{$db}.ilista_list_items", function (Blueprint $t) use ($db) {
            $t->id();
            $t->foreignId('list_id')->references('id')->on("{$db}.ilista_lists")->cascadeOnDelete();
            $t->string('name', 120);
            $t->decimal('qty', 8, 2)->nullable();
            $t->string('unit', 16)->nullable();
            $t->decimal('price', 12, 2)->nullable();           // estimated price of one unit
            $t->string('note', 160)->nullable();
            $t->boolean('done')->default(false);
            $t->unsignedInteger('position')->default(0);
            $t->timestamps();
            $t->index(['list_id', 'position'], 'il_list_items_i1');
        });

        // One row per notification to send. `key` is unique: a reminder occurrence can never be sent twice,
        // even if the scheduler runs twice or retries.
        Schema::create("{$db}.ilista_reminders", function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('user_id');
            $t->unsignedBigInteger('task_id')->nullable();
            $t->unsignedBigInteger('list_id')->nullable();
            $t->string('kind', 10);                            // before | due | overdue | snooze | list | summary | budget
            $t->dateTime('fire_at');                           // app time zone
            $t->string('status', 10)->default('pending');      // pending | sending | sent | cancelled
            $t->boolean('held')->default(false);               // moved to the end of quiet hours
            $t->string('key', 120)->unique('il_reminders_key');
            $t->unsignedTinyInteger('attempts')->default(0);
            $t->dateTime('sent_at')->nullable();
            $t->string('error', 160)->nullable();
            $t->timestamps();
            $t->index(['status', 'fire_at'], 'il_reminders_i1');
            $t->index(['task_id', 'status'], 'il_reminders_i2');
            $t->index(['list_id', 'status'], 'il_reminders_i3');
            $t->index(['user_id', 'fire_at'], 'il_reminders_i4');
        });

        Schema::create("{$db}.ilista_notes", function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('user_id');
            $t->string('title', 120)->nullable();
            $t->text('body')->nullable();
            $t->boolean('pinned')->default(false);
            $t->unsignedBigInteger('task_id')->nullable();
            $t->unsignedBigInteger('list_id')->nullable();
            $t->timestamps();
            $t->softDeletes();
            $t->index(['user_id', 'pinned', 'updated_at'], 'il_notes_i1');
        });

        // Income and expenses, typed in by hand. No bank links.
        Schema::create("{$db}.ilista_money", function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('user_id');
            $t->string('type', 8);                             // expense | income
            $t->decimal('amount', 12, 2);
            $t->date('on');
            $t->string('category', 40);
            $t->string('method', 12)->default('cash');
            $t->string('note', 160)->nullable();
            $t->timestamps();
            $t->index(['user_id', 'on'], 'il_money_i1');
            $t->index(['user_id', 'type', 'category', 'on'], 'il_money_i2');
        });

        // A monthly budget: overall (category null) or for one category.
        Schema::create("{$db}.ilista_budgets", function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('user_id');
            $t->string('category', 40)->default('');           // '' = all spending
            $t->decimal('amount', 12, 2);
            $t->json('alerts')->nullable();                    // percentages to warn at, e.g. [50, 80, 100]
            $t->json('alerted')->nullable();                   // {"2027-01": [50, 80]}: each warning once a month
            $t->timestamps();
            $t->unique(['user_id', 'category'], 'il_budgets_u1');
        });

        Schema::create("{$db}.ilista_goals", function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('user_id');
            $t->string('title', 80);
            $t->decimal('target', 12, 2);
            $t->decimal('saved', 12, 2)->default(0);           // sum of its moves, kept in step in one transaction
            $t->date('target_date')->nullable();
            $t->dateTime('archived_at')->nullable();
            $t->timestamps();
            $t->index(['user_id', 'archived_at'], 'il_goals_i1');
        });

        Schema::create("{$db}.ilista_goal_moves", function (Blueprint $t) use ($db) {
            $t->id();
            $t->foreignId('goal_id')->references('id')->on("{$db}.ilista_goals")->cascadeOnDelete();
            $t->decimal('amount', 12, 2);                      // negative = taken out
            $t->date('on');
            $t->string('note', 120)->nullable();
            $t->timestamp('created_at')->nullable();
            $t->index(['goal_id', 'on'], 'il_goal_moves_i1');
        });

        Schema::create("{$db}.ilista_prefs", function (Blueprint $t) {
            $t->unsignedBigInteger('user_id')->primary();
            $t->string('tz', 40)->default('Asia/Manila');
            $t->boolean('push')->default(true);
            $t->boolean('push_details')->default(false);       // show the task title on the lock screen
            $t->boolean('summary')->default(true);
            $t->string('summary_at', 5)->default('07:00');
            $t->dateTime('next_summary_at')->nullable();       // app time zone
            $t->string('quiet_from', 5)->nullable();           // "22:00"
            $t->string('quiet_to', 5)->nullable();             // "06:00"
            $t->unsignedTinyInteger('nag_hours')->default(3);  // repeat for undone tasks every N hours (0 = never)
            $t->json('muted')->nullable();                     // categories with no reminders
            $t->json('categories')->nullable();                // the user's own categories
            $t->boolean('ai')->default(true);
            $t->timestamps();
            $t->index(['summary', 'next_summary_at'], 'il_prefs_i1');
        });
    }

    public function down(): void
    {
        $db = config('database.domains.ilista');
        foreach (['ilista_prefs', 'ilista_goal_moves', 'ilista_goals', 'ilista_budgets', 'ilista_money', 'ilista_notes', 'ilista_reminders', 'ilista_list_items', 'ilista_lists', 'ilista_tasks'] as $t) {
            Schema::dropIfExists("{$db}.{$t}");
        }
    }
};
