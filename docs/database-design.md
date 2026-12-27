# Database design

The data is split across six schemas on one MariaDB server.

Three of them are separate Laravel connections:

| Connection | Database | Purpose |
|---|---|---|
| `mysql` | `trike_main` | live operational data |
| `transactions` | `trike_transactions` | immutable trip ledger and reporting aggregates |
| `audit` | `trike_audit` | append-only logs |

Migrations are in `backend/database/migrations`. Files `0000x` are main, `00001x` are transactions, `00002x` are audit.

### One database per service

Each service keeps its tables in its own database, so it can be backed up, tuned or moved on its own:

| Database | Service | Tables |
|---|---|---|
| `trike_rides` | Tricycle (Sakay) | driver_applications, drivers, vehicles, bookings, messages, ratings, safety_reports, sos_incidents, sos_location_updates |
| `trike_pasugo` | Pasugo: Pabakal and Padala, riders | rider_groups, riders, **pasugo_orders**, order_messages |
| `trike_food` | Food (Kaon) and stores | merchants, merchant_photos, menu_categories, menu_items, **food_orders**, food_order_items, promos, promo_redemptions, prescriptions |
| `trike_main` | shared | users, cities, tokens, push, ledgers, settings |

How it works in code:
- These models still use the `mysql` connection. The `InDomain` trait points each one at `<database>.<table>`, so joins and transactions across services keep working on the same server.
- Pabakal and Padala orders are in `trike_pasugo.pasugo_orders` (ids start at 1,000,000,000). Kaon food orders are in `trike_food.food_orders`. Both tables have the same columns.
  - `FoodOrder::locate($id)` finds an order in either table.
  - `FoodOrder::both(fn)` lists from both tables.
  - `FoodOrder::anyKind()` gives one combined table for reports and sums.
- **A new order column must be added to both `food_orders` and `pasugo_orders`.**
- Foreign keys are kept inside each service and dropped between services. That is what allows a service to move to its own server later.
- `php artisan migrate:fresh` also wipes the service databases.

## trike_main

| Table | Key columns / constraints |
|---|---|
| `cities` | slug UNIQUE, code, center/bounds, `settings` JSON (timeouts, fare, service radius, hours, ads flag, brand), emergency contact, status |
| `barangays` | city_id, name |
| `users` | city_id, role, phone UNIQUE (nullable), email UNIQUE (nullable), password (staff only), status, is_guest |
| `otp_codes` | phone, purpose, **code_hash**, attempts, expires_at, consumed_at |
| `personal_access_tokens` | Sanctum (hashed tokens, expiry) |
| `device_tokens`, `app_notifications` | push registrations; in-app notifications |
| `driver_applications` | city_id, applicant details, vehicle details, private file paths JSON, status (pending/needs_documents/approved/rejected), reviewer |
| `drivers` | user_id UNIQUE, city_id, **driver_code UNIQUE**, accreditation status, licence/franchise numbers and expiries, **verify_token UNIQUE**, is_online, lat/lng/heading/location_at, rating_avg/count |
| `vehicles` | driver_id, **plate UNIQUE**, body number, make/model/colour |
| `bookings` | city_id, reference UNIQUE, passenger_id, driver_id, status, pickup/dest coords and labels, fare_estimate, timestamps per status, expires_at, **active_passenger_id UNIQUE NULL**, **active_driver_id UNIQUE NULL**, **UNIQUE(passenger_id, idempotency_key)** |
| `messages` | booking_id, sender_id, body, read_at |
| `ratings` | booking_id, rater_id, ratee_id, stars, comment, hidden; **UNIQUE(booking_id, rater_id)** |
| `safety_reports` | city_id, booking_id, reporter, category, details, status |
| `sos_incidents` | city_id, reference UNIQUE, booking_id, passenger, driver snapshot (code/name/plate), lat/lng, status, assigned_to, resolution, **UNIQUE(passenger_id, client_ref)** |
| `sos_location_updates` | sos_incident_id, source (passenger/driver), lat/lng, accuracy |
| `jobs`, `failed_jobs` | queue |

### Why the `active_*` columns

MySQL has no partial unique indexes. A nullable UNIQUE column that holds the user's id **only while a booking is
active** gives the same guarantee: at most one active booking per passenger and per driver. Concurrent inserts
that race past the row locks still fail at the index, and the service turns that failure into a clean domain error.

## trike_transactions

| Table | Notes |
|---|---|
| `trips` | **UNIQUE(booking_id)**. A denormalised copy of the finished booking: driver code, plate, passenger id, final_status, distance, fare estimate, all timestamps. Written once. |
| `daily_summaries` | **UNIQUE(city_id, day)**. Counters by final status and distance. Upserted on archive. Used for charts. |

## trike_audit

| Table | Notes |
|---|---|
| `activity_logs` | actor, role, city, action, subject, safe metadata JSON, IP, user agent |
| `login_history` | user, channel (otp/password), success, IP, user agent |
| `booking_status_logs` | booking_id, from → to, actor, reason |
| `sos_logs` | sos_incident_id, action, from → to, actor, notes. **Written synchronously**; on failure it falls back to `storage/logs` |
| `security_events` | type (cross-city access, failed login, suspended access…), user, IP, details |

No audit table stores passwords, OTP values or tokens. Audit metadata is built from a whitelist.

## Retention

`trike:prune` deletes OTP rows older than a day, and, after `location_retention_days` (default 90), chat messages of
archived bookings and SOS location trails of closed incidents. Trips and audit rows are kept.

## ER sketch (main)

```mermaid
erDiagram
  cities ||--o{ users : has
  cities ||--o{ drivers : accredits
  users ||--o| drivers : "is"
  drivers ||--o{ vehicles : operates
  users ||--o{ bookings : "books (passenger)"
  drivers ||--o{ bookings : serves
  bookings ||--o{ messages : has
  bookings ||--o{ ratings : has
  bookings ||--o{ sos_incidents : may_raise
  sos_incidents ||--o{ sos_location_updates : trail
  cities ||--o{ driver_applications : receives
```
