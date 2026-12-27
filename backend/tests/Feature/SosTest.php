<?php

namespace Tests\Feature;

use App\Models\SosIncident;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class SosTest extends TestCase
{
    private function sos(): array
    {
        $d = $this->driver();
        $p = $this->passenger();
        $id = $this->book($p)->json('booking.id');
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/accept")->assertOk();
        $ref = Str::uuid()->toString();
        $res = $this->actingAs($p)->postJson('/api/v1/passenger/sos', ['client_ref' => $ref, 'booking_id' => $id, 'lat' => 9.99, 'lng' => 122.81, 'accuracy' => 15]);
        return [$d, $p, $id, $ref, $res];
    }

    public function test_passenger_sos_is_recorded_logged_and_idempotent(): void
    {
        [$d, $p, $id, $ref, $res] = $this->sos();
        $res->assertCreated();
        $this->assertStringStartsWith('SOS-', $res->json('reference'));
        $incident = SosIncident::firstOrFail();
        $this->assertSame($d->driver_code, $incident->driver_code);
        $this->assertSame($d->vehicle->plate_no, $incident->plate_no);
        $this->assertSame(1, DB::connection('audit')->table('sos_logs')->where('action', 'triggered')->count());

        $this->actingAs($p)->postJson('/api/v1/passenger/sos', ['client_ref' => $ref, 'booking_id' => $id])->assertOk()
            ->assertJsonPath('reference', $res->json('reference'));
        $this->assertSame(1, SosIncident::count());
    }

    public function test_sos_requires_own_active_booking(): void
    {
        [$d, $p, $id] = $this->sos();
        $this->actingAs($this->passenger())->postJson('/api/v1/passenger/sos', ['client_ref' => Str::uuid(), 'booking_id' => $id])
            ->assertStatus(422)->assertJsonPath('code', 'sos_no_active_booking');
    }

    public function test_drivers_cannot_see_incidents_and_ctramo_admins_act_on_a_summary(): void
    {
        [$d] = $this->sos();
        $sos = SosIncident::firstOrFail();
        $this->actingAs($d->user)->getJson("/api/v1/admin/sos/{$sos->id}")->assertForbidden();
        $this->actingAs($d->user)->postJson("/api/v1/admin/sos/{$sos->id}/status", ['status' => 'closed'])->assertForbidden();

        // A CTRAMO admin sees a summary without passenger identity or precise coordinates, but can act on the incident.
        $admin = $this->staff('ctramo_admin');
        $view = $this->actingAs($admin)->getJson("/api/v1/admin/sos/{$sos->id}")->assertOk()->assertJsonPath('can_manage', true);
        $this->assertArrayNotHasKey('passenger', $view->json());
        $this->assertTrue($view->json('trigger.approximate'));
        $this->actingAs($admin)->getJson("/api/v1/admin/sos/{$sos->id}")->assertOk(); // console re-poll
        $this->assertSame(1, DB::connection('audit')->table('sos_logs')->where('action', 'viewed')->count()); // one view entry, not one per poll
        $this->actingAs($admin)->postJson("/api/v1/admin/sos/{$sos->id}/status", ['status' => 'resolved', 'notes' => 'Called passenger; false alarm.', 'false_alarm' => true])
            ->assertOk()->assertJsonPath('status', 'resolved');
    }

    public function test_responder_workflow_forward_only_with_notes_to_resolve(): void
    {
        [$d, $p] = $this->sos();
        $sos = SosIncident::firstOrFail();
        $r = $this->staff('responder');

        $this->actingAs($r)->getJson("/api/v1/admin/sos/{$sos->id}")->assertOk()->assertJsonPath('passenger.phone', $p->phone);
        $this->actingAs($r)->postJson("/api/v1/admin/sos/{$sos->id}/status", ['status' => 'acknowledged'])->assertOk();
        $this->actingAs($r)->postJson("/api/v1/admin/sos/{$sos->id}/assign", ['user_id' => $r->id])->assertOk()->assertJsonPath('status', 'assigned');
        $this->actingAs($r)->postJson("/api/v1/admin/sos/{$sos->id}/status", ['status' => 'acknowledged'])->assertStatus(409);
        $this->actingAs($r)->postJson("/api/v1/admin/sos/{$sos->id}/status", ['status' => 'resolved'])->assertStatus(422);
        $this->actingAs($r)->postJson("/api/v1/admin/sos/{$sos->id}/status", ['status' => 'resolved', 'notes' => 'Unit met passenger; safe.'])->assertOk();
        $this->actingAs($r)->postJson("/api/v1/admin/sos/{$sos->id}/status", ['status' => 'closed'])->assertOk();
        $this->actingAs($r)->postJson("/api/v1/admin/sos/{$sos->id}/status", ['status' => 'closed'])->assertStatus(409);

        $this->assertSame(['triggered', 'viewed', 'status', 'assigned', 'status', 'status'],
            DB::connection('audit')->table('sos_logs')->orderBy('id')->pluck('action')->all());
    }

    public function test_quick_passenger_cancel_resolves_and_keeps_the_record(): void
    {
        [$d, $p] = $this->sos();
        $sos = SosIncident::firstOrFail();
        $this->actingAs($p)->postJson("/api/v1/passenger/sos/{$sos->id}/cancel", ['reason' => 'Pressed by mistake'])->assertOk()
            ->assertJsonPath('passenger_cancelled', true)->assertJsonPath('status', 'resolved');
        $this->assertSame(1, SosIncident::count());
        $this->assertStringContainsString('Pressed by mistake', $sos->fresh()->resolution);
    }

    public function test_late_passenger_cancel_stays_open_for_responders_to_verify(): void
    {
        [$d, $p] = $this->sos();
        $sos = SosIncident::firstOrFail();
        SosIncident::whereKey($sos->id)->update(['created_at' => now()->subMinutes(5)]);
        $this->actingAs($p)->postJson("/api/v1/passenger/sos/{$sos->id}/cancel", ['reason' => 'I am safe now'])->assertOk()
            ->assertJsonPath('passenger_cancelled', true)->assertJsonPath('status', 'new');
        $this->assertNull($sos->fresh()->resolved_at);
    }
}
