<?php

namespace Tests\Feature;

use Tests\TestCase;

/** Bookings, orders and jobs work only from the LazeePH apps; the website keeps the management dashboards. */
class AppOnlyTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        config(['trike.security.app_only' => true]);
    }

    public function test_a_browser_cannot_book_or_order(): void
    {
        $this->driver();
        $p = $this->passenger();
        $this->book($p)->assertStatus(403)->assertJsonPath('code', 'app_required');
        $this->actingAs($p)->getJson('/api/v1/passenger/food/orders')->assertStatus(403)->assertJsonPath('code', 'app_required');
    }

    public function test_the_passenger_app_can_book(): void
    {
        $this->driver();
        $this->withHeader('X-Klik-App', 'passenger');
        $this->book($this->passenger())->assertCreated();
    }

    public function test_drivers_need_the_partner_app_not_the_passenger_app(): void
    {
        $d = $this->driver();
        $this->actingAs($d->user)->withHeader('X-Klik-App', 'passenger')->getJson('/api/v1/driver/current')->assertStatus(403);
        $this->actingAs($d->user)->withHeader('X-Klik-App', 'partner')->getJson('/api/v1/driver/current')->assertOk();
    }

    public function test_the_admin_console_still_works_on_the_website(): void
    {
        $this->actingAs($this->staff('city_admin'))->getJson('/api/v1/admin/bookings')->assertOk();
    }
}
