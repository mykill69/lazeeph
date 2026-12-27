<?php

namespace Tests\Feature;

use App\Services\OtpService;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class AuthTest extends TestCase
{
    public function test_guest_passenger_signs_in_with_otp(): void
    {
        $this->city('kabankalan');
        $code = app(OtpService::class)->issue('09171234567');
        $this->postJson('/api/v1/auth/otp/verify', ['phone' => '0917 123 4567', 'code' => '000000', 'role' => 'passenger'])->assertStatus(422);
        $res = $this->postJson('/api/v1/auth/otp/verify', ['phone' => '+63 917 123 4567', 'code' => $code, 'role' => 'passenger', 'name' => 'Ana'])
            ->assertOk();
        $this->assertTrue($res->json('user.is_guest'));
        $this->assertNotEmpty($res->json('token'));
        // The OTP is single-use.
        $this->postJson('/api/v1/auth/otp/verify', ['phone' => '09171234567', 'code' => $code, 'role' => 'passenger'])->assertStatus(422);
        // Audit has the attempts but never the code.
        $this->assertSame(0, DB::connection('audit')->table('login_history')->where('identifier', 'like', "%{$code}%")->count());
    }

    public function test_a_stranger_guessing_cannot_use_up_the_owners_tries(): void
    {
        $this->city('kabankalan');
        $code = app(OtpService::class)->issue('09171234568');   // asked for from 127.0.0.1
        $wrong = $code === '111111' ? '222222' : '111111';
        $stranger = fn () => $this->withServerVariables(['REMOTE_ADDR' => '10.9.9.9'])
            ->postJson('/api/v1/auth/otp/verify', ['phone' => '09171234568', 'code' => $wrong, 'role' => 'passenger']);
        for ($i = 0; $i < 5; $i++) $stranger()->assertStatus(422);
        // The stranger is now out of tries, even with the right code...
        $this->withServerVariables(['REMOTE_ADDR' => '10.9.9.9'])
            ->postJson('/api/v1/auth/otp/verify', ['phone' => '09171234568', 'code' => $code, 'role' => 'passenger'])->assertStatus(422);
        // ...but the owner, on the network that asked for the code, still signs in.
        $this->withServerVariables(['REMOTE_ADDR' => '127.0.0.1'])
            ->postJson('/api/v1/auth/otp/verify', ['phone' => '09171234568', 'code' => $code, 'role' => 'passenger', 'name' => 'Ana'])->assertOk();
    }

    public function test_non_driver_number_cannot_sign_in_as_driver(): void
    {
        $code = app(OtpService::class)->issue('09170000001');
        $this->postJson('/api/v1/auth/otp/verify', ['phone' => '09170000001', 'code' => $code, 'role' => 'driver'])->assertStatus(422);
    }

    public function test_staff_login_and_suspended_staff_blocked(): void
    {
        $u = $this->staff('ctramo_admin');
        $this->postJson('/api/v1/auth/staff/login', ['email' => $u->email, 'password' => 'wrong'])->assertStatus(422);
        $this->postJson('/api/v1/auth/staff/login', ['email' => $u->email, 'password' => 'Secret!Pass123'])->assertOk()->assertJsonStructure(['token']);
        $u->update(['status' => 'suspended']);
        $this->postJson('/api/v1/auth/staff/login', ['email' => $u->email, 'password' => 'Secret!Pass123'])->assertStatus(422);
    }

    public function test_unauthenticated_requests_get_json_401(): void
    {
        $this->get('/api/v1/passenger/bookings/active')->assertStatus(401)->assertJson(['message' => 'Unauthenticated.']);
    }
}
