# LazeePH: rides, food delivery, pabakal and safety platform for Kabankalan City

A booking, dispatching and public-safety platform for tricycles, run by a city.
The first city is **Kabankalan City, Negros Occidental**, where it is overseen by the
**City Tricycle Regulatory and Management Office (CTRAMO)**. The platform is built for many cities:
each city's data is kept separate, and its settings are configured per city.

| App | URL (local) | Who |
|---|---|---|
| Landing page | http://localhost/klik/ | everyone |
| Passenger app | http://localhost/klik/ride | passengers (mobile number + one-time code, then a short registration the first time) |
| Driver app | http://localhost/klik/drive | accredited drivers (log in by OTP) |
| Driver application | http://localhost/klik/apply | people applying to be drivers |
| Public QR verification | http://localhost/klik/verify/{token} | anyone who scans a driver ID |
| CTRAMO console | http://localhost/klik/admin | CTRAMO staff, responders, city admins |
| API | http://localhost/klik/api/v1/health | JSON REST API |

## Stack

- **Backend:** Laravel 9 (PHP 8.0) and Sanctum. It uses three MySQL/MariaDB databases:
  - `trike_main`: live operational data
  - `trike_transactions`: the archived trip ledger and daily summaries
  - `trike_audit`: append-only logs
- **Frontend:** React 19, TypeScript, Vite, Tailwind and MapLibre GL. The tiles come from OpenFreeMap, routing from OSRM and geocoding from Nominatim; all three providers are configurable.
- One single-page app (SPA) serves the passenger, driver and admin apps. It is built into `backend/public/app` and served by Laravel.

## Quick start (XAMPP, Windows)

```bash
# 1. databases (MariaDB root, no password in local XAMPP)
mysql -u root -e "CREATE DATABASE trike_main; CREATE DATABASE trike_transactions; CREATE DATABASE trike_audit;"
mysql -u root -e "CREATE DATABASE trike_main_test; CREATE DATABASE trike_transactions_test; CREATE DATABASE trike_audit_test;"

# 2. backend
cd backend
composer install
cp .env.example .env        # then set APP_KEY, the DB names and TRIKE_SUPERADMIN_PASSWORD
php artisan key:generate
php artisan migrate:fresh --seed   # seeds Kabankalan, the super admin and (outside production) DEMO data

# 3. frontend
cd ../web
npm install
npm run build               # outputs to backend/public/app
```

Apache serves the project folder. The root `.htaccess` rewrites requests to `backend/public`.

For development with live demo movement, run these in separate terminals:

```bash
php artisan schedule:work          # expires bookings, reconciles the archive, prunes old locations
php artisan trike:simulate-demo    # moves the DEMO drivers (local only)
cd web && npm run dev              # Vite dev server with hot reload (proxy to Apache)
```

## Demo accounts (only when seeded outside production)

All demo records are marked **DEMO**: names, plates `DMO1xx` and references `KAB-DEMO…`.

| Role | Login |
|---|---|
| City admin | `city.admin@demo.local` / `Demo!Pass2026` |
| CTRAMO admin | `ctramo@demo.local` / `Demo!Pass2026` |
| Responder | `responder@demo.local` / `Demo!Pass2026` |
| Super admin | the values of `TRIKE_SUPERADMIN_EMAIL` / `TRIKE_SUPERADMIN_PASSWORD` in `.env` |
| Passenger with a live trip and an open SOS | phone `09180000001` |
| Other passengers | `09180000002` … `09180000008` |
| Drivers | `09170000001` … `09170000014` |

OTP codes are not sent by SMS in development. The `log` OTP driver writes a hashed code to the database, and the
API returns `dev_code` only when `APP_ENV=local`. The login screens show that code.

## Tests

```bash
cd backend && php artisan test     # 35 feature tests on the *_test databases
```

## Documentation

See [`docs/`](docs/):

- [requirements](docs/requirements.md)
- [architecture](docs/architecture.md)
- [database design](docs/database-design.md)
- [API](docs/api-documentation.md)
- [deployment](docs/deployment-guide.md)
- [user manual](docs/user-manual.md)
- [final development report](docs/final-development-report.md), which covers what is built, what is not, and the known limits.
