<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * The app is now LazeePH (was KLIK). Renames the brand in stored text and moves cities still on the old
 * blue to the LazeePH orange. REPLACE is case-sensitive, so web paths such as /klik/ride are untouched.
 */
return new class extends Migration
{
    private array $text = [
        'cities' => ['app_name'], 'ads' => ['advertiser', 'title', 'body'],
        'announcements' => ['title', 'body'], 'app_notifications' => ['title', 'body'],
    ];

    public function up(): void
    {
        $this->swap('KLIK', 'LazeePH');
        DB::table('cities')->where('primary_color', '#1F4FD8')->update(['primary_color' => '#C24B06']);
    }

    public function down(): void
    {
        $this->swap('LazeePH', 'KLIK');
        DB::table('cities')->where('primary_color', '#C24B06')->update(['primary_color' => '#1F4FD8']);
    }

    private function swap(string $from, string $to): void
    {
        foreach ($this->text as $table => $cols) {
            foreach ($cols as $c) {
                if (! \Schema::hasColumn($table, $c)) continue;
                DB::table($table)->whereRaw("BINARY `$c` LIKE ?", ["%$from%"])
                    ->update([$c => DB::raw("REPLACE(`$c`, '$from', '$to')")]);
            }
        }
    }
};
