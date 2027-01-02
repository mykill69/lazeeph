<?php

namespace Tests\Feature;

use App\Models\AppNotification;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Every console role against every console data page: allowed only when the role holds the page's permission.
 * The console hides and redirects pages too, but this is the check that protects the data.
 */
class AccessMatrixTest extends TestCase
{
    private const PAGES = [
        '/api/v1/admin/overview' => 'dashboard.view',
        '/api/v1/admin/bookings' => 'bookings.view',
        '/api/v1/admin/drivers' => 'drivers.view',
        '/api/v1/admin/sos' => 'sos.view',
        '/api/v1/admin/team' => 'staff.view',
        '/api/v1/admin/audit' => 'audit.view',
        '/api/v1/admin/merchants' => 'commerce.manage',
        '/api/v1/admin/food-orders' => 'commerce.manage',
        '/api/v1/admin/promos' => 'commerce.manage',
        '/api/v1/admin/ads' => 'ads.manage',
        '/api/v1/admin/announcements' => 'announcements.manage',
        '/api/v1/admin/platform' => 'platform.view',
    ];

    public function test_each_role_reaches_only_the_pages_its_permissions_allow()
    {
        foreach (['ctramo_admin', 'responder', 'city_admin', 'commerce_admin'] as $role) {
            $user = $this->staff($role);
            $perms = $user->fresh()->permissions();
            foreach (self::PAGES as $url => $perm) {
                $status = $this->actingAs($user)->getJson($url)->status();
                $allowed = in_array($perm, $perms, true);
                $this->assertSame($allowed, $status === 200, "{$role} on {$url}: got {$status}, expected ".($allowed ? '200' : '403'));
                if (! $allowed) $this->assertSame(403, $status, "{$role} on {$url}");
            }
        }
    }

    public function test_ctramo_cannot_open_food_orders_and_business_cannot_open_sos()
    {
        $this->actingAs($this->staff('ctramo_admin'))->getJson('/api/v1/admin/food-orders')->assertForbidden();
        $this->actingAs($this->staff('commerce_admin'))->getJson('/api/v1/admin/sos')->assertForbidden();
        $this->actingAs($this->staff('commerce_admin'))->getJson('/api/v1/admin/bookings')->assertForbidden();
    }

    public function test_nightly_prune_trims_growing_tables_but_keeps_sos_logs()
    {
        $p = $this->passenger();
        $old = AppNotification::create(['user_id' => $p->id, 'type' => 'food.delivered', 'title' => 'Old', 'read_at' => now()->subDays(90)]);
        $old->forceFill(['created_at' => now()->subDays(90)])->save();
        $fresh = AppNotification::create(['user_id' => $p->id, 'type' => 'food.delivered', 'title' => 'New', 'read_at' => now()]);
        $audit = DB::connection('audit');
        $audit->table('activity_logs')->insert(['action' => 'old.thing', 'created_at' => now()->subDays(400)]);
        $audit->table('sos_logs')->insert(['sos_incident_id' => 1, 'city_id' => 1, 'action' => 'note', 'created_at' => now()->subDays(400)]);

        $this->artisan('trike:prune')->assertSuccessful();

        $this->assertNull(AppNotification::find($old->id));
        $this->assertNotNull(AppNotification::find($fresh->id));
        $this->assertSame(0, $audit->table('activity_logs')->where('action', 'old.thing')->count());
        $this->assertSame(1, $audit->table('sos_logs')->where('action', 'note')->count());
    }

    public function test_audit_keeps_what_matters_and_stays_small()
    {
        $p = $this->passenger();
        $audit = DB::connection('audit');
        \App\Support\Audit::log('auth.logout', null, [], $p);   // noise: not written
        \App\Support\Audit::log('promo.platform_saved', null, ['title' => str_repeat('x', 500), 'blob' => str_repeat('y', 5000)], $p);
        $this->assertSame(0, $audit->table('activity_logs')->where('action', 'auth.logout')->count());
        $meta = $audit->table('activity_logs')->where('action', 'promo.platform_saved')->value('meta');
        $this->assertLessThanOrEqual(2048, strlen($meta));

        // Everyday events go after 90 days; important ones stay the year.
        $audit->table('activity_logs')->insert([['action' => 'food.delivered', 'created_at' => now()->subDays(120)],
            ['action' => 'rider.approved', 'created_at' => now()->subDays(120)]]);
        $this->artisan('trike:prune')->assertSuccessful();
        $this->assertSame(0, $audit->table('activity_logs')->where('action', 'food.delivered')->count());
        $this->assertSame(1, $audit->table('activity_logs')->where('action', 'rider.approved')->count());
    }

    public function test_audit_search_reads_like_the_screen()
    {
        $audit = DB::connection('audit');
        $audit->table('activity_logs')->insert([
            ['action' => 'rider.device_linked', 'subject_type' => 'Rider', 'subject_id' => 5, 'actor_id' => 44, 'actor_role' => 'rider', 'meta' => null, 'created_at' => now()],
            ['action' => 'account.email_changed', 'subject_type' => 'User', 'subject_id' => 49, 'actor_id' => 49, 'actor_role' => 'passenger', 'meta' => null, 'created_at' => now()],
            ['action' => 'promo.platform_saved', 'subject_type' => 'Promo', 'subject_id' => 4, 'actor_id' => 1, 'actor_role' => 'super_admin', 'meta' => '{"title":"Free delivery"}', 'created_at' => now()],
        ]);
        $admin = $this->staff('super_admin');
        $hit = fn ($q) => collect($this->actingAs($admin)->getJson('/api/v1/admin/audit?q='.urlencode($q))->assertOk()->json('data'))->pluck('action')->all();
        $this->assertSame(['rider.device_linked'], $hit('Rider #5'));
        $this->assertSame(['rider.device_linked'], $hit('rider 5'));
        $this->assertSame(['account.email_changed'], $hit('User #49'));
        $this->assertSame(['rider.device_linked'], $hit('#44'));
        $this->assertSame(['promo.platform_saved'], $hit('Free delivery'));
    }
}
