<?php

namespace Tests\Feature;

use App\Models\SosIncident;
use App\Models\User;
use Illuminate\Support\Str;
use Tests\TestCase;

class TeamTest extends TestCase
{
    public function test_ctramo_admin_sees_team_deploys_officers_and_sees_who_acted_on_sos(): void
    {
        $admin = $this->staff('ctramo_admin');
        $responder = $this->staff('responder');

        // An SOS that the responder resolves.
        $d = $this->driver();
        $p = $this->passenger();
        $id = $this->book($p)->json('booking.id');
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/accept")->assertOk();
        $this->actingAs($p)->postJson('/api/v1/passenger/sos', ['client_ref' => Str::uuid()->toString(), 'booking_id' => $id])->assertCreated();
        $sos = SosIncident::firstOrFail();
        $this->actingAs($responder)->postJson("/api/v1/admin/sos/{$sos->id}/status", ['status' => 'resolved', 'notes' => 'Met passenger at plaza.'])->assertOk();

        $c = $this->city();
        $this->actingAs($admin)->patchJson("/api/v1/admin/team/{$responder->id}/deployment", [
            'post_name' => 'Plaza', 'post_lat' => $c->map_center_lat, 'post_lng' => $c->map_center_lng, 'shift' => '06:00–14:00', 'on_duty' => true,
        ])->assertOk()->assertJsonPath('post.name', 'Plaza')->assertJsonPath('on_duty', true);

        $team = $this->actingAs($admin)->getJson('/api/v1/admin/team')->assertOk();
        $row = collect($team->json('staff'))->firstWhere('id', $responder->id);
        $this->assertSame(1, $row['sos']['resolved']);
        $this->assertTrue($row['on_duty']);

        $this->actingAs($admin)->getJson('/api/v1/admin/team/sos-actions')->assertOk()
            ->assertJsonPath('data.0.actor.name', $responder->name)->assertJsonPath('data.0.to', 'resolved')
            ->assertJsonPath('data.0.incident.reference', $sos->reference);
    }

    public function test_ctramo_admin_cannot_create_or_edit_accounts_above_their_level(): void
    {
        $admin = $this->staff('ctramo_admin');
        $cityAdmin = $this->staff('city_admin');
        $this->actingAs($admin)->postJson('/api/v1/admin/users', ['name' => 'X', 'email' => 'x@test.local', 'role' => 'city_admin',
            'password' => 'Secret!Pass123'])->assertStatus(422);
        $this->actingAs($admin)->patchJson("/api/v1/admin/users/{$cityAdmin->id}", ['status' => 'suspended'])->assertForbidden();
        // Responders see sensitive SOS details that CTRAMO admins don't: a CTRAMO admin can't make one (the City
        // Administrator does). A CTRAMO admin can still add CTRAMO admins.
        $this->actingAs($admin)->postJson('/api/v1/admin/users', ['name' => 'New Responder', 'email' => 'r@test.local', 'role' => 'responder',
            'password' => 'Secret!Pass123', 'badge_no' => 'RSP-100'])->assertStatus(422);
        $this->actingAs($cityAdmin)->postJson('/api/v1/admin/users', ['name' => 'New Responder', 'email' => 'r@test.local', 'role' => 'responder',
            'password' => 'Secret!Pass123', 'badge_no' => 'RSP-100'])->assertCreated();
        $this->actingAs($admin)->postJson('/api/v1/admin/users', ['name' => 'New Officer', 'email' => 'o@test.local', 'role' => 'ctramo_admin',
            'password' => 'Secret!Pass123'])->assertCreated();
        // Your own password, role or two-step sign-in can't be changed here (a stolen session would take the account).
        $this->actingAs($admin)->patchJson("/api/v1/admin/users/{$admin->id}", ['password' => 'Another!Pass456'])->assertStatus(422)->assertJsonPath('code', 'self_change');
    }

    public function test_staff_can_toggle_their_own_duty(): void
    {
        $r = $this->staff('responder');
        $this->actingAs($r)->postJson('/api/v1/admin/me/duty', ['on_duty' => true])->assertOk()->assertJsonPath('on_duty', true);
        $this->assertTrue($r->fresh()->on_duty);
    }

    public function test_passenger_must_register_a_name_before_booking(): void
    {
        $this->driver();
        $p = User::create(['phone' => '09189990001', 'role' => 'passenger', 'city_id' => $this->city()->id, 'is_guest' => true]);
        $this->actingAs($p)->getJson('/api/v1/me')->assertJsonPath('profile_complete', false);
        $this->actingAs($p)->withHeader('Idempotency-Key', 'key-noname-1')->postJson('/api/v1/passenger/bookings', $this->tripPayload())
            ->assertStatus(422)->assertJsonPath('code', 'profile_incomplete');

        $this->actingAs($p)->patchJson('/api/v1/me', ['first_name' => 'Maria Clara', 'middle_initial' => 'r', 'last_name' => 'Lim'])->assertOk()
            ->assertJsonPath('name', 'Maria Clara R. Lim')->assertJsonPath('profile_complete', false); // birthdate and consent still missing
        $this->actingAs($p)->withHeader('Idempotency-Key', 'key-noname-2')->postJson('/api/v1/passenger/bookings', $this->tripPayload())->assertCreated();
    }
}
