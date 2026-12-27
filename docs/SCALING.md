# LazeePH: running it for the whole of Kabankalan (500,000+ people)

This guide covers what the code already does to handle growth, how much load to expect, and what to change on the server at each stage. XAMPP on one Windows PC is fine for testing. It is **not** how to run a city-wide service.

## 1. How much load to expect

Not everyone uses the app at once. What matters is how many phones have it **open at the busiest hour** (about 7–8 AM and 5–6 PM).

| Stage | Registered users | Open at the busiest hour | Tricycles online | Requests per second (peak) |
|---|---|---|---|---|
| Launch (first months) | 5,000–20,000 | 300–800 passengers | 200–500 | 150–400 |
| Growing | 50,000 | 1,500 passengers | 1,000 | 800–1,000 |
| Whole city | 100,000+ | 3,000+ passengers | 2,000 | 1,500–2,000 |

These are planning estimates. Measure your real numbers with the load test in section 5 before you buy hardware.

Where the requests come from (after the changes in section 2):

| Who | What their phone does | Requests per second, each |
|---|---|---|
| Driver, online and free | checks for requests every 6 s, the delivery board every 8 s, GPS every 8 s | about 0.42 |
| Driver on a trip | trip status every 3 s, GPS every 8 s | about 0.46 |
| Passenger on the ride screen | trip status every 8 s, nearby tricycles every 6 s | about 0.29 |
| Passenger on a trip | trip status every 4 s, location every 10 s | about 0.35 |
| Rider (Kaon, Pabakal, Padala) | job board every 5 s, GPS | about 0.4 |
| Store | order queue every 5 s | 0.2 |

A screen in the background (another app on top, phone locked) **stops polling** until it is opened again.

## 2. What the code already does

- **Fast lookups.** Indexes on everything the busy screens search by:
  - free tricycles and riders by city and online status;
  - bookings by status and time;
  - orders by customer, rider and status;
  - stores by type;
  - promos by owner.

  "Nearby" searches use a bounding box first, so MySQL only measures distance for the few vehicles inside the box, never the whole city.
- **Shared answers for crowds.** Passengers in the same ~100 m square get the same "tricycles near you" answer for 4 seconds. A crowd at the plaza or the public market costs one database query, not hundreds. It is set by `NEARBY_CACHE_SECONDS` (0 turns it off).
- **No write on every request.** The sign-in token's "last used" time is saved at most every 5 minutes. Before, every poll from every phone was a database write.
- **Phones back off when the server struggles.** If a request fails (overload, 429, no signal), the app waits 2×, 4×, 8×… longer, up to a minute, before asking again. Polls are also spread by ±10% so phones don't all ask in the same second. This stops a busy server from being buried by its own users.
- **Slower polling when nothing is happening.** Drivers poll every 6 s while free and every 3 s only during a trip. Push notifications wake the app instantly for a new request, so nothing is missed.
- **City settings are read once per request**, not on every lookup.
- **Rate limits** on every user and every IP (see "Security built in" in DEMO-ACCOUNTS.md). One misbehaving phone or script cannot use up the server.
- **Booked rides** are found one minute at a time by the scheduler, never by a long-running loop.
- **Old data is pruned nightly:**
  - GPS trails after 90 days;
  - prescription photos and parcel photos after 30 days.

  Tables stay small and fast.

### The ten scaling features, and where each one is

| Feature | Status | Where |
|---|---|---|
| Scalable | yes | stateless API: any number of app servers can share Redis and MariaDB; one database per service |
| Load balancing | yes | Nginx `upstream` across two PHP-FPM pools, with failover (`deploy/nginx/klik.conf`); add more servers to the same list |
| Caching | yes | Redis: store lists (15 s), deals (30 s), categories (60 s), city config (60 s + browser), nearby tricycles (4 s), map routes |
| Replication | ready | `DB_READ_HOSTS` sends reads to replicas, writes to the primary (`deploy/mariadb/`). Not needed at launch |
| Failover | yes | PHP pools (Nginx), read replicas (Laravel tries the next host), queue workers (Supervisor restarts them), `/api/v1/health` for uptime checks |
| Sharding | by service | tricycle, Pasugo and food in separate databases. Splitting one table by row is not needed for one city |
| CDN | yes | Cloudflare in front; hashed assets cached for a year as `immutable` |
| Message queue | yes | Redis queues: `push` (notifications), `audit`, `default`. Requests never wait for push servers |
| Circuit breaker | yes | `App\Support\CircuitBreaker` around maps, SMS, Google/Apple keys, Web Push and FCM. After 5 failures it stops calling for 60 s and uses a fallback |
| Rate limiter | yes | Nginx per IP (20/s for the API, 10/min for sign-in), then Laravel per user and per route (OTP, booking, promo, SOS, location) |

One honest note: separate databases on the same server do not add capacity. They all share one CPU and one disk. They keep each service's data apart, and they let you move the busiest service to its own server later.

## 3. Server setup by stage

### Stage 1, launch: one good server
- **Host:**
  - one Linux VPS with 4 vCPU, 8 GB RAM and SSD;
  - in Singapore or Manila, for low latency to Negros.
- **Web stack:** Nginx and **PHP-FPM 8.1+**, not Apache from XAMPP.
- **OPcache:** `opcache.enable=1`, `opcache.memory_consumption=256`, `opcache.validate_timestamps=0`, then reload PHP-FPM after each deploy.
- **After every deploy:** `php artisan config:cache`, `route:cache`, `view:cache`.
- **Redis** for cache, rate limits and queue:
  - `CACHE_DRIVER=redis`, `QUEUE_CONNECTION=redis`, `SESSION_DRIVER=redis`;
  - run `php artisan queue:work --tries=3` under Supervisor, so push notifications don't slow down requests.
- **MySQL 8:**
  - `innodb_buffer_pool_size` = about 50–60% of RAM;
  - `max_connections=300`;
  - slow query log on (`long_query_time=0.5`).
- **PHP-FPM:** `pm=static`, `pm.max_children` about 4–6 per GB of RAM left after MySQL and Redis (about 24 on 8 GB).
- **Scheduler:** a cron line `* * * * * php /path/artisan schedule:run`. **Booked rides, expiry and pruning do not run without it.**
- **Cloudflare (free)** in front:
  - DDoS protection and caching of the built app files;
  - list Cloudflare's IPs in `TrustProxies` so rate limits see real visitors.

### Stage 2, growing: split the database off
- **App server:** 8 vCPU, 16 GB RAM.
- **Database:** a separate server for MySQL, 4 vCPU and 16 GB RAM; or a managed MySQL such as AWS RDS or DigitalOcean Managed MySQL.
- **Redis:** on the app server, or managed.
- **Backups:** nightly database backups copied off the server, plus binary logs for point-in-time restore.

### Stage 3, whole city: more app servers
- **App servers:** 2–4 identical ones behind a load balancer (Cloudflare Load Balancing, or Nginx/HAProxy). The app keeps no state on the server, so any server can answer any phone, because:
  - sessions, cache and rate limits are in Redis;
  - uploads are on shared storage (`MEDIA_DISK`) or Google Drive.
- **Scheduler and queue:** run the scheduler on **one** server only (`schedule:run` already uses `withoutOverlapping`). Queue workers can run on all of them.
- **Read replica:** add one for the admin dashboards and reports if they slow down the live app.

## 4. Watch these numbers
- **p95 response time** of `/passenger/bookings/active`, `/driver/current` and `/passenger/drivers/nearby`. Keep it under 300 ms.
- **CPU:** PHP-FPM busy workers (`pm.status_path`); add a server when it stays above 70% at peak.
- **MySQL:** connections, slow queries, and the buffer pool hit rate (should be over 99%).
- **429 responses:** a sudden rise means either an attack or limits that are too tight for real use.

## 5. Load test before launch

Use [k6](https://k6.io) from another machine, never from the server itself. The script below plays free drivers and passengers polling. Create test accounts first and put their tokens in `tokens.json`. **Do not run it against the live site during service hours.**

```js
// k6 run --vus 500 --duration 5m load.js   (BASE=https://your-site)
import http from 'k6/http'
import { sleep } from 'k6'
const BASE = __ENV.BASE + '/api/v1'
const tokens = JSON.parse(open('./tokens.json')) // { passengers: [...], drivers: [...] }
export default function () {
  const isDriver = __VU % 3 === 0
  const list = isDriver ? tokens.drivers : tokens.passengers
  const h = { headers: { Authorization: `Bearer ${list[__VU % list.length]}`, Accept: 'application/json' } }
  if (isDriver) { http.get(`${BASE}/driver/current`, h); sleep(6) }
  else {
    http.get(`${BASE}/passenger/bookings/active`, h)
    http.get(`${BASE}/passenger/drivers/nearby?lat=9.98${__VU % 9}&lng=122.81${__VU % 7}`, h)
    sleep(7)
  }
}
```

Raise `--vus` until p95 passes 300 ms or errors appear. That number of simultaneous users is what one server can carry. Compare it with the table in section 1.

## 6. Things that do not change with size
- **No wallet and no stored money.** Fares, food and Padala fees are paid in cash to the driver or rider. Promos are paid for by the store or rider group that runs them. There is no balance in the system for anyone to steal.
- **Security limits are the same at every size.** They are per user and per IP, so they don't need retuning as the city grows. Check the 429 rate after launch.

## 7. Data that keeps growing, and how it stays small

The platform already uses **three databases** on the same MySQL server, each for a different kind of data:

| Database | Holds | Why it is separate |
|---|---|---|
| `trike_main` | Live data: users, drivers, stores, open bookings and orders, menus, promos | Small and hot; every screen reads it |
| `trike_transactions` | Finished trips, copied there by `trike:reconcile-archive`, and daily summaries | Reports read history here instead of the live tables |
| `trike_audit` | Who did what: logins, admin actions, security events, trip status changes, SOS logs | Write-only during the day; can be backed up and kept on its own schedule |

More databases on the **same** server do not add capacity: they share one CPU, memory and disk. What keeps the server fast is that the hot tables stay small and every common query uses an index. The next real step is a **separate database server** (Stage 2 above), then a read replica for reports.

Nightly clean-up (`trike:prune`, 3 AM), in batches of 2,000 rows so it never locks a busy table:

| Data | Kept for | Setting in `.env` |
|---|---|---|
| Inbox updates (read) | 60 days | `RETAIN_NOTIFICATIONS_READ_DAYS` |
| Inbox updates (any) | 180 days | `RETAIN_NOTIFICATIONS_DAYS` |
| Expired sign-in tokens | 1 day after expiry | — |
| Audit logs (activity, logins, security events, trip status changes) | 1 year | `RETAIN_AUDIT_DAYS` |
| SOS logs | Kept (evidence) | — |
| Trip chat and SOS location trail | 90 days (city setting) | City settings |
| Prescription photos, Padala pickup photos | 30 days | — |
| One-time codes | 1 day | — |

Other measures:
- **Ad views and clicks** are counted in the cache and written once a minute (`trike:flush-ad-stats`) when the cache is Redis or Memcached, so a popular ad does not update one row thousands of times a minute. With the file cache (local XAMPP) each view is written directly.
- **Inbox** news and deals are built once per city per minute and shared by everyone in that city. Each person adds only one small indexed query for their own updates.
- **Still to do when bookings pass a few million rows:** after a trip is copied to `trike_transactions`, delete it from `trike_main` (its chat, ratings and reports need to move or be archived with it), or partition `bookings` and `food_orders` by month.
