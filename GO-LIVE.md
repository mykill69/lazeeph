# LazeePH go-live checklist

Everything that has to be true before the app goes live, in one place. Go through it together before launch.
Tick a box only once it is done **and** checked on the live server or a real phone.

- **Last updated:** 2027-01-02
- **Kept up to date:** every change to the app that adds a setting, a service, a database or a launch step also updates this file. See the change log at the bottom.
- **Details live in:** [deploy/README.md](deploy/README.md) (server), [docs/deployment-guide.md](docs/deployment-guide.md), [docs/mobile-apps.md](docs/mobile-apps.md), [docs/SCALING.md](docs/SCALING.md), [docs/SOCIAL-LOGIN-SETUP.md](docs/SOCIAL-LOGIN-SETUP.md).

---

## 1. Blockers: the app must not launch without these

- [ ] **Upgrade PHP 8.0 → 8.2 and Laravel 9 → 11.** Both no longer get security fixes. Plan about a day, then run the full test suite and test on a phone.
- [ ] **Decide the Android package names before the first Play Store upload.** They are now `ph.klik.app` and `ph.klik.partner`. The name shows in the Play Store link and can never change after publishing. Changing it now takes about 10 minutes.
- [ ] **Fill in the legal details** in `web/src/pages/Legal.tsx` (the `OWNER` block):
  - registered business name (DTI/SEC) and address;
  - Data Protection Officer's name and contact email;
  - court venue.
  The placeholders show to users on purpose, so they can't be missed.
- [ ] **A lawyer reviews** the Terms, Privacy Policy and EULA for the Data Privacy Act. Consider registering with the National Privacy Commission.
- [ ] **Turn off test sign-in codes:** `TRIKE_OTP_DRIVER=semaphore` with a real `SEMAPHORE_API_KEY`, never `log`. The on-screen test code then disappears.
- [ ] **`APP_ENV=production` and `APP_DEBUG=false`.** With debug on, error pages show code and file paths.
- [ ] **No demo data on the live server.** In production the seeder adds only the city and the super admin. Demo accounts must not exist there.

## 2. Accounts and keys only the owner can create

| What | For | Status |
|---|---|---|
| Semaphore SMS, sender name "LazeePH" approved | Sign-in codes | [ ] |
| Email service (Brevo or similar): `MAIL_*` | Email confirmation, notices | [ ] |
| Firebase project: `FCM_PROJECT_ID`, `FCM_CREDENTIALS`, `google-services.json` in both Android apps | Phone push (rides, orders, iLista reminders) | [ ] |
| VAPID keys: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` set to a real contact address | Browser push | [ ] |
| Facebook app ID and secret | Facebook sign-in | [ ] |
| Google OAuth clients (Web, Android, iOS) | Google sign-in | [ ] |
| Google Play developer account (US$25 once) | Android release | [ ] |
| Apple Developer Program (US$99 a year) | iPhone release, later | [ ] |
| Domain name and HTTPS certificate | The live site | [ ] |
| Cloudflare (free) in front of the server | DDoS protection, caching | [ ] |
| PayMongo | Only when rider prepaid credits go online (customers stay cash only) | later |

## 3. Server

Follow [deploy/README.md](deploy/README.md). It has ready files for Nginx, PHP-FPM, Supervisor, MariaDB, cron and backups.

- [ ] A Linux VPS (4 vCPU, 8 GB RAM, SSD) in Singapore or Manila.
- [ ] Nginx + PHP-FPM 8.2, with OPcache on. Not XAMPP.
- [ ] Redis for cache, sessions, rate limits and queue: `CACHE_DRIVER`, `SESSION_DRIVER` and `QUEUE_CONNECTION` all set to `redis`.
- [ ] MariaDB/MySQL with the **seven** databases: `trike_main`, `trike_transactions`, `trike_audit`, `trike_rides`, `trike_pasugo`, `trike_food`, `trike_ilista`.
  - The app user gets only SELECT and INSERT on `trike_audit` after migrating, so the audit trail can't be changed.
- [ ] `php artisan migrate --force`, then `php artisan db:seed --force`, then `config:cache`, `route:cache` and `view:cache`.
- [ ] The web root points at `backend/public`. `storage/` and `bootstrap/cache/` are writable, and `storage/app/private` (encrypted IDs and documents) is outside the web root.
- [ ] Web build: `cd web && npm ci && npm run build`, which outputs to `backend/public/app`.

### Background processes (the app breaks quietly without them)

- [ ] **Cron:** `* * * * * php artisan schedule:run` (`deploy/klik.cron`). Without it:
  - booked rides don't expire;
  - weekly bills aren't made;
  - old data isn't pruned;
  - **iLista reminders are never sent** (`ilista:remind` runs every minute).
- [ ] **Supervisor programs** (`deploy/supervisor/klik.conf`):
  - `klik-work`: queue worker;
  - `klik-push`: push sender;
  - `klik-face`: face and document check;
  - `klik-realtime`: live updates relay.
- [ ] **The realtime relay** is reachable at `/ws` through Nginx, and `REALTIME_URL`, `REALTIME_PUBLIC_URL` and `REALTIME_KEY` are set.
- [ ] **Face service:** `FACE_SERVICE_URL` and `FACE_SERVICE_KEY` are set. One copy handles about 3 rider sign-ups a minute; run two if many riders sign up at once.
- [ ] **Local AI (Ollama, model `llama3:8b`)** for the business advisor and the iLista assistant:
  - either installed on the server (`OLLAMA_URL`), or turned off with `AI_ADVISOR_ENABLED=false` and `ILISTA_AI_ENABLED=false`;
  - never a cloud model.
  - On a CPU-only server an answer takes 5–20 seconds; the rest of the app works without it.

## 4. `.env` on the live server

Never commit this file. Check each line:

- [ ] `APP_ENV=production`, `APP_DEBUG=false`, `APP_URL=https://…`
- [ ] `APP_KEY` was generated once and **is kept backed up somewhere safe**. Without it, the encrypted ID photos, documents and licence numbers can never be read again.
- [ ] `APP_TIMEZONE=Asia/Manila`, `ILISTA_TIMEZONE=Asia/Manila`
- [ ] Database passwords are long and random; all seven `DB_*_DATABASE` names are set.
- [ ] `TRIKE_SUPERADMIN_EMAIL` and `TRIKE_SUPERADMIN_PASSWORD` are set; **change the password after the first login** and turn on admin 2-step sign-in.
- [ ] `SESSION_SECURE_COOKIE=true`
- [ ] `TRUSTED_PROXIES` lists Cloudflare's IP ranges, so rate limits see real visitors and not Cloudflare.
- [ ] `CORS_ALLOWED_ORIGINS` is the live site plus `capacitor://localhost` and `https://localhost`. Nothing else.
- [ ] `APP_ONLY=true` (the default), so the API answers only the LazeePH apps (`X-Klik-App` header).
- [ ] `TRIKE_PUSH_DRIVER=webpush` (not `log`).
- [ ] Map settings: `TRIKE_MAP_STYLE`, `TRIKE_ROUTING_URL`, `TRIKE_GEOCODER_URL`, and `TRIKE_HTTP_USER_AGENT` with a contact address (see section 7).

## 5. Security review before launch

- [ ] `composer audit` and `npm audit` show no high or critical problems.
- [ ] Secret scan of the repo (for example `gitleaks`): no `.env`, keys, `google-services.json`, keystores, `DEMO-ACCOUNTS.md`, uploads, backups or real personal data.
- [ ] Rate limits answer 429 when hammered: sign-in codes, login, booking, iLista and the assistant.
- [ ] Admin console:
  - only the super admin and LazeePH staff can approve riders and confirm top-ups;
  - business admins can't see riders.
- [ ] HTTPS only; security headers present (`SecurityHeaders` middleware); `/storage` and `.env` can't be opened from a browser.
- [ ] Android release builds:
  - signed with the release keystore (kept off the repo, with a backup copy);
  - local-network cleartext is **off**: `npm run app:sync` / `npm run partner:sync` switch it off, `local:android` / `local:partner` switch it on. Never commit or ship after a `local:*` build; if in doubt run `node scripts/cleartext.mjs off android` and `... off android-partner` in `web/`. The committed files are off (2027-01-02).
- [ ] Google Play Integrity check for fake-GPS and tampered apps (planned; not done yet).

## 6. Phone apps

See [docs/mobile-apps.md](docs/mobile-apps.md).

- [ ] `VITE_API_BASE` in `.env.native` and `.env.partner` points at the live server, with the OAuth IDs filled in.
- [ ] Build release APKs/AABs for both apps (passenger **LazeePH** and **LazeePH Partner**) with the release keystore. Do **not** use `local:android` or `local:partner`; those are for the laptop only.
- [ ] Play Store listing for each app: icon, screenshots, privacy policy link, data safety form (location, photos of IDs, phone number).
- [ ] Test on at least two real Android phones (an old cheap one and a new one). Use the device checklist in section 8.

## 7. Outside services and their limits

- [ ] **Routing:** host OSRM yourself with Philippine map data, or use a paid routing API. The public OSRM demo server is **not** for live use.
- [ ] **Address search:** host Nominatim yourself, or use a paid geocoder. The public one allows 1 request a second.
- [ ] **Map tiles:** OpenFreeMap is free with fair use; plan self-hosting or a paid provider for heavy traffic.

## 8. Testing before launch

- [ ] Backend: `php artisan test` passes in full (228 tests on 2027-01-02).
- [ ] Web: type check and build clean.
- [ ] Load test with k6 from another machine ([docs/SCALING.md](docs/SCALING.md), section 5). Note how many users one server carries.
- [ ] Restore test: restore last night's backup to a spare database and open the app with it.

### Real-phone checks

**Passenger:**
- [ ] sign up with an OTP;
- [ ] fingerprint sign-in;
- [ ] book a Sakay, accept and decline a pickup fee, cancel, finish and rate;
- [ ] Pabakal with bullet rows, one store and two stores; a town Pabakal shows the rider "LazeePH ₱5";
- [ ] Padala: the weight is asked; over the size's kg or over 10 kg, or "LPG" in the description, is refused;
- [ ] book a ride for later: it shows the time you picked (not 8 hours off) and a driver gets it near that time;
- [ ] Account: add, change and remove a profile picture;
- [ ] Home → More → Support LazeePH shows "Coming soon" (or the account once set).

**Rider / driver:**
- [ ] apply with ID and selfie;
- [ ] staff approve;
- [ ] go online, take a job, finish it;
- [ ] prepaid credits and the job fee.

**Store:**
- [ ] receive an order;
- [ ] mark it ready.

**iLista:**
- [ ] add a task with a reminder;
- [ ] the reminder arrives with the app **closed** (push) and in the Inbox;
- [ ] quiet hours;
- [ ] a repeating task moves on when ticked done;
- [ ] a buy-later list reminds the user, Pabakal offers "Allow, use it", and the order is placed;
- [ ] budget warning at 80%;
- [ ] the assistant suggests a task and nothing is saved until confirmed.

**Safety:**
- [ ] SOS;
- [ ] trip sharing with a contact;
- [ ] fake-GPS check.

**Both apps:**
- [ ] the Android Back button goes back, and on the first screen sends the app to the background;
- [ ] light and dark theme;
- [ ] a slow mobile connection.

**Accounts and admin:**
- [ ] deleting an account removes its data, including iLista;
- [ ] weekly bills;
- [ ] top-up confirmation by staff;
- [ ] promos;
- [ ] Overview → Pabakal and Padala prices → Edit prices: save, then a new Pabakal quote uses the new price; a job already taken keeps its LazeePH share;
- [ ] suspending a driver cancels their rides not yet started (passenger gets no strike).

## 9. Launch day

- [ ] Take a full backup just before opening.
- [ ] Use a fresh super admin password, and make sure staff accounts use 2-step sign-in.
- [ ] Watch the logs, the queue and the 429 count for the first hours.
- [ ] Know how to pause if something goes wrong: set the city's operating hours in Settings → Cities (no new bookings outside them), or `php artisan down` for the whole app.

## 10. After launch: watch these

- Response time (p95) of the busiest endpoints under 300 ms ([docs/SCALING.md](docs/SCALING.md), section 4).
- The queue isn't backing up, and push is actually arriving.
- Nightly backups run, and a copy goes off the server (`RCLONE_REMOTE` in `deploy/klik.cron`, encrypted).
- Disk space (uploads, logs).
- A sudden rise in 429 responses (an attack, or limits that are too tight).

## 11. Known limits at launch (not blockers)

- The app reads a licence but can't ask LTO whether it's real, and can't check criminal records. The staff spot-check and new-rider limits cover this for now.
- iPhone apps aren't built yet; Facebook sign-in on iPhone waits for that.
- iLista budgets are monthly only.
- iLista isn't linked to Sakay or Kaon yet.
- Emergency hotlines and Support LazeePH sit under "More" on Home.
- CTRAMO appears only in the admin console and its staff roles: never in the apps, promos, legal pages or public docs.
- Donations (Support LazeePH): Apple and Google treat tips to the app maker as in-app purchases. Keep the accounts empty in store builds, or take donations on the website, unless the store review allows them.

---

## Change log

| Date | Change |
|---|---|
| 2027-01-01 | First version. Added iLista (`trike_ilista` database, `ilista:remind` cron, iLista AI setting), and added `trike_ilista` to the nightly backup and the server setup. |
| 2027-01-01 | Feature screens (iLista, Pabakal, Padala, Kaon checkout and tracking, Deals) moved to one screen kit (`web/src/components/screen.tsx`) for App Store review: glass only on floating controls, flat hairline cards (no drop shadows), one brand accent, readable grey disabled buttons. Before launch, check each screen on an iPhone and an Android phone, light and dark. |
| 2027-01-01 | Denser, Tarsi-style layout: tighter spacing, 48 px buttons and fields, one-line headers on Pabakal/Padala/Checkout, iLista home with a Lazee greeting bubble and two stat tiles. Recheck screens on a small phone before launch. |
| 2027-01-01 | iLista repeating tasks: ticking one off saves that time under Done and hides the task from "To do" until its next day (new migration `2027_01_03_000001_add_repeat_of_to_ilista_tasks`, runs with `migrate --force`). Phone dropdowns in iLista replaced by in-app pickers and option chips. |
| 2027-01-01 | Service screens redesigned from the user's reference shots, in LazeePH colours: Padala and Pabakal open with a warm brand hero (Lazee + speech line + illustration), a route card, item-type chips and S/M/L sizes (Padala), and a floating fare card; Sakay has a location chip, "Where to?" search, Ride now / Book for later tiles, a route strip, and an active-trip card with the plate first and round call/chat buttons; iLista Today has a "Today at a glance" card, "Important now", and Tasks has three stat tiles (new `counts` in `GET /ilista/tasks`). Toasts now close on time. Recheck on small phones and in dark mode. |
| 2027-01-01 | Keyboard overlap fix: `web/src/lib/keyboard.ts` marks the page while the phone keyboard is open, and every fixed bottom bar (fare cards, cart/checkout bars, tab bars, list/task action bars) hides until it closes, so no bar covers a text field. Recheck typing on every form on a real phone before launch. |
| 2027-01-01 | iLista "Plan my day" and "Prioritize" are worked out by code, not the AI: order is late, due today, priority, date, undated, and each reason comes from the task's real date and priority (no more wrong "Overdue"). They work even with the AI off. Assistant screen redesigned: action cards, Lazee avatar, a composer that never covers the chat, and tick-off from the suggested list. |
| 2027-01-01 | iLista tabs now use the same orange service header as Pabakal and Padala (Lazee line, illustration, round Assistant/Settings/Add buttons, compact bar on scroll). |
| 2027-01-01 | Whole-app layout audit on the emulator, fixes: iLista task detail no longer crashes when a reminder is pending; the phone's back button closes the open sheet/picker/chat instead of changing the page under it (`web/src/lib/back.ts`); screens no longer slide off when a list is scrolled past its end or a field opens the keyboard (the page itself never scrolls in the apps); "To do" count matches the list (new `counts.waiting`); calendar shows a Pabakal list as "(ordered)" and only done when every item is bought; edit forms no longer pop the keyboard; Bills default to the "Bills" category; voucher sheet explains itself before a price exists; Activity shows Pabakal/Padala as Orders; hotlines list the real city numbers with big Call buttons; inbox tabs start at the top. Recheck the back button on a real Android phone before launch. |
| 2027-01-02 | Passenger Home: the Deals tile became a "More" tile that opens a sheet with Deals and Emergency hotlines; under the grid, two shortcut cards: "Wallet ₱0.00 · Soon" (teaser, cannot be tapped; customers still pay cash) and "Schedule · Book for later" (opens Sakay with `?later=1`, straight into picking the destination for a booked ride). |
| 2027-01-02 | Profile picture for passengers (Account → tap the photo): new migration `2027_01_04_000001_add_avatar_to_users` (run `php artisan migrate`), `GET/POST/DELETE /me/avatar`. Re-encoded to a 512 px JPEG (no EXIF/GPS), stored encrypted with SecureFile under `storage/app/avatars`, only the owner can load it, deleted with the account. |
| 2027-01-02 | No city or CTRAMO approval claims anywhere users can see (apps, public pages, Terms/Privacy, push/SMS texts, demo news): drivers and riders are "verified by LazeePH", SOS "alerts the LazeePH safety monitor on duty", office phone buttons removed. `LEGAL_VERSION` and the face-check consent version bumped to 2027-01-02. The admin console and CTRAMO staff roles are unchanged. |
| 2027-01-02 | New Pabakal and Padala prices (Sakay stays free, no commission). Fare for both: ₱45 for the first 3 km by road, then ₱10 a km (CPSU Main in Camingawan, about 19 km out, comes to about ₱205); the old ₱20 buying fee is gone. Pabakal: each extra store +₱15. Padala: medium +₱15, large +₱30; sizes are weight bands (3 / 6 / 10 kg); nothing over 10 kg and no LPG, gas tanks or fuel (refused with "book a Sakay tricycle instead"). LazeePH's cut (`earnings.pabakal_cut`, `earnings.padala_cut`): Pabakal 10% of the fare, or 15% of the fare plus ONE ₱15 store fee with more stores, at least ₱5 (a town job is a flat ₱5, not ₱4.50), never over ₱20; Padala 10%, capped ₱10 / ₱15 / ₱20 by size. Kaon keeps its flat ₱5 job fee. Riders see "LazeePH ₱x" on each job before taking it. The Pabakal and Padala flat-fee boxes are gone from Charge rates. |
| 2027-01-02 | Pabakal and Padala prices are on the admin **Overview** dashboard (card "Pabakal and Padala prices", with worked examples for town / nearby barangay / CPSU Main). The super admin edits them there (`GET/PUT /admin/delivery-pricing`, `billing.rates`); no code change needed. New orders use a change at once. A job keeps the LazeePH cut it was taken with (saved on the order), and each Pabakal store keeps the fee agreed when it was added. Padala now asks for the weight (required, checked against the size, 10 kg at most), and riders see it. New migration `2027_01_05_000001_add_cut_rule_to_orders` (run `php artisan migrate`). |
| 2027-01-02 | "Support LazeePH" in Home → More: voluntary donations straight to LazeePH's own account, outside the app. No account is set yet, so it shows "Coming soon". To show one, set `SUPPORT_GCASH_NAME/NUMBER` or `SUPPORT_BANK_NAME/ACCOUNT_NAME/ACCOUNT_NUMBER` in `.env`, then run `php artisan config:cache`. **Before store release:** Apple (guideline 3.1.1) and Google Play treat tips to the app maker as in-app purchases. Keep the numbers empty in the store builds, or move donations to the website, unless the store review allows them. |
| 2027-01-02 | Pabakal cut has a minimum: a one-store town Pabakal is a flat ₱5 for LazeePH (not 10% = ₱4.50); `earnings.pabakal_cut.min`, editable on the dashboard ("LazeePH at least"). Overview also shows whether a donation account is set. |
| 2027-01-02 | Full system audit, all fixed: **(1)** booked rides, SOS times, promo and announcement dates sent as UTC (`toISOString()`) were saved 8 hours early, so a ride booked ahead expired at once. New `LocalDateTimes` middleware turns every zoned time into Manila time. **(2)** Removing a Pabakal store could leave a LazeePH promo bigger than the fee (customer underpaid, LazeePH overpaid the rider): the discount now shrinks with the fee. **(3)** Each Pabakal store keeps the fee agreed when it was added. **(4)** A staff account without a city could list every city's bills and wallet records: refused now (`no_city`), and a role change needs a city. **(5)** Someone who knew a number could cancel the sign-in code being typed: the previous code stays valid until it expires. Staff can change their password before setting up two-step sign-in. **(6)** Suspending a driver cancels their rides not yet started (no passenger strike). **(7)** SOS location trails of resolved incidents are pruned like closed ones. **(8)** Live-update nudges from scheduled jobs go out after the commit. **(9)** Delivery analytics headline fees match the chart. **(10)** New migration `2027_01_05_000002_billing_and_wallet_indexes` (unbilled-ledger index, unique payment reference). **(11)** Both Android configs committed with cleartext off; brand names removed from Pabakal hints; `.gitignore` covers dumps and media; `.env.example` lists every optional key; README and docs/ rewritten without CTRAMO approval claims. Run `php artisan migrate`. |
| 2027-01-02 | Pabakal with 2+ stores has its own LazeePH limit (`earnings.pabakal_cut.multi_cap`, ₱20, same as one store): a town job with 2 stores pays ₱9 (15% of ₱60), a far one never more than ₱20. The Charge rates page now shows and edits the Pabakal and Padala charges too (same card as the dashboard). No migration. |
| 2027-01-02 | Support LazeePH donations page (console → Platform → Donations): the super admin records each donation seen in LazeePH's own GCash/bank account (date, amount, channel, reference, optional name); one reference counts once; a wrong entry is voided with a reason, never deleted. Totals for today, this week, month, year and all time, a daily/weekly/monthly chart, and a filterable table; the Overview shows the totals. New read-only **Partner** role sees amounts and dates only (never names or references); LazeePH staff can view too. New migration `2027_01_06_000001_create_donations`: run `php artisan migrate`. |
