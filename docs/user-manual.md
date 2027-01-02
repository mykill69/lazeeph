# User manual

## Passengers (`/ride`)

1. **Log in:** enter your mobile number, then the 6-digit code. Your name is optional; it helps your driver find you.
2. **Set your pickup point:** allow location access, or tap the map. Then choose **Where to?** and search for a place or tap the map.
3. **Check the estimate:** the fare shown is an **estimate** based on the city's fare guide. You pay the driver directly; the app takes no payment.
4. **Request a ride:** the nearest accredited driver gets about 45 seconds to accept. If nobody accepts, try again.
   You can have only **one active booking** at a time.
5. **During the trip:** you see the driver's name, photo, plate and driver code, and their live position.
   - **Message** or **Call** the driver; the number is shown only during the trip.
   - Tap the **Verified** badge to check the driver's status live with LazeePH.
6. **SOS:** **press and hold** the red SOS button (or tap and then confirm). The city emergency team gets your trip and location.
   - Keep the app open: your location keeps updating.
   - If you are offline, the alert is queued and sent as soon as you reconnect.
   - You can cancel within the first few seconds if it was a mistake.
7. **After the trip:** rate the driver, and optionally report a problem from the menu.

## Drivers (`/drive`)

You need to be verified by LazeePH first. Apply at **`/apply`** and check your status with your reference number.

1. Log in with the mobile number you registered with LazeePH.
2. Tap **Go online**. The app needs GPS, and your licence and franchise must be valid.
   If something blocks you, the app tells you what to renew.
3. **A request appears** with a countdown, the pickup-to-drop distance and time, and the estimated fare. Tap **Accept** or **Decline**.
4. Update the trip as you go: **On my way**, then **Arrived**, then **Start trip**, then **Complete**.
   - Cancelling after you accept requires a reason, and the cancellation is recorded.
5. Rate your passenger. **My ID** shows your QR code; passengers and enforcers scan it to verify you.

## Admin console (`/admin`)

Log in with your staff email and password. You only see your own city.

| Page | Use |
|---|---|
| **Dashboard** | KPIs, live map (available / on trip / no signal / SOS), accreditation status, driver scorecard, trips on the road, recent alerts, 14-day chart |
| **Live Tracking** | full-screen map; click a driver or trip for details |
| **Alerts & SOS** | open incidents. Workflow: **Acknowledge**, then **Assign** a responder, then **Responding**, then **Resolve** (notes required), then **Close**. Mark false alarms when resolving. Every action is logged |
| **Applications** | review documents, then **Approve** (creates the driver and their QR ID), **Request documents** or **Reject** (reason required) |
| **Drivers** | search; update licence and franchise expiry; **Suspend** or **Reactivate**. A suspension takes effect at once, including QR verification |
| **Trips & Bookings** | search by reference, plate or status; cancel a stuck trip (city admin) |
| **Reports** | bookings, drivers, SOS, complaints by date range. **CSV** download or **Print / PDF** |
| **Ratings & Reports** | hide abusive ratings; handle passenger complaints |
| **Users / Settings / Audit** | (city admin) staff accounts and roles; city settings such as timeouts, fare guide, operating hours and emergency number; the audit log |

The red bar at the top appears whenever an SOS is open. Do not ignore it.

## Public verification (`/verify/...`)

Scan the QR code on a driver's ID. The page shows the driver's **current** status from LazeePH's records.
A screenshot of this page is not proof, so always scan the code yourself.
