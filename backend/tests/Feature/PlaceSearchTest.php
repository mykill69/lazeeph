<?php

namespace Tests\Feature;

use App\Services\MapService;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** Place search: Photon first (part of a word, typos), local words tried in English, and "nothing found" is never cached. */
class PlaceSearchTest extends TestCase
{
    private function feature(string $name): array
    {
        return ['geometry' => ['coordinates' => [122.81, 9.99]], 'properties' => ['name' => $name, 'street' => 'Tan Lorenzo Street', 'city' => 'Kabankalan']];
    }

    public function test_search_uses_photon_translates_local_words_and_does_not_cache_misses(): void
    {
        Http::swap(new \Illuminate\Http\Client\Factory);
        Http::fake([
            'photon.komoot.io/api/?q=market*' => Http::response(['features' => [$this->feature('Kabankalan Public Market')]]),
            'photon.komoot.io/*' => Http::response(['features' => []]),
            '*' => Http::response([], 500),
        ]);
        $maps = app(MapService::class);

        $r = $maps->search('merkado', 9.99, 122.81);   // not on the map in Filipino: tried again as "market"
        $this->assertSame('Kabankalan Public Market', $r[0]['name']);
        $this->assertSame('Kabankalan Public Market, Tan Lorenzo Street, Kabankalan', $r[0]['address']);

        $this->assertSame([], $maps->search('zzqx', 9.99, 122.81));
        Http::swap(new \Illuminate\Http\Client\Factory);   // the place is on the map now
        Http::fake(['photon.komoot.io/*' => Http::response(['features' => [$this->feature('Zzqx Store')]])]);
        $this->assertSame('Zzqx Store', $maps->search('zzqx', 9.99, 122.81)[0]['name'], 'an earlier miss was not cached');
    }

    public function test_the_search_endpoint_answers_even_when_both_searches_are_down(): void
    {
        $this->city();
        $this->getJson('/api/v1/geo/search?q=market&city=testcity')->assertOk()->assertJsonPath('results', []);
    }
}
