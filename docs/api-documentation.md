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
| GET | `/health` | status of every database connection (details only with the health key) |
| GET | `/cities` | active cities |
| GET | `/config?city=kabankalan` | public city config: brand, center, service area, fare display, emergency contact, map styles. `platform.support` lists the Support LazeePH donation accounts (empty: "Coming soon") |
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

## Added 2027-01-02

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/me/avatar` | signed in (own picture only) | the profile picture, decrypted; `?v=` is the `avatar` value from the user payload |
| POST | `/me/avatar` | signed in | multipart `photo` (jpeg/png/webp, at most 8 MB, 64 to 6000 px). Re-encoded to a 512 px JPEG without EXIF/GPS, stored encrypted |
| DELETE | `/me/avatar` | signed in | removes the picture |
| POST | `/passenger/food/padala/quote` | passenger | returns `delivery_fee`, `size_fee`, `sizes`, `max_kg` per size, `max_value`, `distance_m` |
| POST | `/passenger/food/padala` | passenger | now requires `weight_kg` (above 0, at most the size's `max_kg`, never over 10). Gas tanks and fuel are refused (`parcel_not_allowed`), too heavy is `parcel_too_heavy` |
| POST | `/passenger/food/pabakal/quote` | passenger | the fare (base for the first km, then per km) plus each extra store's fee. No separate buying fee any more |
| GET | `/admin/delivery-pricing` | dashboard.view | Pabakal and Padala prices, LazeePH's cut, and worked examples (town, nearby barangay, CPSU Main) |
| PUT | `/admin/delivery-pricing` | billing.rates (super admin) | `{ city_id, pabakal: { base, base_km, per_km, extra_store_fee, cut_pct, cut_multi_pct, cut_min, cut_cap, cut_multi_cap }, padala: { base, base_km, per_km, cut_pct, size_fee{}, max_kg{} (at most 10), cut_cap{} } }`. New orders use it at once; a job keeps the cut it was taken with |
| GET | `/admin/donations` | donations.view (super admin, LazeePH staff, partner) | `?from&to&by=auto|day|week|month&channel&status=counted|voided` plus table `sort/dir/q/per_page`. Returns `totals` (today, week from Monday, month, year, all time), `range` (total, count, average, previous period), `series`, and the paged `donations`. Partners get no name, reference or note |
| POST | `/admin/donations` | donations.record (super admin) | `{ received_on (not in the future), amount, channel: gcash|bank|cash|other, reference?, donor_name?, note? }`; a channel + reference is recorded once (`duplicate_reference`) |
| POST | `/admin/donations/{id}/void` | donations.record | `{ reason }`; the entry stays listed but no longer counts (`already_voided` the second time) |

Rider job cards and rider order views carry `lazeeph_fee` (what LazeePH will bill the rider for that job) and, for Padala, `parcel.kg`.

Times: send date-times as ISO-8601. A time with a zone (for example `toISOString()`'s `...Z`) is converted to Manila time before it is used.

