<?php

namespace Tests\Feature;

use App\Models\FaceCheck;
use App\Models\Rider;
use App\Models\User;
use App\Support\SecureFile;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** Rider sign-up: a live face check must pass before the rider can be approved. The face service is faked here. */
class FaceCheckTest extends TestCase
{
    private const CONSENT = ['consent' => true, 'consent_version' => '2026-12-28'];

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        config(['trike.face.enabled' => true, 'trike.face.key' => 'test-key', 'trike.face.allow_emulator' => false]);
    }

    /** The local face service answers $response (the base test fakes every outside call with a 500 first). */
    private function service($response): void
    {
        Http::swap(new \Illuminate\Http\Client\Factory);
        Http::fake(['127.0.0.1:8765/check' => $response, '*' => Http::response([], 500)]);
    }

    private function applicant(): Rider
    {
        $c = $this->city();
        $u = User::create(['phone' => '0921'.random_int(1000000, 9999999), 'name' => 'New Rider', 'role' => 'rider', 'city_id' => $c->id]);
        return Rider::create(['city_id' => $c->id, 'user_id' => $u->id, 'status' => 'pending', 'face_status' => 'needed', 'vehicle_type' => 'motorcycle',
            'plate_no' => 'ABC 123', 'id_type' => "Driver's license", 'id_number' => 'N01-23-456789',
            'licence_expires_on' => now()->addYear(), 'registration_expires_on' => now()->addMonths(3),
            'id_photo_path' => SecureFile::put(UploadedFile::fake()->image('licence.jpg'), 'riders')])->load('user');
    }

    private function send(Rider $r, int $id, array $extra = [])
    {
        $steps = ['center', 'center', 'left', 'left', 'right', 'right'];
        return $this->actingAs($r->user)->post('/api/v1/rider/face/check', ['check_id' => $id, 'steps' => $steps,
            'frames' => array_map(fn () => UploadedFile::fake()->image('f.jpg', 480, 640), $steps)] + $extra, ['Accept' => 'application/json']);
    }

    public function test_a_bicycle_rider_with_another_id_waits_for_staff_even_after_a_matching_face(): void
    {
        $r = $this->applicant();
        $r->update(['vehicle_type' => 'bicycle', 'id_type' => 'Barangay ID', 'plate_no' => null]);   // no document was machine-read
        $img = UploadedFile::fake()->image('s.jpg');
        $this->service(Http::response(['passed' => true, 'reasons' => [], 'match' => 0.7, 'real' => 0.97, 'embedding' => array_fill(0, 128, 0.1), 'selfie' => base64_encode(file_get_contents($img->getRealPath()))]));
        $start = $this->actingAs($r->user)->postJson('/api/v1/rider/face/start', self::CONSENT)->assertOk();
        $this->send($r, $start->json('check.id'))->assertOk()->assertJsonPath('approved', false);
        $r->refresh();
        $this->assertNull($r->approve_at, 'not approved by the machine');
        $this->travel(2)->hours();
        \App\Models\Rider::approveDue();
        $this->assertSame('pending', $r->fresh()->status);
    }

    public function test_a_passed_check_keeps_an_encrypted_selfie_and_allows_approval(): void
    {
        $r = $this->applicant();
        $img = UploadedFile::fake()->image('s.jpg');
        $selfie = base64_encode(file_get_contents($img->getRealPath()));
        $this->service(Http::response(['passed' => true, 'reasons' => [], 'match' => 0.61, 'real' => 0.97, 'embedding' => array_fill(0, 128, 0.1), 'selfie' => $selfie]));

        $start = $this->actingAs($r->user)->postJson('/api/v1/rider/face/start', self::CONSENT)->assertOk();
        $this->assertSame('center', $start->json('check.steps.0'));
        $this->assertEqualsCanonicalizing(['left', 'right'], array_slice($start->json('check.steps'), 1));
        $this->send($r, $start->json('check.id'))->assertOk()->assertJsonPath('passed', true)->assertJsonPath('approved', false);

        Http::assertSent(fn ($req) => $req->hasHeader('X-Face-Key', 'test-key') && count($req['frames']) === 6 && $req['id_photo'] !== '');
        $r->refresh();
        $this->assertSame('passed', $r->face_status);
        $this->assertSame('pending', $r->status, 'approval waits a while, like a real review');
        $this->assertNotNull($r->approve_at);
        $this->actingAs($r->user)->getJson('/api/v1/rider/me')->assertJsonPath('rider.status', 'pending');

        $this->travel(46)->seconds();
        $this->actingAs($r->user)->getJson('/api/v1/rider/me')->assertJsonPath('rider.status', 'active')->assertJsonPath('rider.approve_at', null);
        \App\Models\Rider::approveDue();   // the scheduler running too must not approve or notify twice
        $r->refresh();
        $this->assertSame('active', $r->status);
        $this->assertNotNull($r->rider_code);
        $this->assertSame(1, \App\Models\AppNotification::where('user_id', $r->user_id)->where('type', 'rider.approve')->count());
        $this->assertStringEndsWith('.enc', $r->selfie_path);
        $this->assertNotNull(FaceCheck::where('status', 'passed')->first()->embedding, 'face data kept (encrypted) for duplicate checks');
        $this->assertArrayNotHasKey('embedding', FaceCheck::first()->toArray(), 'never sent out');
        // The same check can't be used twice.
        $this->send($r, $start->json('check.id'))->assertStatus(409);
    }

    public function test_a_failed_check_blocks_approval_and_explains_why(): void
    {
        $r = $this->applicant();
        $this->service(Http::response(['passed' => false, 'reasons' => ['not_live', 'not_same_as_id']]));
        $id = $this->actingAs($r->user)->postJson('/api/v1/rider/face/start', self::CONSENT)->json('check.id');
        $this->send($r, $id)->assertStatus(422)->assertJsonPath('passed', false)
            ->assertJsonFragment(['messages' => ['This looks like a photo or a screen, not a live face. Use your own face in front of the camera.', 'Your face does not match the photo on your licence.']]);
        $this->assertSame('failed', $r->fresh()->face_status);

        $r->update(['rider_group_id' => \App\Models\RiderGroup::create(['city_id' => $r->city_id, 'name' => 'G'])->id]);
        $owner = $this->staff('super_admin');
        $this->actingAs($owner)->postJson("/api/v1/admin/riders/{$r->id}/decide", ['decision' => 'approve'])->assertStatus(409)->assertJsonPath('code', 'face_check_needed');
    }

    public function test_emulators_tries_and_a_down_service(): void
    {
        $r = $this->applicant();
        $this->service(Http::response('', 500));
        $id = $this->actingAs($r->user)->postJson('/api/v1/rider/face/start', self::CONSENT)->json('check.id');
        $this->send($r, $id)->assertStatus(503);                       // our fault: not counted as a failure
        $this->assertSame('needed', $r->fresh()->face_status);

        $id = $this->actingAs($r->user)->postJson('/api/v1/rider/face/start', self::CONSENT)->json('check.id');
        $this->send($r, $id, ['device' => ['virtual' => 1]])->assertStatus(422)->assertJsonPath('reasons.0', 'emulator');

        for ($i = 0; $i < 4; $i++) $this->actingAs($r->user)->postJson('/api/v1/rider/face/start', self::CONSENT)->assertOk();
        $this->actingAs($r->user)->postJson('/api/v1/rider/face/start', self::CONSENT)->assertStatus(429)->assertJsonPath('code', 'face_tries');
    }

    public function test_a_verified_account_works_on_one_phone_and_moves_with_a_face_check(): void
    {
        $r = $this->applicant();
        $r->update(['status' => 'active', 'face_status' => 'passed', 'face_checked_at' => now(), 'rider_code' => 'TES-R00001',
            'selfie_path' => SecureFile::put(UploadedFile::fake()->image('me.jpg'), 'riders')]);
        $old = ['X-Klik-Device' => str_repeat('a', 32)];
        $new = ['X-Klik-Device' => str_repeat('b', 32)];
        $u = $r->user;
        $oldToken = $u->createToken('old phone', ['rider'])->accessToken;

        // The first phone seen is linked; another phone is locked out of everything but moving the account.
        $this->actingAs($u)->getJson('/api/v1/rider/me', $old)->assertOk()->assertJsonPath('rider.device_ok', true);
        $this->actingAs($u)->getJson('/api/v1/rider/jobs', $old)->assertOk();
        $this->actingAs($u)->getJson('/api/v1/rider/me', $new)->assertOk()->assertJsonPath('rider.device_ok', false);
        $this->actingAs($u)->getJson('/api/v1/rider/jobs', $new)->assertStatus(403)->assertJsonPath('code', 'device_locked');
        $this->actingAs($u)->postJson('/api/v1/rider/device/start', self::CONSENT, $old)->assertStatus(409)->assertJsonPath('code', 'device_ok');

        // A failed face check changes nothing (and doesn't touch the verified status).
        $id = $this->actingAs($u)->postJson('/api/v1/rider/device/start', self::CONSENT, $new)->assertOk()->json('check.id');
        $this->assertSame('device_move', FaceCheck::find($id)->purpose);
        $this->service(Http::response(['passed' => false, 'reasons' => ['not_same_as_id'], 'match' => 0.1, 'real' => 0.99]));
        $this->withHeaders($new)->send($r, $id)->assertStatus(422);
        $this->assertSame('passed', $r->fresh()->face_status);
        $this->actingAs($u)->getJson('/api/v1/rider/jobs', $new)->assertStatus(403);

        // Passed: this phone is the only one now, and the old phone is signed out.
        $id = $this->actingAs($u)->postJson('/api/v1/rider/device/start', self::CONSENT, $new)->json('check.id');
        $this->service(Http::response(['passed' => true, 'reasons' => [], 'match' => 0.8, 'real' => 0.99, 'embedding' => [0.1], 'selfie' => base64_encode('x')]));
        $this->withHeaders($new)->send($r, $id)->assertOk()->assertJsonPath('moved', true);
        Http::assertSent(fn ($req) => $req['known'] === [] && $req['id_photo'] !== '');   // compared with the verified face, no duplicate search
        $this->actingAs($u)->getJson('/api/v1/rider/jobs', $new)->assertOk();
        $this->actingAs($u)->getJson('/api/v1/rider/jobs', $old)->assertStatus(403);
        $this->assertNull(\Laravel\Sanctum\PersonalAccessToken::find($oldToken->id), 'old phone signed out');
    }

    public function test_no_face_check_without_consent_and_deleting_the_account_removes_the_data(): void
    {
        $r = $this->applicant();
        $this->actingAs($r->user)->postJson('/api/v1/rider/face/start')->assertStatus(422)->assertJsonValidationErrors('consent');
        $id = $this->actingAs($r->user)->postJson('/api/v1/rider/face/start', self::CONSENT)->assertOk()->json('check.id');
        $this->assertSame('2026-12-28', FaceCheck::find($id)->consent_version);
        $this->assertNotNull(FaceCheck::find($id)->consented_at);

        $this->service(Http::response(['passed' => true, 'reasons' => [], 'match' => 0.8, 'real' => 0.99, 'embedding' => [0.1], 'selfie' => base64_encode('x')]));
        $this->send($r, $id)->assertOk();
        $this->assertNotEmpty(Storage::disk('local')->allFiles());

        // Delete my account: documents and face photo gone at once, face data too (the rider wasn't suspended).
        $this->actingAs($r->user)->deleteJson('/api/v1/me', ['confirm' => 'DELETE'])->assertNoContent();
        $this->assertSame([], Storage::disk('local')->allFiles());
        $this->assertNull(FaceCheck::find($id)->embedding);
        $this->assertSame("", $r->fresh()->id_number);
    }

    public function test_a_suspended_rider_who_deletes_their_account_keeps_face_data_for_a_year_only(): void
    {
        $r = $this->applicant();
        $check = FaceCheck::create(['user_id' => $r->user_id, 'purpose' => 'rider_signup', 'steps' => ['center'], 'status' => 'passed', 'embedding' => [0.1], 'expires_at' => now()]);
        $r->update(['status' => 'suspended']);
        $this->actingAs($r->user)->deleteJson('/api/v1/me', ['confirm' => 'DELETE'])->assertNoContent();
        $this->assertNotNull($check->fresh()->embedding, 'kept, to stop them signing up again under another number');
        $this->assertSame('N01-23-456789', $r->fresh()->id_number);
        $this->travel(366)->days();
        $this->artisan('trike:prune')->assertSuccessful();
        $this->assertNull($check->fresh()->embedding);
        $this->assertSame("", $r->fresh()->id_number);
    }
}
