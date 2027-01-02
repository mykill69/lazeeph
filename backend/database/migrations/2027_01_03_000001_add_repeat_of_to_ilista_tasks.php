<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Ticking off one time of a repeating task saves that time as its own done row (repeat_of = the repeating task),
 * so it shows under Done, and the repeating task moves on to its next time.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table(config('database.domains.ilista').'.ilista_tasks', function (Blueprint $t) {
            $t->unsignedBigInteger('repeat_of')->nullable()->after('parent_id');
            $t->index('repeat_of', 'il_tasks_i4');
        });
    }

    public function down(): void
    {
        Schema::table(config('database.domains.ilista').'.ilista_tasks', function (Blueprint $t) {
            $t->dropIndex('il_tasks_i4');
            $t->dropColumn('repeat_of');
        });
    }
};
