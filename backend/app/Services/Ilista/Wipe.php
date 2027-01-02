<?php

namespace App\Services\Ilista;

use Illuminate\Support\Facades\DB;

/** Deleting an account removes all of its iLista data for good (not soft-deleted). */
class Wipe
{
    public static function user(int $userId): void
    {
        $db = config('database.domains.ilista');
        $lists = DB::table("{$db}.ilista_lists")->where('user_id', $userId)->pluck('id');
        $goals = DB::table("{$db}.ilista_goals")->where('user_id', $userId)->pluck('id');
        DB::table("{$db}.ilista_list_items")->whereIn('list_id', $lists)->delete();
        DB::table("{$db}.ilista_goal_moves")->whereIn('goal_id', $goals)->delete();
        foreach (['ilista_reminders', 'ilista_tasks', 'ilista_lists', 'ilista_notes', 'ilista_money', 'ilista_budgets', 'ilista_goals', 'ilista_prefs'] as $t) {
            DB::table("{$db}.{$t}")->where('user_id', $userId)->delete();
        }
    }
}
