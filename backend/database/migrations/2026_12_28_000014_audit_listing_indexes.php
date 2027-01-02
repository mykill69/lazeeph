<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The audit trail page lists newest first, filtered by action and/or city. These two-column indexes let the database
 * read just one page of a big log instead of sorting all of it.
 */
return new class extends Migration
{
    protected $connection = 'audit';

    public function up(): void
    {
        Schema::connection('audit')->table('activity_logs', function (Blueprint $t) {
            $t->index(['action', 'id'], 'activity_action_id');
            $t->index(['city_id', 'id'], 'activity_city_id');
        });
        Schema::connection('audit')->table('security_events', fn (Blueprint $t) => $t->index(['type', 'id'], 'security_type_id'));
    }

    public function down(): void
    {
        Schema::connection('audit')->table('activity_logs', function (Blueprint $t) {
            $t->dropIndex('activity_action_id');
            $t->dropIndex('activity_city_id');
        });
        Schema::connection('audit')->table('security_events', fn (Blueprint $t) => $t->dropIndex('security_type_id'));
    }
};
