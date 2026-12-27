<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\TripShare;
use App\Models\TrustedContact;
use App\Models\User;
use Illuminate\Support\Str;
use Tests\TestCase;

class TripSharingTest extends TestCase
{
    private function link(User $owner, User $contact, bool $accept = true): TrustedContact
    {
        $this->actingAs($owner)->postJson('/api/v1/passenger/trusted-contacts', ['phone' => $contact->phone])->assertStatus(202);
        $row = TrustedContact::where('user_id', $owner->id)->where('contact_id', $contact->id)->firstOrFail();
        if ($accept) $this->actingAs($contact)->postJson("/api/v1/passenger/trusted-contacts/{$row->id}/respond", ['accept' => true])->assertOk();
        return $row->fresh();
    }

    private function trip(User $p): array
    {
        $d = $this->driver();
        $id = $this->book($p)->assertCreated()->json('booking.id');
        $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/accept")->assertOk();
        return [$id, $d];
    }

    public function test_unknown_and_known_numbers_look_the_same_and_a_later_signup_is_linked(): void
    {
        $p = $this->passenger();
        $known = $this->passenger();
        $a = $this->actingAs($p)->postJson('/api/v1/passenger/trusted-contacts', ['phone' => '09170000001'])->assertStatus(202)->json('contacts.0');
        $b = $this->actingAs($p)->postJson('/api/v1/passenger/trusted-contacts', ['phone' => $known->phone])->assertStatus(202)->json('contacts.1');
        // Same shape for both: no name, no user id, masked number, pending. Typing numbers reveals nobody.
        $this->assertSame(array_keys($a), array_keys($b));
        $this->assertSame([null, null, 'pending'], [$a['name'], $a['user_id'], $a['status']]);
        $this->assertSame([null, null, 'pending'], [$b['name'], $b['user_id'], $b['status']]);
        $this->assertSame('0917***0001', $a['phone']);

        // The unknown number joins later: the invite reaches them.
        $later = $this->passenger();
        $later->update(['phone' => '09170000001']);
        $this->actingAs($later->fresh())->getJson('/api/v1/passenger/trusted-contacts')->assertJsonCount(1, 'requests');
    }

    public function test_a_shared_trip_closes_to_contacts_after_it_ends(): void
    {
        $p = $this->passenger();
        $mom = $this->passenger();
        $this->link($p, $mom, true);
        [$id] = $this->trip($p);
        $this->actingAs($p)->postJson("/api/v1/passenger/bookings/{$id}/share", ['contact_ids' => [$mom->id]])->assertOk();
        $this->actingAs($mom)->getJson("/api/v1/passenger/shared-trips/{$id}")->assertOk();
        \App\Models\Booking::whereKey($id)->update(['status' => 'cancelled', 'cancelled_at' => now(), 'active_passenger_id' => null]);
        $this->actingAs($mom)->getJson("/api/v1/passenger/shared-trips/{$id}")->assertOk(); // just ended: still visible
        $this->travel(16)->minutes();
        $this->actingAs($mom)->getJson("/api/v1/passenger/shared-trips/{$id}")->assertNotFound();
    }

    public function test_an_invited_contact_stays_anonymous_until_they_accept(): void
    {
        $p = $this->passenger();
        $mom = $this->passenger();
        $this->link($p, $mom, false);
        $this->actingAs($p)->getJson('/api/v1/passenger/trusted-contacts')
            ->assertJsonPath('contacts.0.name', null)->assertJsonPath('contacts.0.user_id', null)->assertJsonPath('contacts.0.status', 'pending');
    }

    public function test_contact_must_accept_before_a_trip_can_be_shared(): void
    {
        $p = $this->passenger();
        $mom = $this->passenger();
        $row = $this->link($p, $mom, false);
        $this->actingAs($mom)->getJson('/api/v1/passenger/trusted-contacts')->assertJsonPath('requests.0.id', $row->id);
        [$id] = $this->trip($p);
        $this->actingAs($p)->postJson("/api/v1/passenger/bookings/{$id}/share", ['contact_ids' => [$mom->id]])
            ->assertStatus(422)->assertJsonPath('code', 'not_a_trusted_contact');
    }

    public function test_only_the_chosen_contacts_can_follow_and_only_while_the_trip_is_active(): void
    {
        $p = $this->passenger();
        $mom = $this->passenger();
        $friend = $this->passenger();
        $this->link($p, $mom);
        $this->link($p, $friend);
        [$id, $d] = $this->trip($p);

        $this->actingAs($p)->postJson("/api/v1/passenger/bookings/{$id}/share", ['contact_ids' => [$mom->id]])->assertOk();
        $this->actingAs($p)->getJson("/api/v1/passenger/bookings/{$id}")->assertJsonPath('booking.shared_with', [$mom->id]);

        $this->actingAs($mom)->getJson('/api/v1/passenger/shared-trips')->assertJsonPath('trips.0.booking_id', $id);
        $this->actingAs($mom)->getJson("/api/v1/passenger/shared-trips/{$id}")->assertOk()
            ->assertJsonPath('trip.live', true)->assertJsonPath('trip.driver.driver_code', $d->driver_code);
        $this->actingAs($friend)->getJson("/api/v1/passenger/shared-trips/{$id}")->assertNotFound();
        $this->actingAs($this->passenger())->getJson("/api/v1/passenger/shared-trips/{$id}")->assertNotFound();

        foreach (['arriving', 'arrived', 'start', 'complete'] as $a) $this->actingAs($d->user)->postJson("/api/v1/driver/bookings/{$id}/{$a}")->assertOk();
        $this->actingAs($mom)->getJson("/api/v1/passenger/shared-trips/{$id}")->assertOk()
            ->assertJsonPath('trip.live', false)->assertJsonPath('trip.driver.location', null);
        $this->actingAs($mom)->getJson('/api/v1/passenger/shared-trips')->assertJsonCount(0, 'trips');
        $this->assertDatabaseHas('app_notifications', ['user_id' => $mom->id, 'type' => 'trip.share_ended']);
    }

    public function test_removing_a_contact_ends_their_access(): void
    {
        $p = $this->passenger();
        $mom = $this->passenger();
        $row = $this->link($p, $mom);
        [$id] = $this->trip($p);
        $this->actingAs($p)->postJson("/api/v1/passenger/bookings/{$id}/share", ['contact_ids' => [$mom->id]])->assertOk();
        $this->actingAs($p)->deleteJson("/api/v1/passenger/trusted-contacts/{$row->id}")->assertOk();
        $this->actingAs($mom)->getJson("/api/v1/passenger/shared-trips/{$id}")->assertNotFound();
    }

    public function test_cannot_share_someone_elses_booking(): void
    {
        $p = $this->passenger();
        [$id] = $this->trip($p);
        $this->actingAs($this->passenger())->postJson("/api/v1/passenger/bookings/{$id}/share", ['contact_ids' => []])->assertNotFound();
    }

    public function test_sos_shares_the_trip_with_every_accepted_contact(): void
    {
        $p = $this->passenger();
        $mom = $this->passenger();
        $this->link($p, $mom);
        [$id] = $this->trip($p);
        $this->actingAs($p)->postJson('/api/v1/passenger/sos', ['booking_id' => $id, 'client_ref' => (string) Str::uuid(), 'lat' => 9.99, 'lng' => 122.81])->assertSuccessful();
        $this->assertTrue(TripShare::where('booking_id', $id)->where('contact_id', $mom->id)->exists());
        $this->actingAs($mom)->getJson("/api/v1/passenger/shared-trips/{$id}")->assertJsonPath('trip.sos_open', true);
    }

    public function test_night_rides_are_shared_automatically_when_turned_on(): void
    {
        $this->travelTo(now()->setTime(21, 0));
        $p = $this->passenger();
        $mom = $this->passenger();
        $this->link($p, $mom);
        $this->actingAs($p)->patchJson('/api/v1/passenger/trusted-contacts/settings', ['auto_share_night' => true])->assertOk();
        [$id] = $this->trip($p->fresh());
        $this->assertTrue(TripShare::where('booking_id', $id)->where('contact_id', $mom->id)->exists());
    }

    public function test_at_most_five_contacts(): void
    {
        $p = $this->passenger();
        for ($i = 0; $i < 5; $i++) TrustedContact::create(['user_id' => $p->id, 'contact_id' => $this->passenger()->id]);
        $this->actingAs($p)->postJson('/api/v1/passenger/trusted-contacts', ['phone' => $this->passenger()->phone])
            ->assertStatus(409)->assertJsonPath('code', 'too_many_contacts');
    }
}
