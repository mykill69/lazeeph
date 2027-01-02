# Requirements

## Purpose

This is a city-run tricycle booking, dispatching and public-safety platform. Its goals:

- Passengers book only **accredited** tricycles.
- Every trip is **traceable**.
- Passengers can raise an **SOS** that reaches the city's emergency team.
- **LazeePH staff** verify drivers and riders, monitor the fleet and report on it from the admin console. (The console also has staff roles for city office staff; the apps make no claim of city approval.)

Kabankalan City is the first deployment. More cities are added through configuration, not code.

## Actors and roles

| Role | Scope | Can |
|---|---|---|
| `passenger` | own data | book, track, chat, call, SOS, rate, report |
| `driver` | own data | go online, receive and accept bookings, update trip status, chat, rate passengers, show QR ID |
| `ctramo_admin` | own city | dashboard, live map, drivers, accreditation review, bookings, reports, SOS (view only), moderation |
| `responder` | own city | dashboard, live map, SOS view and manage, precise SOS locations |
| `city_admin` | own city | everything above, plus users, city settings and the audit log |
| `super_admin` | all cities | everything, plus creating cities |

The permission map lives in `backend/config/trike.php`. It is checked by the `perm:` middleware and by `User::hasPermission`.

## Functional requirements (status)

| # | Requirement | Status |
|---|---|---|
| F1 | Passenger OTP login without an account; guest name optional | Built and tested |
| F2 | Pickup by GPS or map tap; destination search (Nominatim) or map tap | Built |
| F3 | Fare **estimate** only, shown as an estimate; **no payment processing** | Built |
| F4 | **One active booking per passenger and per driver**, enforced in the database | Built and tested (concurrency, idempotency) |
| F5 | Dispatch to the nearest eligible, online driver with a fresh location; timed accept window | Built and tested |
| F6 | Driver eligibility: accreditation active, licence and franchise valid, vehicle linked, not suspended | Built and tested |
| F7 | Trip lifecycle: pending → accepted → driver_arriving → arrived → in_progress → completed (or cancelled/rejected/expired) | Built and tested |
| F8 | Live tracking of the driver, with a stale-location warning | Built (polling) |
| F9 | Chat limited to booking participants; phone shown only during an active trip | Built and tested |
| F10 | Ratings only for completed trips, one per side; moderation | Built and tested |
| F11 | Safety/complaint reports | Built |
| F12 | SOS: hold-to-trigger, offline outbox and retry, location trail, a short cancel window, then a console workflow (new → acknowledged → assigned → responding → resolved → closed). Every step is logged | Built and tested |
| F13 | Driver applications with document uploads (private storage); approve, reject or ask for more info | Built |
| F14 | Driver QR ID; public verification **reads the live database** (suspensions show at once) | Built and tested |
| F15 | Admin console: KPIs, live map, accreditation, driver scorecard, trips table, alerts | Built |
| F16 | Reports (bookings, drivers, SOS, complaints) with CSV and print-to-PDF | Built |
| F17 | City-level data isolation | Built and tested |
| F18 | Multi-city configuration: service area, timeouts, fares, operating hours, emergency contact, brand colour | Built |
| F19 | Advertising | Off by default (`ads_enabled=false`); no ad delivery was built |
| F20 | Push notifications / SMS OTP | Interfaces exist; only the `log` drivers are implemented (see the final report) |
| F21 | Native mobile apps (Expo/React Native) | **Not built.** The responsive web app is the prototype |

## Non-functional requirements

- **Security:**
  - Secrets live only in `.env` and are never committed.
  - OTPs are stored hashed and never logged.
  - Tokens are hashed by Sanctum.
  - Admin tokens are kept in `sessionStorage`.
  - CSV exports are guarded against formula injection.
  - Uploads go to private disk and are served through a permission-checked route.
- **Auditability:**
  - Logins, booking status changes, admin actions and security events go to `trike_audit`.
  - SOS logs are written **synchronously**, with a file fallback.
- **Privacy:**
  - Nearby-driver coordinates are rounded for passengers.
  - Precise SOS coordinates need `sos.view_sensitive`.
  - Phone numbers are masked except during an active trip.
  - Location history is pruned after `location_retention_days`.
- **Reliability:**
  - Archiving is idempotent: `UNIQUE(booking_id)` and `insertOrIgnore`, plus a reconcile command.
  - Lazy expiry plus scheduled expiry.
- **Accessibility:**
  - Touch targets of at least 44 px and visible labels.
  - Status is never shown by colour alone.
  - SOS red is reserved for emergencies.
- **Demo data** is always marked "DEMO" and is never seeded when `APP_ENV=production`.
