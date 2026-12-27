<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;

class SuperAdminSeeder extends Seeder
{
    public function run()
    {
        $email = env('TRIKE_SUPERADMIN_EMAIL');
        $password = env('TRIKE_SUPERADMIN_PASSWORD');
        if (! $email || ! $password) {
            $this->command?->warn('TRIKE_SUPERADMIN_EMAIL / TRIKE_SUPERADMIN_PASSWORD not set: no super admin created.');
            return;
        }
        User::firstOrCreate(['email' => strtolower($email)], [
            'name' => 'Platform Super Admin', 'role' => 'super_admin', 'password' => bcrypt($password), 'city_id' => null,
        ]);
    }
}
