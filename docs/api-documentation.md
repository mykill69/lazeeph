# API documentation

- **Base URL:** `{APP_URL}/api/v1` (local: `http://localhost/klik/api/v1`).
- **Format:** every response is JSON.
- **Authentication:** `Authorization: Bearer <token>`, using a Sanctum token from the login endpoints.

**Errors** use the shape `{ "message": "...", "code": "machine_code" }` with a suitable HTTP status:

| Status | Meaning |
|---|---|
| 401 | unauthenticated |
| 403 | wrong role or permission |
| 404 | not found, or another city's record |
| 409 | conflict (for example, an active booking already exists) |
| 422 | validation error |
| 429 | rate limited |

Common codes: `active_booking`, `passenger_has_active_booking`, `driver_taken`, `no_driver_available`, `outside_service_area`,
`outside_operating_hours`, `trip_too_short`, `invalid_transition`, `booking_expired`, `driver_ineligible`, `idempotency_key_required` (400),
`chat_closed`, `not_ratable`, `already_rated`, `sos_cancel_window_passed`, `notes_required`.

## Public

| Method | Path | Notes |
|---|---|---|
| GET | `/health` | status of all three DB connections |
| GET | `/cities` | active cities |
| GET | `/config?city=kabankalan` | public city config: brand, center, service area, fare display, emergency contact, map styles |
| GET | `/verify/{token}` | live driver verification (status, photo path, plate, expiry flags). Suspended or expired drivers show as **not valid** |
| GET | `/media/driver/{code}` | driver photo, shown only while accredited |
| GET | `/geo/search?q=` · `/geo/reverse?lat=&lng=` · `/geo/route?from=lat,lng&to=lat,lng` | cached proxies to Nominatim and OSRM. The route falls back to a straight-line estimate flagged `approximate: true` |
| POST | `/driver-applications` | multipart: applicant, vehicle and document files |
| POST | `/driver-applications/status` | `{ reference, phone }` returns the status |

## Auth

| Method | Path | Body |
|---|---|---|
| POST | `/auth/otp/request` | `{ phone, role: passenger\|driver }`. Returns `dev_code` **only when APP_ENV=local** |
| POST | `/auth/otp/verify` | `{ phone, code, role, city, name? , device_name? }` returns `{ token, user }` |
| POST | `/auth/staff/login` | `{ email, password }` returns `{ token, user }` (staff roles only) |
| GET / PATCH | `/me` | profile |
| POST | `/auth/logout` | revokes the current token |
| POST | `/devices` | `{ token, platform }` push registration (stored; delivery is log-only) |

## Passenger (role: passenger)

| Method | Path | Notes |
|---|---|---|
| GET | `/passenger/drivers/nearby?lat=&lng=` | count and coarse (rounded) positions of available drivers |
| POST | `/passenger/estimate` | `{ pickup:{lat,lng}, destination:{lat,lng} }` returns distance, ETA and fare estimate |
| POST | `/passenger/bookings` | header `Idempotency-Key`; body: pickup, destination, labels, notes. Returns **409** `active_booking` if one is active |
| GET | `/passenger/bookings/active` | the active booking or `null`. A due pending booking is expired lazily |
| GET | `/passenger/bookings/{id}` | `BookingView::forPassenger`: driver profile, verify path, live location with a `stale` flag, phone only while active |
| POST | `/passenger/bookings/{id}/cancel` | `{ reason? }` |
| GET | `/passenger/bookings` | history (paginated) |
| POST | `/passenger/sos` | `{ client_ref, booking_id?, lat, lng, accuracy? }`. Idempotent on `client_ref` |
| GET | `/passenger/sos/{id}` | status |
| POST | `/passenger/sos/{id}/location` | location trail point |
| POST | `/passenger/sos/{id}/cancel` | only within `sos_cancel_window_seconds` |

## Driver (role: driver)

| Method | Path | Notes |
|---|---|---|
| GET | `/driver/me` | profile, vehicle, eligibility reasons, QR verify URL |
| POST | `/driver/availability` | `{ online: bool }`. Refused if not eligible |
| POST | `/driver/location` | `{ lat, lng, accuracy?, heading?, speed? }`. Throttled; jumps over 150 km/h and points outside the service area are rejected |
| GET | `/driver/current` | current offered or active booking (`BookingView::forDriver`) |
| POST | `/driver/bookings/{id}/{action}` | action ∈ `accept, reject, arriving, arrived, start, complete, cancel` (cancel requires `reason`) |
| GET | `/driver/bookings` | history |

## Trip interaction (participants only)

| Method | Path | Notes |
|---|---|---|
| GET / POST | `/bookings/{id}/messages` | only the booking's passenger and driver; sending allowed only while active |
| POST | `/bookings/{id}/rating` | `{ stars 1–5, comment? }`. Only for **completed** bookings, once per side |
| POST | `/safety-reports` | `{ booking_id?, category, details }` |
| GET | `/notifications` · POST `/notifications/read` | in-app notifications |

## Admin (staff roles; permission shown)

| Method | Path | Permission |
|---|---|---|
| GET | `/admin/overview` | dashboard.view (KPIs, 14-day series, scorecard, recent alerts) |
| GET | `/admin/live` | live.view (drivers, active trips, open SOS) |
| GET | `/admin/applications`, `/admin/applications/{id}`, `/admin/applications/{id}/files/{key}` | applications.review |
| POST | `/admin/applications/{id}/approve` · `/admin/applications/{id}/{reject\|request-documents}` | applications.review |
| GET | `/admin/drivers`, `/admin/drivers/{id}` | drivers.view |
| PATCH | `/admin/drivers/{id}` · POST `/admin/drivers/{id}/status` | drivers.manage |
| GET | `/admin/bookings`, `/admin/bookings/{id}` | bookings.view |
| POST | `/admin/bookings/{id}/cancel` | bookings.manage |
| GET | `/admin/sos`, `/admin/sos/{id}` | sos.view (precise coordinates need sos.view_sensitive; otherwise 3 dp) |
| POST | `/admin/sos/{id}/status` · `/assign` · `/notes` | sos.manage |
| GET | `/admin/reports/{bookings\|drivers\|sos\|complaints}?from=&to=&format=csv` | reports.view |
| GET / PATCH | `/admin/ratings`, `/admin/ratings/{id}` | ratings.moderate |
| GET / PATCH | `/admin/safety-reports`, `/admin/safety-reports/{id}` | drivers.manage |
| GET / POST / PATCH | `/admin/users`, `/admin/users/{id}` | users.manage |
| GET / PATCH | `/admin/cities`, `/admin/cities/{id}` | city.settings |
| POST | `/admin/cities` | cities.manage (super_admin) |
| GET | `/admin/audit` | audit.view |

Staff below `super_admin` only ever see their own city. A request for another city's record returns **404** and records a `security_events` row.
