<?php

namespace Tests\Feature;

use App\Models\Announcement;
use App\Models\AppNotification;
use App\Models\Merchant;
use App\Models\Promo;
use App\Models\User;
use Illuminate\Support\Str;
use Tests\TestCase;

/** First-time passenger registration, the Inbox (updates, deals, news) and admin announcements. */
class InboxTest extends TestCase
{
    private function newcomer(): User
    {
        return User::create(['phone' => '0917'.random_int(1000000, 9999999), 'role' => 'passenger', 'is_guest' => true, 'city_id' => $this->city()->id]);
    }

    private function registration(array $over = []): array
    {
        return array_merge(['first_name' => 'Maria Clara', 'last_name' => 'Lim', 'email' => 'maria@example.com', 'birthdate' => '1999-05-01',
            'emergency_contact' => ['name' => 'Jose Lim', 'phone' => '09171234567'], 'terms' => true, 'marketing_opt_in' => true], $over);
    }

    public function test_a_new_passenger_must_complete_registration_and_gets_a_welcome_message()
    {
        $u = $this->newcomer();
        $this->actingAs($u)->getJson('/api/v1/me')->assertOk()->assertJsonPath('profile_complete', false);

        $this->actingAs($u)->postJson('/api/v1/me/register', $this->registration(['terms' => false]))->assertStatus(422)->assertJsonValidationErrors('terms');
        $this->actingAs($u)->postJson('/api/v1/me/register', $this->registration(['birthdate' => now()->subYears(10)->toDateString()]))->assertStatus(422)->assertJsonValidationErrors('birthdate');
        $this->actingAs($u)->postJson('/api/v1/me/register', $this->registration(['first_name' => '<script>']))->assertStatus(422)->assertJsonValidationErrors('first_name');

        $this->actingAs($u)->postJson('/api/v1/me/register', $this->registration())->assertOk()
            ->assertJsonPath('profile_complete', true)->assertJsonPath('name', 'Maria Clara Lim')
            ->assertJsonPath('birthdate', '1999-05-01')->assertJsonPath('marketing_opt_in', true);
        $u->refresh();
        $this->assertFalse($u->is_guest);
        $this->assertNotNull($u->terms_accepted_at);
        $this->assertSame(1, AppNotification::where('user_id', $u->id)->where('type', 'account.welcome')->count());

        // Saving again does not send a second welcome.
        $this->actingAs($u)->postJson('/api/v1/me/register', $this->registration())->assertOk();
        $this->assertSame(1, AppNotification::where('user_id', $u->id)->where('type', 'account.welcome')->count());

        // Only passengers register this way.
        $this->actingAs($this->staff('city_admin'))->postJson('/api/v1/me/register', $this->registration())->assertForbidden();
    }

    public function test_the_inbox_shows_updates_deals_and_news_and_opening_it_clears_the_badge()
    {
        $p = $this->passenger();
        $c = $this->city();
        $owner = User::create(['phone' => '0920'.random_int(1000000, 9999999), 'name' => 'Owner', 'role' => 'merchant', 'city_id' => $c->id]);
        $m = Merchant::create(['city_id' => $c->id, 'owner_id' => $owner->id, 'name' => 'Halo Place', 'slug' => 'halo-'.Str::random(5), 'category' => 'Desserts',
            'address' => 'Plaza', 'lat' => $c->map_center_lat, 'lng' => $c->map_center_lng, 'prep_minutes' => 10]);
        Promo::create(['city_id' => $c->id, 'kind' => 'code', 'merchant_id' => $m->id, 'code' => 'NOW10', 'title' => 'Now', 'discount_type' => 'percent', 'value' => 10, 'active' => true]);
        Promo::create(['city_id' => $c->id, 'kind' => 'code', 'merchant_id' => $m->id, 'code' => 'SOON20', 'title' => 'Soon', 'discount_type' => 'percent', 'value' => 20, 'active' => true, 'starts_at' => now()->addDays(2)]);
        Promo::create(['city_id' => $c->id, 'kind' => 'code', 'merchant_id' => $m->id, 'code' => 'OFF5', 'title' => 'Off', 'discount_type' => 'percent', 'value' => 5, 'active' => false]);
        Announcement::create(['city_id' => $c->id, 'kind' => 'safety', 'title' => 'Flood on the highway', 'body' => 'Take the bypass.']);
        Announcement::create(['city_id' => $c->id, 'kind' => 'news', 'title' => 'Old news', 'body' => 'Over.', 'ends_at' => now()->subDay()]);
        Announcement::create(['city_id' => $this->city('othercity')->id, 'kind' => 'news', 'title' => 'Elsewhere', 'body' => 'Not here.']);
        AppNotification::create(['user_id' => $p->id, 'type' => 'food.delivered', 'title' => 'Delivered', 'data' => ['food_order_id' => 7]]);
        AppNotification::create(['user_id' => $p->id, 'type' => 'message.new', 'title' => 'Chat', 'data' => ['booking_id' => 1]]);

        $r = $this->actingAs($p)->getJson('/api/v1/passenger/inbox')->assertOk();
        $this->assertSame(['Delivered'], collect($r->json('updates'))->pluck('title')->all()); // chat is not repeated here
        $this->assertSame('/ride/food/orders/7', $r->json('updates.0.link'));
        $this->assertSame(['Flood on the highway'], collect($r->json('news'))->pluck('title')->all());
        $this->assertSame(['NOW10'], collect($r->json('deals.live'))->pluck('code')->all());
        $this->assertSame(['SOON20'], collect($r->json('deals.upcoming'))->pluck('code')->all());
        $this->assertSame(4, $r->json('unread'));
        $this->actingAs($p)->getJson('/api/v1/passenger/inbox/unread')->assertJsonPath('unread', 4);

        $this->actingAs($p)->postJson('/api/v1/passenger/inbox/read')->assertOk();
        $this->actingAs($p)->getJson('/api/v1/passenger/inbox/unread')->assertJsonPath('unread', 0);
    }

    public function test_admins_post_inbox_news_with_in_app_links_only()
    {
        $admin = $this->staff('city_admin');
        $p = $this->passenger();
        $ok = ['kind' => 'news', 'title' => 'Fiesta traffic', 'body' => 'Expect slow rides near the plaza.', 'link_url' => '/ride/book'];

        $this->actingAs($admin)->postJson('/api/v1/admin/announcements', ['link_url' => 'https://evil.example'] + $ok)->assertStatus(422)->assertJsonValidationErrors('link_url');
        $this->actingAs($admin)->postJson('/api/v1/admin/announcements', ['link_url' => 'javascript:alert(1)'] + $ok)->assertStatus(422);
        $id = $this->actingAs($admin)->postJson('/api/v1/admin/announcements', $ok)->assertCreated()->json('announcement.id');
        $this->assertSame($admin->city_id, Announcement::find($id)->city_id);

        $this->actingAs($p)->getJson('/api/v1/passenger/inbox')->assertJsonPath('news.0.title', 'Fiesta traffic');
        $this->actingAs($admin)->postJson("/api/v1/admin/announcements/{$id}/end")->assertOk();
        $this->actingAs($p)->getJson('/api/v1/passenger/inbox')->assertJsonCount(0, 'news');

        // Roles without the permission cannot post.
        $this->actingAs($this->staff('responder'))->postJson('/api/v1/admin/announcements', $ok)->assertForbidden();
        $this->actingAs($p)->postJson('/api/v1/admin/announcements', $ok)->assertForbidden();
    }
}
