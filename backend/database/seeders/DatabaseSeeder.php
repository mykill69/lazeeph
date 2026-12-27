<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    /** Production-safe: pilot city configuration + platform super admin. Demo data only outside production. */
    public function run()
    {
        $this->call(CitySeeder::class);
        $this->call(SuperAdminSeeder::class);
        // Demo accounts share a known password: only on a developer's computer or in tests, never on any server
        // ("staging", "prod" or a typo would otherwise get them).
        if (app()->environment(['local', 'testing'])) {
            $this->call(DemoSeeder::class);
        }
    }
}
