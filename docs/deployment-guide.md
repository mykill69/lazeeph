# Deployment guide

> **For a Hostinger VPS, follow [deploy/README.md](../deploy/README.md).** It has the Nginx, PHP-FPM, Supervisor, Redis, cron and backup files ready to copy. For the Android and iPhone apps, see [mobile-apps.md](mobile-apps.md). The general notes below still apply.

## Requirements

- PHP **8.0+** with these extensions: pdo_mysql, mbstring, openssl, fileinfo, curl (QR codes are drawn in the browser).
  - PHP 8.2+ also allows an upgrade to Laravel 11 and Reverb; see the final report.
- MySQL 8 or MariaDB 10.4+.
- Composer 2. Node 20+ is needed only on the build machine.
- An HTTPS-capable web server: Apache with `mod_rewrite`, or nginx.

## Steps

1. **Create the databases and a least-privilege user:**
   ```sql
   CREATE DATABASE trike_main; CREATE DATABASE trike_transactions; CREATE DATABASE trike_audit;
   CREATE USER 'trike'@'localhost' IDENTIFIED BY '<strong password>';
   GRANT ALL ON trike_main.* TO 'trike'@'localhost';
   GRANT ALL ON trike_transactions.* TO 'trike'@'localhost';
   GRANT SELECT, INSERT ON trike_audit.* TO 'trike'@'localhost';  -- append-only in production
   ```
   Run migrations with a user that may create tables in `trike_audit`, then reduce that user to SELECT, INSERT.

2. **Install the backend:**
   ```bash
   cd backend
   composer install --no-dev --optimize-autoloader
   cp .env.example .env
   php artisan key:generate
   ```

3. **Set these values in `.env`.** Never commit this file.
   - `APP_ENV=production`
   - `APP_DEBUG=false`
   - `APP_URL=https://…`
   - DB credentials (six databases: main, transactions, audit, rides, pasugo, food)
   - `TRIKE_SUPERADMIN_EMAIL` and `TRIKE_SUPERADMIN_PASSWORD`. Change the password after first login.
   - `TRIKE_OTP_DRIVER`: `log` must **not** be used in production. Use `semaphore` with `SEMAPHORE_API_KEY`.
   - `TRIKE_MAP_STYLE`, `TRIKE_ROUTING_URL`, `TRIKE_GEOCODER_URL` and `TRIKE_HTTP_USER_AGENT` (with contact details for Nominatim).
   - `QUEUE_CONNECTION=redis` and `CACHE_DRIVER=redis`, so push, audit writes and archiving run in the background.
   - `SESSION_SECURE_COOKIE=true`

4. **Migrate and seed.** In production the seeder adds only the city and the super admin, with **no demo data**:
   ```bash
   php artisan migrate --force
   php artisan db:seed --force
   php artisan config:cache && php artisan route:cache
   php artisan storage:link   # not required: uploads are on the private disk
   ```

5. **Build the frontend** and copy it to `backend/public/app`.
   - If the app is not served at `/klik`, change `base` in `web/vite.config.ts` and the router `basename` in `web/src/main.tsx` to the new path.
   ```bash
   cd web && npm ci && npm run build
   ```

6. **Point the web server's document root at `backend/public`.** The root `.htaccess` exists only for XAMPP subfolder hosting.

7. **Background processes** (supervisor or systemd):
   ```
   php artisan queue:work --tries=3 --max-time=3600
   * * * * * php /path/backend/artisan schedule:run   # cron
   ```

8. **File permissions:** `storage/` and `bootstrap/cache/` must be writable by the web user.
   `storage/app/private` holds driver documents. Back it up and keep it out of the web root.

## Map and provider limits (read before going live)

- **OpenFreeMap** tiles are free, with fair use. For heavy traffic, host the tiles yourself or use a paid provider (`TRIKE_MAP_STYLE`).
- The **public OSRM demo server** is *not* for production. Host OSRM yourself with Philippine OSM data, or use a paid routing API.
- **Public Nominatim** allows at most 1 request per second and needs an identifying User-Agent. Results are cached, but production should host its own instance or use a paid geocoder.

## Backups

- Back up all seven databases nightly (trike_main, trike_transactions, trike_audit, trike_rides, trike_pasugo, trike_food, trike_ilista) and the encrypted uploads in `backend/storage/app`. `deploy/backup.sh` does both.
- Back up `trike_audit` and `trike_transactions` more often. These are the legal record.
- Test restores every quarter.

## Adding a city

1. Super admin → Settings → Cities → add a city (slug, code, center, service radius, emergency contact).
2. Create a `city_admin` user for it.
3. Adjust the timeouts, fare display and operating hours in the city settings.
