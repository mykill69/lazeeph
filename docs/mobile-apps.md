# LazeePH on Google Play and the App Store

The same React code becomes two store apps through Capacitor:

| App | For | Bundle id | Build folders |
|---|---|---|---|
| **LazeePH** | passengers: rides, Kaon, Pabakal, Padala | `ph.klik.app` | `web/android`, `web/ios` |
| **LazeePH Partner** | tricycle drivers, delivery riders, stores | `ph.klik.partner` | `web/android-partner`, `web/ios-partner` |

The city admin console is not in either app; it stays on the website.

## What was changed so Apple will accept it

| Apple rule | What LazeePH does |
|---|---|
| 4.8: an app with Google sign-in must also offer Sign in with Apple | "Sign in with Apple" button on iPhone, verified on the server (`POST /auth/apple`) |
| 5.1.1(v): accounts made in the app must be deletable in the app | "Delete account" in every app (passenger Account, driver and rider menus, store Settings) |
| 4.2: not just a website in a wrapper | native push (FCM/APNs), native GPS, splash and status bar |
| 2.1: reviewers must be able to sign in | `TRIKE_REVIEW_PHONE` + `TRIKE_REVIEW_CODE`: a fixed code, no SMS sent |
| 3.1.1: in-app purchase | not needed: rides and orders are paid in cash to a real person (physical services) |
| 5.1.1: usage strings | location, camera and photos explained in `Info.plist` |

Google Play asks for the same account deletion, plus a web page where people can request it. Use the support page or `mailto:` of the city office.

## Build

```bash
cd web
# 1. Set VITE_API_BASE in .env.native and .env.partner to the live server, plus the OAuth ids.
npm run app:sync        # LazeePH:         builds dist-native, copies it into android/ and ios/
npm run partner:sync    # LazeePH Partner: builds dist-partner, copies it into android-partner/ and ios-partner/
npx cap open android    # Android Studio -> Build -> Generate Signed App Bundle (.aab)
```

For the Partner app, prefix the `cap` command with `cross-env KLIK_APP=partner`.

`app:sync` and `partner:sync` also switch plain http **off** (https only). `npm run local:android` / `local:partner` build a
test app for the laptop (XAMPP, plain http) and switch it **on**: never upload or commit after one of those. To reset by
hand: `node scripts/cleartext.mjs off android` and `node scripts/cleartext.mjs off android-partner`.

**iPhone builds need a Mac** with Xcode. If you don't have one, use a cloud Mac: Codemagic (free tier), or GitHub Actions `macos` runners.
- On Windows, `cap add ios` stops at a symlink step. Run `npx cap sync ios` on the Mac to finish it.
- In Xcode, turn on the *Push Notifications* and *Sign in with Apple* capabilities. `App.entitlements` is already linked.

## Accounts and keys you need

| What | Where | Cost |
|---|---|---|
| Google Play developer account | play.google.com/console | US$25 once |
| Apple Developer Program | developer.apple.com | US$99 a year |
| Firebase project (push for both platforms) | console.firebase.google.com | free |
| Google OAuth clients: Web, Android and iOS | Google Cloud Console | free |

Where each key goes:
- **Firebase:**
  - Put `google-services.json` in `android/app/` and `android-partner/app/`. Keep these files out of version control.
  - Upload the APNs key (.p8) to Firebase.
  - The service-account JSON goes on the server. Set `FCM_CREDENTIALS` to its path, outside the web root.
- **Server `.env`:**
  - `GOOGLE_APP_CLIENT_IDS`: the Android and iOS client ids;
  - `APPLE_CLIENT_IDS=ph.klik.app,ph.klik.partner`.
- **`.env.native` / `.env.partner`:**
  - `VITE_GOOGLE_WEB_CLIENT_ID`: the Web client id; this is the token audience the server checks;
  - `VITE_GOOGLE_IOS_CLIENT_ID`.
