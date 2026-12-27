<?php

/*
| LazeePH platform configuration.
| City-specific settings (branding, office, barangays, timeouts) live in the `cities` table,
| not here. This file holds platform-wide defaults and swappable provider settings.
*/

return [

    'platform_name' => env('APP_NAME', 'LazeePH'),
    'default_city' => env('TRIKE_DEFAULT_CITY', 'kabankalan'),

    // Proxies we run in front of PHP (load balancer private IPs), comma list. Empty = trust none.
    'trusted_proxies' => array_values(array_filter(array_map('trim', explode(',', (string) env('TRUSTED_PROXIES', ''))))),

    // Defaults merged under each city's `settings` JSON (city values win).
    'city_defaults' => [
        'accept_timeout_seconds' => 45,      // driver must accept/reject within this window
        'location_stale_seconds' => 60,      // driver hidden from map after no heartbeat for this long
        'location_interval_seconds' => 8,    // how often driver app sends location
        'location_min_interval_seconds' => 2, // server-side throttle
        'service_radius_km' => 25,           // location updates outside this radius of map center are rejected
        'nearby_radius_km' => 5,
        'sos_cancel_window_seconds' => 30,
        'operating_hours' => null,           // e.g. ['05:00', '22:00']; null = 24h
        // Fare is per passenger. discount_pct applies to students, senior citizens and PWDs.
        'fare' => ['display' => true, 'base' => 15, 'base_km' => 1, 'per_km' => 5, 'currency' => 'PHP',
            'discount_pct' => 20, 'max_passengers' => 4,
            'stop_fee' => 10,                 // each extra stop on the way
            'pool_discount_pct' => 20,        // Sabay: both passengers save this much when the driver shares the trip
            'note' => 'Estimate only. Pay the driver directly per the city fare matrix. Show a valid ID for the discount.'],
        // Kaon (food delivery). Fee = base for the first base_km, then per_km, by road distance merchant → customer.
        'food' => ['enabled' => true,
            // Store kinds customers can browse. Grocery and pharmacy are built but paused: add 'grocery' / 'pharmacy' to turn them on.
            'store_types' => ['food'],
            'delivery_base' => 30, 'base_km' => 1, 'per_km' => 8, 'max_km' => 25, // whole service area: far barangays pay more by distance
            'accept_minutes' => 10,          // a placed order the merchant ignores this long is expired
            'job_radius_km' => 5,            // riders see delivery jobs from merchants within this distance
            'max_qty' => 20, 'max_lines' => 30,
            'max_releases_per_day' => 3,     // jobs a courier may hand back per day (taking a job shows the customer's details)
            'rider_job_radius_km' => 25,     // delivery riders see jobs whose pickup point is within this distance
            // Pabakal: "buy it for me" from any stall. The rider pays with their own cash, so the budget is capped.
            'pabakal' => ['enabled' => true, 'max_budget' => 3000, 'buy_fee' => 20, 'claim_minutes' => 20, 'max_open' => 2,
                // The customer may cancel for this long after a rider takes it; a receipt photo is required above the budget
                // (or above receipt_required_over when no budget was set).
                'free_cancel_seconds' => 120, 'receipt_required_over' => 500,
                // Buying at more than one store: each store after the first adds this fee. Up to max_stores in all.
                'extra_store_fee' => 20, 'max_stores' => 4],
            // Padala: send a parcel across town with a rider group. Declared value is capped because riders are not insured couriers.
            'padala' => ['enabled' => true, 'size_fee' => ['small' => 0, 'medium' => 20, 'large' => 50], 'max_value' => 5000,
                'claim_minutes' => 20, 'max_open' => 3]],
        // Rides booked ahead and Sabay (the driver picks up a second booking that is on the way).
        'rides' => ['schedule' => ['enabled' => true, 'min_lead_minutes' => 20, 'max_days' => 7, 'dispatch_lead_minutes' => 10,
                'give_up_minutes' => 15, 'max_upcoming' => 3],
            'max_stops' => 2,
            'pool' => ['enabled' => true, 'max_detour_m' => 1500],
            // Fake bookings (PassengerReliability). A strike is a cancel after the driver accepted (unless within
            // free_cancel_seconds of booking or the driver is late) or a no-show the driver proves by GPS.
            // Strikes in window_days pause booking; flag_at strikes in flag_window_days red-flag the account for staff
            // review (booking stays blocked until staff clear it). New accounts reach each step one strike sooner.
            'reliability' => ['enabled' => true, 'free_cancel_seconds' => 120, 'driver_late_minutes' => 15,
                'no_show_wait_minutes' => 5, 'no_show_radius_m' => 150, 'window_days' => 7,
                'pause_at' => 3, 'pause_minutes' => 30, 'long_pause_at' => 5, 'long_pause_hours' => 24,
                'flag_at' => 8, 'flag_window_days' => 30, 'new_account_days' => 7,
                // Fake GPS on the passenger's phone: booking refused every time; this many tries in a day puts the account on hold.
                'arrive_radius_m' => 300, 'fake_gps_flag_at' => 3]],
        // Promos run by stores and rider groups (they fund them). Caps keep the lists readable and abuse small.
        'promos' => ['enabled' => true, 'max_active_per_owner' => 10, 'max_percent' => 50, 'max_fixed' => 500],
        // What LazeePH earns (tricycle rides are never charged). Stores pay a % of their food sales; the rider's group pays a
        // flat fee per delivery job (Kaon, Pabakal, Padala), never more than the job's delivery fee. Billed weekly;
        // an unpaid bill pauses the account due_days after the week ends, if pause_when_overdue.
        'earnings' => ['enabled' => true, 'store_commission_pct' => 10, 'job_fee' => 5, 'job_fee_pabakal' => 5, 'job_fee_padala' => 5, 'due_days' => 7, 'pause_when_overdue' => true,
            'pay_note' => 'Pay at the LazeePH office or by bank deposit to LazeePH\'s business account. Give your statement number.'],
        'ads_enabled' => true,               // sponsored cards on the passenger home and food screens
        'location_retention_days' => 90,
        // Fake GPS (LocationGuard). A strike is the phone reporting a mock location, or a teleport (a jump of more than
        // teleport_m at more than teleport_kmh). Smaller impossible jumps are only dropped (GPS glitches happen).
        // strikes within strike_window_minutes keep the driver or rider offline for block_minutes and alert staff.
        'anti_spoof' => ['enabled' => true, 'max_kmh' => ['driver' => 120, 'rider' => 150], 'teleport_m' => 2000, 'teleport_kmh' => 300,
            'max_fix_age_seconds' => 120, 'strikes' => 3, 'strike_window_minutes' => 60, 'block_minutes' => 60,
            // Like banking apps: a rooted phone (which can hide fake GPS from Android) cannot book, order or go online.
            'block_rooted' => true],
        'share_phone_during_trip' => true, // passenger and driver see each other's number only while the trip is active
    ],

    // How long rows that only ever grow are kept (applied nightly by trike:prune). SOS logs are kept.
    'retention' => [
        'notifications_read_days' => (int) env('RETAIN_NOTIFICATIONS_READ_DAYS', 60),
        'notifications_days' => (int) env('RETAIN_NOTIFICATIONS_DAYS', 180),
        'audit_days' => (int) env('RETAIN_AUDIT_DAYS', 365),
    ],

    // Public photos (menus, stalls, covers, ads). local now; set MEDIA_DISK=google once a Google Drive disk is configured.
    'media' => ['disk' => env('MEDIA_DISK', 'local')],

    // Request-size caps and the per-IP API ceiling. See app/Http/Middleware and AppServiceProvider.
    // Live face check at rider sign-up: a local service (face-service/), never an outside company.
    // Live updates relay (realtime/server.mjs). No key = off; the apps then rely on their timed checks only.
    'realtime' => [
        'key' => env('REALTIME_KEY'),
        'url' => env('REALTIME_URL', 'http://127.0.0.1:6001'),       // where Laravel sends nudges (same machine)
        'public_url' => env('REALTIME_PUBLIC_URL'),                    // where apps connect; empty = the API's host + /ws
    ],

    'face' => [
        'enabled' => env('FACE_CHECK', true),
        'url' => env('FACE_SERVICE_URL', 'http://127.0.0.1:8765'),
        'key' => env('FACE_SERVICE_KEY'),
        // 0 = no limit: the default on a developer's laptop, for testing. Live servers allow 5 tries a day.
        'tries_per_day' => (int) env('FACE_TRIES_PER_DAY', env('APP_ENV') === 'local' ? 0 : 5),
        'seconds' => 120,            // time to finish the moves after starting
        // Emulators can fake the camera, so they are refused, except on a developer's laptop for testing.
        'allow_emulator' => env('FACE_ALLOW_EMULATOR', env('APP_ENV') === 'local'),
        // The same service reads the licence and OR/CR photos (is it an LTO document, not expired). Off: riders type the dates.
        'documents' => env('FACE_DOCUMENTS', true),
        // Version of the privacy notices the rider agrees to (web/src/components/PrivacyNotice.tsx). Change it with the text.
        'consent_version' => '2026-12-28',
        // A rider who passes every automatic check waits this long (seconds) before approval: a short final step, so
        // approval doesn't feel instant. The real checks are already done by then (0 = at once).
        'approve_after_seconds' => (int) env('FACE_APPROVE_AFTER_SECONDS', 45),
        // Until staff spot-check an automatically approved rider: the most a Padala parcel may be declared worth,
        // and the biggest Pabakal budget, they may take.
        'probation_max_value' => (int) env('RIDER_PROBATION_MAX_VALUE', 1000),
        // Face data of a rider who was suspended and then deleted their account is kept this long (encrypted, no photos),
        // only to stop them signing up again under another number. Everyone else's is deleted with the account.
        'keep_suspended_days' => 365,
    ],

    'security' => [
        'max_json_body_kb' => (int) env('TRIKE_MAX_JSON_KB', 256),
        'max_upload_body_kb' => (int) env('TRIKE_MAX_UPLOAD_KB', 12288),
        'api_per_ip_per_minute' => (int) env('TRIKE_API_PER_IP_PER_MINUTE', 1200),
        // Bookings, orders and jobs only from the LazeePH apps (RequireApp); the website is for managing.
        'app_only' => (bool) env('APP_ONLY', true),
        // /api/v1/health shows details (databases, failing services) only with ?key=HEALTH_KEY (for your monitoring).
        'health_key' => env('HEALTH_KEY', ''),
        // Staff who must sign in with a password AND a code from an authenticator app. On by default on a server;
        // on your own computer (APP_ENV=local) it is optional unless STAFF_2FA=true. Anyone can turn it on in their profile.
        'staff_2fa_roles' => env('STAFF_2FA', ! in_array(env('APP_ENV', 'production'), ['local', 'testing'], true))
            ? ['super_admin', 'city_admin', 'commerce_admin', 'ctramo_admin', 'responder', 'group_admin'] : [], // everyone who sees SOS details, documents or manages accounts
    ],

    'otp' => [
        'driver' => env('TRIKE_OTP_DRIVER', 'log'),
        'ttl_seconds' => 300,
        'max_attempts' => 5,
        'length' => 6,
        // TRIKE_OTP_DRIVER=semaphore: codes by SMS through Semaphore (semaphore.co). Sender name must be approved by Semaphore first.
        'semaphore' => ['api_key' => env('SEMAPHORE_API_KEY'), 'sender' => env('SEMAPHORE_SENDER_NAME')],
        // App Store / Play Store review: ONE demo passenger number that accepts a fixed code (no SMS is sent to it).
        // Apple and Google reviewers cannot receive our texts. Leave empty except while an app is in review.
        'review' => ['phone' => env('TRIKE_REVIEW_PHONE'), 'code' => env('TRIKE_REVIEW_CODE')],
    ],

    'push' => [
        // "webpush" sends real notifications (needs the VAPID keys below: php artisan trike:vapid); "log" only logs.
        'driver' => env('TRIKE_PUSH_DRIVER', 'log'),
        'vapid' => [
            'public' => env('VAPID_PUBLIC_KEY'),
            'private' => env('VAPID_PRIVATE_KEY'),
            // Contact for push services if something goes wrong (mailto: or https: URL).
            'subject' => env('VAPID_SUBJECT', 'mailto:admin@example.com'),
        ],
    ],

    // Growth knobs (see SCALING.md). Short shared caches on the hottest reads; 0 switches a cache off.
    'scale' => [
        'nearby_cache_seconds' => (int) env('NEARBY_CACHE_SECONDS', 4),
    ],

    'maps' => [
        'style_url' => env('TRIKE_MAP_STYLE', 'https://tiles.openfreemap.org/styles/positron'),
        'dark_style_url' => env('TRIKE_MAP_STYLE_DARK', 'https://tiles.openfreemap.org/styles/dark'),
        'attribution' => '© OpenStreetMap contributors · OpenFreeMap',
        'routing_url' => env('TRIKE_ROUTING_URL', 'https://router.project-osrm.org'),
        'routing_profile' => 'driving',
        'geocoder_url' => env('TRIKE_GEOCODER_URL', 'https://nominatim.openstreetmap.org'),   // addresses for a dropped pin; search backup
        // Place search as you type: Photon (OpenStreetMap data) matches part of a word and small typos ("jollibe", "kabankalan pub").
        'search_url' => env('TRIKE_SEARCH_URL', 'https://photon.komoot.io'),
        'user_agent' => env('TRIKE_HTTP_USER_AGENT', 'LazeePH/0.1'),
        'cache_minutes' => 60 * 24,
        // Used when the routing provider is unreachable (straight line × factor, labelled "approximate").
        'fallback_speed_kmh' => 20,
        'fallback_road_factor' => 1.3,
    ],

    /*
    | Role → permission map. Staff roles are city-scoped except super_admin.
    | General CTRAMO admins see SOS summaries only; sensitive SOS details need sos.view_sensitive.
    */
    'roles' => [
        'passenger' => [],
        'driver' => [],
        'merchant' => [],                    // restaurant / store owner (Store app, OTP sign-in)
        'rider' => [],                       // delivery rider (Rider app, OTP sign-in, approved by their group's owner)
        // staff.view: the team roster, deployment map and SOS action log. staff.deploy: set posts / duty.
        // users.manage: create and suspend accounts (a CTRAMO admin can only manage CTRAMO admins and responders).
        'ctramo_admin' => [
            'dashboard.view', 'live.view', 'drivers.view', 'drivers.manage', 'applications.review',
            'bookings.view', 'reports.view', 'sos.view', 'sos.manage', 'ratings.moderate',
            'staff.view', 'staff.deploy', 'users.manage',
        ],
        'responder' => [
            'dashboard.view', 'live.view', 'drivers.view', 'bookings.view',
            'sos.view', 'sos.view_sensitive', 'sos.manage', 'staff.view',
        ],
        'city_admin' => [
            'dashboard.view', 'live.view', 'drivers.view', 'drivers.manage',
            'bookings.view', 'bookings.manage', 'reports.view', 'sos.view', 'sos.view_sensitive', 'sos.manage',
            'ratings.moderate', 'users.manage', 'staff.view', 'staff.deploy', 'city.settings', 'audit.view',
            'announcements.manage',
        ],
        // Business admin: runs Kaon (merchants, food orders) and the ad inventory. Kept apart from the
        // tricycle regulators: CTRAMO and the City Administrator do not see commerce, and this role sees no SOS or drivers.
        'commerce_admin' => ['commerce.manage', 'ads.manage', 'riders.manage', 'delivery.analytics', 'announcements.manage', 'billing.manage'],
        // In-charge / owner of one rider group (Pasugo, KFD, ...).
        // Group owner: registers and approves riders for their own group, and sees that group's jobs and income.
        'group_admin' => ['group.dashboard', 'riders.approve'],
        // Super admin only: universal dashboard, approving ad content, setting the ad rate card.
        'super_admin' => ['*', 'platform.view', 'ads.approve', 'ads.rates', 'billing.rates'],
    ],

    // Kept with the office that owns them, even for the super admin ('*'): only CTRAMO registers tricycle drivers,
    // and only a rider group's owner registers riders into that group.
    'owner_only' => ['applications.review', 'riders.approve', 'group.dashboard'],

    'staff_roles' => ['ctramo_admin', 'responder', 'city_admin', 'commerce_admin', 'group_admin', 'super_admin'],
];
