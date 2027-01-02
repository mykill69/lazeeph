# LazeePH: rides, food delivery, Pabakal and Padala for Kabankalan City

LazeePH is a local super-app for **Kabankalan City, Negros Occidental**: book a tricycle (Sakay), order food (Kaon),
have a rider buy things for you (Pabakal) or send a parcel (Padala). Drivers and riders are verified by LazeePH.
The platform is built for many cities: each city's data is kept separate, and its settings are configured per city.

| App | URL (local) | Who |
|---|---|---|
| Landing page | http://localhost/klik/ | everyone |
| Passenger app | http://localhost/klik/ride | passengers (mobile number + one-time code once, then fingerprint or face) |
| Driver app | http://localhost/klik/drive | verified tricycle drivers |
| Rider app | http://localhost/klik/rider | verified delivery riders (Kaon, Pabakal, Padala) |
| Store app | http://localhost/klik/store | food stores |
| Driver application | http://localhost/klik/apply | people applying to drive |
| Public QR verification | http://localhost/klik/verify/{token} | anyone who scans a driver ID |
| Admin console | http://localhost/klik/admin | LazeePH staff, responders, city staff |
| API | http://localhost/klik/api/v1/health | JSON REST API |

Android apps: `web/android` (passenger) and `web/android-partner` (drivers and riders). See [docs/mobile-apps.md](docs/mobile-apps.md).

## What it does

- **Sakay:** tricycle booking, book for later, Sabay (shared ride), stops, SOS, trip sharing with trusted contacts. Free: LazeePH takes nothing from rides.
- **Kaon:** food ordering from local stores. Stores pay a commission on food sold; riders pay a flat fee per delivery.
- **Pabakal and Padala:** prices and LazeePH's share are set on the admin **Overview** dashboard by the super admin. A Padala parcel is at most 10 kg (no gas tanks or fuel).
- **Payments:** customers pay cash. LazeePH bills stores and riders weekly.
- **Support LazeePH:** voluntary donations straight to LazeePH's account (Home → More). It shows "Coming soon" until an account is set in `.env`.
- **Privacy:** IDs, licences, selfies, receipts and profile pictures are stored encrypted. Only the owner and authorised staff can open them.

## Stack

- **Backend:** Laravel 9 (PHP 8.0) and Sanctum, with seven MySQL/MariaDB databases:
  - `trike_main`: accounts, cities, drivers, riders, billing
  - `trike_transactions`: the archived trip ledger and daily summaries
  - `trike_audit`: append-only logs
  - `trike_rides`, `trike_pasugo` (Pabakal and Padala), `trike_food` (Kaon), `trike_ilista` (the iLista organizer)
- **Frontend:** React 19, TypeScript, Vite, Tailwind and MapLibre GL. The tiles come from OpenFreeMap, routing from OSRM and geocoding from Nominatim; all three providers are configurable.
- One single-page app (SPA) serves every web app. It is built into `backend/public/app` and served by Laravel.
- `realtime/`: the live-updates relay (Node). `face-service/`: the face and document check (Python). Both listen on localhost only.

## Quick start (XAMPP, Windows)

```bash
# 1. databases (MariaDB root, no password in local XAMPP)
mysql -u root -e "CREATE DATABASE trike_main; CREATE DATABASE trike_transactions; CREATE DATABASE trike_audit; CREATE DATABASE trike_rides; CREATE DATABASE trike_pasugo; CREATE DATABASE trike_food; CREATE DATABASE trike_ilista;"
mysql -u root -e "CREATE DATABASE trike_main_test; CREATE DATABASE trike_transactions_test; CREATE DATABASE trike_audit_test; CREATE DATABASE trike_rides_test; CREATE DATABASE trike_pasugo_test; CREATE DATABASE trike_food_test; CREATE DATABASE trike_ilista_test;"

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
php artisan schedule:work          # expires bookings, dispatches booked rides, bills, prunes old data
php artisan trike:simulate-demo    # moves the DEMO drivers (local only)
cd web && npm run dev              # Vite dev server with hot reload (proxy to Apache)
```

## Demo accounts

Seeding outside production creates demo accounts, all marked **DEMO** (names, plates `DMO1xx`, references `KAB-DEMO…`).
Their sign-in details are in `DEMO-ACCOUNTS.md` on the developer's computer, which is never committed.
The super admin uses `TRIKE_SUPERADMIN_EMAIL` / `TRIKE_SUPERADMIN_PASSWORD` from `.env`.

Sign-in codes are not sent by SMS in development: the `log` OTP driver keeps them local, and the sign-in screen
shows the code only when `APP_ENV=local` on a developer's computer.

## Tests

```bash
cd backend && php artisan test     # 226 feature tests on the seven *_test databases
```

## Documentation

**Before launching, go through [GO-LIVE.md](GO-LIVE.md)**, the launch checklist and change log.

See [`docs/`](docs/):

- [requirements](docs/requirements.md)
- [architecture](docs/architecture.md)
- [database design](docs/database-design.md)
- [API](docs/api-documentation.md)
- [deployment](docs/deployment-guide.md)
- [mobile apps](docs/mobile-apps.md)
- [user manual](docs/user-manual.md)
- [scaling](docs/SCALING.md), [social sign-in setup](docs/SOCIAL-LOGIN-SETUP.md)
- [final development report](docs/final-development-report.md), which covers what is built, what is not, and the known limits.
