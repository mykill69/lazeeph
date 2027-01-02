# Putting LazeePH on a Hostinger VPS

One server runs everything at launch. Each piece below can move to its own server later without code changes.

```
 Phones (LazeePH, LazeePH Partner, web)
        │  https
   Cloudflare (free plan): CDN for /klik/app/assets, DDoS shield, TLS
        │
   Nginx ── rate limits, static files, load balancing
     ├── PHP-FPM pool A ┐  Laravel API
     └── PHP-FPM pool B ┘  (if one hangs, Nginx uses the other)
        │
   Redis ── cache, message queue, sessions, rate-limit counters, circuit breakers
   Supervisor ── queue workers: push (2), default + audit (2)
   cron ── scheduler (expire bookings, billing, pruning) + nightly backup
        │
   MariaDB ── trike_main · trike_transactions · trike_audit
              trike_rides (tricycle) · trike_pasugo (Pabakal, Padala, riders) · trike_food (stores, Kaon)
              trike_ilista (iLista organizer)
```

## Which plan

| Stage | Hostinger plan | Notes |
|---|---|---|
| Launch, up to ~20,000 users | KVM 2 (2 vCPU, 8 GB) | everything on one box |
| Growing, ~50,000 | KVM 4 (4 vCPU, 16 GB) | the config files here are sized for this |
| Whole city | KVM 4 for the app, + KVM 2 for a database replica | set `DB_READ_HOSTS` |

Vercel, Netlify and free hosts can't run this backend. They have no always-on PHP, no MySQL, no queue workers and no cron. Only the built web files could go there, and Cloudflare already serves those as the CDN.

## Steps (Ubuntu 24.04)

1. **Packages**
   ```bash
   apt install nginx mariadb-server redis-server supervisor certbot python3-certbot-nginx \
     php8.2-fpm php8.2-mysql php8.2-mbstring php8.2-xml php8.2-curl php8.2-gd php8.2-redis php8.2-zip unzip \
     python3-venv nodejs
   ```
   Node.js 20 or newer (for the live updates relay; use the NodeSource package if Ubuntu's is older).
   Ubuntu 24.04 ships PHP 8.3, but Laravel 9 is supported up to 8.2. Run `add-apt-repository ppa:ondrej/php` first to get 8.2. Install Composer 2 too.

2. **Code**: put the project in `/var/www/klik` (`backend/`, `deploy/`, `face-service/`, `realtime/`). Build the web app on your PC with `cd web && npm ci && npm run build` and upload `backend/public/app`.
   ```bash
   mkdir -p /var/www/klik/site && ln -s /var/www/klik/backend/public /var/www/klik/site/klik
   cd /var/www/klik/backend && composer install --no-dev --optimize-autoloader
   chown -R www-data:www-data storage bootstrap/cache
   # Live updates relay
   cd /var/www/klik/realtime && npm ci --omit=dev
   # Face and document check (rider sign-up). The ONNX models are in face-service/models (see SOURCES.md there).
   cd /var/www/klik/face-service && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
   .venv/bin/pip install --no-deps rapidocr_onnxruntime==1.4.4
   .venv/bin/pip install pyclipper==1.4.0 shapely==2.2.0 six==1.17.0 PyYAML==6.0.5 pillow==13.0.0 tqdm==4.70.2 colorama==0.4.6
   ```

3. **Database**: create the seven databases and one user.
   ```sql
   CREATE DATABASE trike_main; CREATE DATABASE trike_transactions; CREATE DATABASE trike_audit;
   CREATE DATABASE trike_rides; CREATE DATABASE trike_pasugo; CREATE DATABASE trike_food; CREATE DATABASE trike_ilista;
   CREATE USER 'klik'@'localhost' IDENTIFIED BY '<long random password>';
   GRANT ALL ON trike_main.* TO 'klik'@'localhost';   -- repeat for the other six
   ```
   Copy `mariadb/primary.cnf` into `/etc/mysql/mariadb.conf.d/90-klik.cnf`.

4. **`.env`**: start from `.env.example`. At minimum set:
   - `APP_ENV=production`, `APP_DEBUG=false`, `APP_URL=https://<domain>/klik`;
   - `CACHE_DRIVER=redis`, `QUEUE_CONNECTION=redis`, `SESSION_DRIVER=redis`;
   - the DB credentials and `CORS_ALLOWED_ORIGINS`;
   - `TRIKE_OTP_DRIVER=semaphore` and `SEMAPHORE_API_KEY`;
   - push keys (`php artisan trike:vapid` for the web, `FCM_*` for the apps);
   - `TRIKE_SUPERADMIN_EMAIL` and `TRIKE_SUPERADMIN_PASSWORD` (the first admin; remove the password from `.env` after seeding);
   - `SESSION_SECURE_COOKIE=true`, `TRUSTED_PROXIES` (your proxy or Cloudflare), `LOG_LEVEL=info`;
   - `HEALTH_KEY` (long random text): `/api/v1/health?key=...` shows the details; the public sees only ok / degraded.
   - `FACE_SERVICE_KEY` (long random text; the face service reads it from this `.env`);
   - `REALTIME_KEY` (long random text; the relay reads it from this `.env`).

   **Save `APP_KEY` somewhere safe off the server** (a password manager, or printed and locked away), together with
   a copy of `.env`. Every encrypted document, face record and encrypted column depends on it: a backup restored
   without the same `APP_KEY` can't be read, and every rider would have to sign up again.

   Then run (as the web user, so log and cache files stay writable by PHP):
   ```bash
   chmod 600 .env && chown www-data .env
   sudo -u www-data php artisan key:generate && sudo -u www-data php artisan migrate --force && sudo -u www-data php artisan db:seed --force
   sudo -u www-data php artisan config:cache && sudo -u www-data php artisan route:cache
   ```

5. **Web server and workers**
   ```bash
   cp deploy/nginx/klik.conf /etc/nginx/sites-available/klik && ln -s ../sites-available/klik /etc/nginx/sites-enabled/
   cp deploy/nginx/cloudflare-realip.conf /etc/nginx/snippets/
   cp deploy/php-fpm/klik-*.conf /etc/php/8.2/fpm/pool.d/ && rm /etc/php/8.2/fpm/pool.d/www.conf
   cp deploy/supervisor/klik.conf /etc/supervisor/conf.d/ && mkdir -p /var/log/klik
   cp deploy/klik.cron /etc/cron.d/klik && chmod +x deploy/backup.sh
   certbot --nginx -d <domain>
   systemctl restart php8.2-fpm nginx && supervisorctl update
   ```
   Replace `klik.example.ph` in `klik.conf` with your domain first.

6. **Cloudflare**: add the domain, turn on the orange cloud, set SSL to *Full (strict)*. Hashed files under `/klik/app/assets/` carry a one-year `immutable` header, so Cloudflare serves them from the Manila edge.

7. **Firewall**: `ufw allow 22,80,443/tcp && ufw enable`. MariaDB and Redis listen on 127.0.0.1 only. Use SSH keys, not passwords.

8. **Check**: open `https://<domain>/klik/api/v1/health`. It answers 200 when the databases, cache and outside services are fine, and 503 with the reason when not. Point UptimeRobot (free) at it.

## Every update

```bash
cd /var/www/klik/backend && sudo -u www-data php artisan down --retry=15
# upload the new code and backend/public/app
composer install --no-dev --optimize-autoloader && sudo -u www-data php artisan migrate --force
sudo -u www-data php artisan config:cache && sudo -u www-data php artisan route:cache && sudo -u www-data php artisan queue:restart
# PHP caches compiled code (opcache.validate_timestamps=0): reload it or the OLD code keeps running.
systemctl reload php8.2-fpm
sudo -u www-data php artisan up
# The relay and the face service only need a restart when their own folders changed:
supervisorctl restart klik-realtime klik-face
```

## Adding a database replica (failover for reads)

1. On a second VPS, install MariaDB with `mariadb/replica.cnf`.
2. Load last night's dump and start replication (the commands are in the file).
3. In the app's `.env`, set `DB_READ_HOSTS=<replica IP>`, then run `php artisan config:cache`.

Reads now go to the replica. If the replica is down, Laravel tries the next host in the list. Writes always go to `DB_HOST`. A write made in a request is read back from the primary in that same request (`sticky`), so users never see stale data right after they save.

If the primary dies:
1. Promote the replica: `STOP SLAVE; SET GLOBAL read_only=0;`.
2. Point `DB_HOST` at it and run `config:cache`.

Promotion is manual on purpose. An automatic switch can split the data in two when the network only blinks.

## Moving one service to its own server later

Tricycle, Pasugo and food each have their own database (`trike_rides`, `trike_pasugo`, `trike_food`). Code that joins across them assumes one MariaDB server. To move one:
- give that service its own `DB_*` connection;
- replace its cross-database joins with API calls.

Start with whichever service is busiest.
