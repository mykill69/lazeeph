<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** Profile picture: re-encoded, stored encrypted, visible only to its owner, gone with the account. */
class AvatarTest extends TestCase
{
    public function test_a_passenger_sets_views_and_removes_their_profile_picture(): void
    {
        Storage::fake('local');
        $city = $this->city();
        $me = User::create(['phone' => '09189990021', 'role' => 'passenger', 'name' => 'Liza Ramos', 'city_id' => $city->id]);
        $other = User::create(['phone' => '09189990022', 'role' => 'passenger', 'name' => 'Ana Reyes', 'city_id' => $city->id]);

        $this->actingAs($me)->getJson('/api/v1/me')->assertJsonPath('avatar', null);
        $this->actingAs($me)->get('/api/v1/me/avatar')->assertNotFound();

        // Not an image, or too small: refused.
        $this->actingAs($me)->post('/api/v1/me/avatar', ['photo' => UploadedFile::fake()->create('x.pdf', 10, 'application/pdf')], ['Accept' => 'application/json'])->assertStatus(422);
        $this->actingAs($me)->post('/api/v1/me/avatar', ['photo' => UploadedFile::fake()->image('tiny.png', 20, 20)], ['Accept' => 'application/json'])->assertStatus(422);

        $res = $this->actingAs($me)->post('/api/v1/me/avatar', ['photo' => UploadedFile::fake()->image('me.png', 900, 600)], ['Accept' => 'application/json'])->assertOk();
        $this->assertNotNull($res->json('avatar'));
        $path = $me->fresh()->avatar_path;
        $this->assertStringEndsWith('.enc', $path);
        // On disk only scrambled bytes; served back as a 512 px square JPEG to its owner.
        $this->assertStringNotContainsString('JFIF', Storage::disk('local')->get($path));
        $img = $this->actingAs($me)->get('/api/v1/me/avatar')->assertOk()->assertHeader('Content-Type', 'image/jpeg');
        [$w, $h] = getimagesizefromstring($img->getContent());
        $this->assertSame([512, 512], [$w, $h]);
        $this->assertArrayNotHasKey('avatar_path', $me->fresh()->toArray());

        // Someone else's request only ever reaches their own (missing) picture.
        $this->actingAs($other)->get('/api/v1/me/avatar')->assertNotFound();

        // A new photo replaces the old file.
        $this->actingAs($me)->post('/api/v1/me/avatar', ['photo' => UploadedFile::fake()->image('new.jpg', 300, 300)], ['Accept' => 'application/json'])->assertOk();
        Storage::disk('local')->assertMissing($path);

        $this->actingAs($me)->deleteJson('/api/v1/me/avatar')->assertOk()->assertJsonPath('avatar', null);
        $this->assertNull($me->fresh()->avatar_path);
        $this->assertSame([], Storage::disk('local')->allFiles('avatars'));
    }

    public function test_deleting_the_account_deletes_the_picture(): void
    {
        Storage::fake('local');
        $me = User::create(['phone' => '09189990023', 'role' => 'passenger', 'name' => 'Liza Ramos', 'city_id' => $this->city()->id]);
        $this->actingAs($me)->post('/api/v1/me/avatar', ['photo' => UploadedFile::fake()->image('me.png', 200, 200)], ['Accept' => 'application/json'])->assertOk();
        $this->actingAs($me)->deleteJson('/api/v1/me', ['confirm' => 'DELETE'])->assertNoContent();
        $this->assertSame([], Storage::disk('local')->allFiles('avatars'));
        $this->assertNull($me->fresh()->avatar_path);
    }
}
