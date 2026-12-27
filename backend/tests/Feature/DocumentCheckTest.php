<?php

namespace Tests\Feature;

use App\Models\Rider;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** Rider sign-up with the document check on: the licence, OR and CR photos are read (LTO document, not expired). */
class DocumentCheckTest extends TestCase
{
    private function service(array $docs, int $status = 200): void
    {
        config(['trike.face.enabled' => true, 'trike.face.documents' => true, 'trike.face.key' => 'test-key']);
        Http::swap(new \Illuminate\Http\Client\Factory);
        Http::fake(['127.0.0.1:8765/documents' => Http::response(['documents' => $docs], $status), '*' => Http::response([], 500)]);
    }

    private function apply(User $u)
    {
        return $this->actingAs($u)->post('/api/v1/rider/apply', [
            'name' => 'Juan Rider', 'privacy_consent' => '1', 'vehicle_type' => 'motorcycle', 'plate_no' => 'K482AB', 'licence_class' => 'non_professional',
            'id_photo' => UploadedFile::fake()->image('licence.jpg'), 'or_photo' => UploadedFile::fake()->image('or.jpg'), 'cr_photo' => UploadedFile::fake()->image('cr.jpg'),
        ], ['Accept' => 'application/json']);
    }

    private const GOOD = ['licence' => ['ok' => true, 'number' => 'K07-19-314159', 'expires' => '2031-03-14'], 'or' => ['ok' => true, 'valid_until' => '2027-09-30'], 'cr' => ['ok' => true]];

    public function test_the_number_and_dates_come_from_the_photos(): void
    {
        Storage::fake('local');
        $u = User::create(['phone' => '09215550101', 'name' => 'J', 'role' => 'rider', 'city_id' => $this->city()->id]);
        $this->service(self::GOOD);
        $this->actingAs($u)->getJson('/api/v1/rider/me')->assertJsonPath('reads_documents', true);
        $this->apply($u)->assertCreated()->assertJsonPath('rider.status', 'pending');
        $r = Rider::where('user_id', $u->id)->first();
        $this->assertSame('K07-19-314159', $r->id_number);
        // Stored encrypted: the database row never holds the licence number itself.
        $raw = \DB::table($r->getTable())->where('id', $r->id)->value('id_number');
        $this->assertStringNotContainsString('314159', $raw);
        $this->assertSame(Rider::idHash('K07-19-314159'), $r->id_number_hash);
        $this->assertSame('2031-03-14', $r->licence_expires_on->toDateString());
        $this->assertSame('2027-09-30', $r->registration_expires_on->toDateString());
        Http::assertSent(fn ($req) => $req->hasHeader('X-Face-Key', 'test-key') && $req['name'] === 'Juan Rider' && isset($req['documents']['licence'], $req['documents']['or'], $req['documents']['cr']));
    }

    public function test_a_licence_already_on_another_account_is_refused(): void
    {
        Storage::fake('local');
        $c = $this->city();
        $first = User::create(['phone' => '09215550105', 'name' => 'J', 'role' => 'rider', 'city_id' => $c->id]);
        Rider::create(['city_id' => $c->id, 'user_id' => $first->id, 'status' => 'active', 'vehicle_type' => 'motorcycle', 'id_type' => "Driver's license", 'id_number' => 'K07-19-314159']);
        $u = User::create(['phone' => '09215550106', 'name' => 'J', 'role' => 'rider', 'city_id' => $c->id]);
        $this->service(self::GOOD);
        $this->apply($u)->assertStatus(422)->assertJsonPath('errors.id_photo.0', "This driver's licence is already registered on another LazeePH rider account.");
        $this->assertFalse(Rider::where('user_id', $u->id)->exists());
    }

    public function test_the_name_must_be_the_one_on_the_licence(): void
    {
        Storage::fake('local');
        $u = User::create(['phone' => '09215550103', 'name' => 'J', 'role' => 'rider', 'city_id' => $this->city()->id]);
        $this->service(['licence' => ['ok' => false, 'reason' => 'name_mismatch', 'number' => 'K07-19-314159', 'expires' => '2031-03-14']] + self::GOOD);
        $this->apply($u)->assertStatus(422)->assertJsonPath('errors.name.0', "Your name must be the same as on your driver's licence.");
    }

    public function test_a_rider_changes_vehicle_with_a_new_or_cr_and_keeps_their_verified_name(): void
    {
        Storage::fake('local');
        $c = $this->city();
        $u = User::create(['phone' => '09215550104', 'name' => 'Juan Rider', 'role' => 'rider', 'city_id' => $c->id]);
        $r = Rider::create(['city_id' => $c->id, 'user_id' => $u->id, 'status' => 'active', 'face_status' => 'passed', 'face_checked_at' => now(), 'vehicle_type' => 'motorcycle', 'plate_no' => 'OLD 1',
            'id_type' => "Driver's license", 'id_number' => 'K07-19-314159', 'licence_expires_on' => '2031-03-14', 'registration_expires_on' => '2027-01-31']);
        // A relative's motorcycle: the OR/CR is read (LTO, not expired) but the owner's name isn't checked.
        $this->service(['or' => ['ok' => true, 'valid_until' => '2027-09-30'], 'cr' => ['ok' => true]]);
        $this->actingAs($u)->post('/api/v1/rider/vehicle', ['vehicle_type' => 'motorcycle', 'plate_no' => 'k482ab',
            'or_photo' => UploadedFile::fake()->image('or.jpg'), 'cr_photo' => UploadedFile::fake()->image('cr.jpg')], ['Accept' => 'application/json'])
            ->assertOk()->assertJsonPath('rider.plate_no', 'K482AB')->assertJsonPath('rider.registration_expires_on', '2027-09-30')
            ->assertJsonPath('rider.verified', true)->assertJsonPath('rider.licence_last4', '4159');
        Http::assertSent(fn ($req) => ! isset($req['documents']['licence']) && $req['name'] === null);
        $this->assertCount(2, Storage::disk('local')->allFiles(), 'the new OR and CR, encrypted');

        // The verified name can't be edited; the emergency contact can.
        $this->actingAs($u)->patchJson('/api/v1/me', ['name' => 'Someone Else', 'emergency_contact' => ['name' => 'Ana', 'phone' => '09171234567']])->assertOk();
        $this->assertSame('Juan Rider', $u->fresh()->name);
        $this->actingAs($u)->getJson('/api/v1/rider/me')->assertJsonPath('user.emergency_contact.name', 'Ana');
    }

    public function test_wrong_or_expired_documents_are_refused_and_nothing_is_saved(): void
    {
        Storage::fake('local');
        $u = User::create(['phone' => '09215550102', 'name' => 'J', 'role' => 'rider', 'city_id' => $this->city()->id]);
        $this->service(['licence' => ['ok' => false, 'reason' => 'not_licence']] + self::GOOD);
        $this->apply($u)->assertStatus(422)->assertJsonValidationErrors('id_photo');
        $this->service(['or' => ['ok' => false, 'reason' => 'expired', 'valid_until' => '2025-01-31']] + self::GOOD);
        $this->apply($u)->assertStatus(422)->assertJsonPath('errors.or_photo.0', 'Your registration expired on Jan 31, 2025. Renew it at the LTO first.');
        $this->service(['cr' => ['ok' => false, 'reason' => 'not_cr']] + self::GOOD);
        $this->apply($u)->assertStatus(422)->assertJsonValidationErrors('cr_photo');
        $this->assertFalse(Rider::where('user_id', $u->id)->exists());
        $this->assertSame([], Storage::disk('local')->allFiles(), 'no photo kept from a refused application');

        $this->service([], 500);   // the check is down: not the rider's fault
        $this->apply($u)->assertStatus(503)->assertJsonPath('code', 'documents_check_down');
    }
}
