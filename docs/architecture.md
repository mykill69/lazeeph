# Architecture

## Overview

```mermaid
flowchart LR
  subgraph Browser["Browser / phone (one React SPA)"]
    P[Passenger /ride]
    D[Driver /drive]
    A[Admin console /admin]
    V[Public /verify]
  end
  subgraph Server["Apache + PHP 8.0 (Laravel 9)"]
    API["/api/v1 controllers<br/>Sanctum, role & perm middleware"]
    SVC["Services: BookingService, SosService,<br/>ArchiveService, OtpService, MapService, Notifier"]
    JOBS["Queue jobs: WriteAuditLog, ArchiveBooking"]
    SCHED["Scheduler: expire-bookings, reconcile-archive, prune"]
  end
  subgraph DB["MariaDB / MySQL"]
    M[(trike_main)]
    T[(trike_transactions)]
    AU[(trike_audit)]
  end
  EXT["OpenFreeMap tiles · OSRM routing · Nominatim geocoding"]
  P & D & A & V -->|HTTPS JSON + polling| API
  API --> SVC --> M
  SVC --> JOBS --> T & AU
  SVC -->|SOS logs, synchronous| AU
  SCHED --> SVC
  API -->|cached proxy| EXT
  P & D & A -->|map tiles| EXT
```

- **One SPA with three apps.** The passenger, driver and admin apps are lazy-loaded routes. Each keeps its own token
  (`trisakay.{scope}.token`), so roles never mix on a shared device.
- **Live updates use polling** (`usePoll`): about 3–8 s for active trips and 5 s for the console. Laravel Reverb needs PHP 8.2,
  and this host runs PHP 8.0; see the final report.

## Booking concurrency (single active booking)

```mermaid
sequenceDiagram
  participant P as Passenger
  participant API as BookingService::create
  participant DB as trike_main
  P->>API: POST /passenger/bookings (Idempotency-Key)
  API->>DB: BEGIN; SELECT user FOR UPDATE
  API->>DB: existing (passenger_id, idempotency_key)? -> return it
  API->>DB: SELECT candidate driver FOR UPDATE (eligible, online, fresh, free)
  API->>DB: INSERT booking (active_passenger_id = P, active_driver_id = D)
  Note over DB: UNIQUE(active_passenger_id) and UNIQUE(active_driver_id)<br/>reject any second active booking, even in a race
  API->>DB: COMMIT
  API-->>P: 201 booking (pending, expires_at)
```

When a booking reaches a terminal status, both `active_*` columns are set to NULL. That frees the passenger and the driver.
The `ArchiveBooking` job then writes one row to `trike_transactions.trips` (`insertOrIgnore` on `UNIQUE(booking_id)`)
and adds to `daily_summaries`. `trike:reconcile-archive` re-archives anything that was missed.

## SOS flow

```mermaid
stateDiagram-v2
  [*] --> new: passenger holds SOS (offline outbox, idempotent client_ref)
  new --> acknowledged
  new --> cancelled_by_passenger: within cancel window
  acknowledged --> assigned
  assigned --> responding
  responding --> resolved: notes required
  acknowledged --> resolved
  resolved --> closed: notes required
  note right of new: every step -> trike_audit.sos_logs (sync)
```

- Passengers keep sending location updates during an incident. Driver location updates for the trip are also added to the trail.
- Status changes only move forward. A false alarm is recorded as a resolution type.

## Security layers

1. `ForceJson`: the API always answers in JSON.
2. `auth:sanctum` then `role:` (passenger, driver or staff; suspended users are refused and their token revoked) then `perm:`.
3. The controller checks the city: `ensureCity()` returns **404** (not 403) for another city's records and logs a security event.
4. Rate limiters: `otp`, `login`, `booking`, `location`, `public`, `sos`.

## Code layout

```
backend/
  app/Http/Controllers/Api/        public, auth, passenger, driver, trip, sos
  app/Http/Controllers/Api/Admin/  dashboard, applications, drivers, bookings, sos, reports, management
  app/Services/                    domain logic (no HTTP)
  app/Http/Presenters/BookingView  role-specific booking payloads (what each party may see)
  app/Support/Audit.php            all audit writes
  config/trike.php                 platform defaults, roles, providers
web/src/
  lib/       api client, hooks (poll, geolocation), config, geo helpers
  components/ Map (MapLibre), Chat, OtpLogin, ui primitives, icons
  pages/     passenger/, driver/, admin/, Home, Apply, Verify
```
