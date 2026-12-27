<?php

namespace Tests\Feature;

use App\Services\FaceService;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class FaceServiceTest extends TestCase
{
    public function test_a_busy_copy_is_skipped_for_a_free_one(): void
    {
        Http::swap(new \Illuminate\Http\Client\Factory);
        config(['trike.face.url' => 'http://face-a, http://face-b']);
        Http::fake(['face-a/*' => Http::response(['error' => 'busy'], 503), 'face-b/*' => Http::response(['passed' => true])]);
        for ($i = 0; $i < 5; $i++) $this->assertTrue(FaceService::post('/check', [], 5)->json('passed'));
    }

    public function test_no_free_copy_gives_null(): void
    {
        Http::swap(new \Illuminate\Http\Client\Factory);
        config(['trike.face.url' => 'http://face-a']);
        Http::fake(['face-a/*' => Http::response(['error' => 'busy'], 503)]);
        $this->assertNull(FaceService::post('/check', [], 5));
    }
}
