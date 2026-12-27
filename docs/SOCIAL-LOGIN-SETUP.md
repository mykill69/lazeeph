# Sign-in with Google and Facebook: what's built and how to switch it on

Both are **built and tested, but off**. They switch on by themselves once the keys below are filled in.

How sign-in works for passengers:

1. They tap **Continue with Facebook** or **Continue with Google**, or type their mobile number.
2. **The first time on a phone**, they verify their mobile number with **one** OTP text (Resend is there if it doesn't arrive). Every account must have a verified number, because riders and drivers need to reach the customer.
3. After that, the app offers **fingerprint or face unlock**, so they don't need another text on that phone. A new phone needs one OTP again.
4. **Email**:
   - A Google or Apple email counts as confirmed at once, because Google and Apple already confirmed it.
   - A Facebook email, or one the passenger types in, is confirmed by a **link LazeePH emails them**. The link is signed and works for 24 hours.

---

## Google: pending

The code is done. Steps for later, when you are ready:

1. Go to https://console.cloud.google.com and create a project.
2. Open **APIs & Services → OAuth consent screen**. Choose *External*, fill in the app name, support email and privacy policy URL, and publish it.
3. Open **Credentials → Create credentials → OAuth client ID** and create:
   - a **Web application** client. Its client ID goes in `GOOGLE_CLIENT_ID` (backend `.env`) and `VITE_GOOGLE_WEB_CLIENT_ID` (web build);
   - an **Android** client for `ph.klik.app`, with your release keystore's SHA-1 (`keytool -list -v -keystore <your keystore>`). Its client ID goes in `GOOGLE_APP_CLIENT_IDS`.
4. Rebuild the web app and the APK.

This does **not** need a paid Google Workspace account. A free Google account can create an OAuth client.

## Facebook: switch-on steps

1. Go to https://developers.facebook.com → **My Apps → Create app**. Choose *Consumer*, or *Authenticate and request data from users with Facebook Login*.
2. In **Settings → Basic**:
   - copy the **App ID** and **App Secret**. Keep the secret private, like a password;
   - add the **Privacy Policy URL** and the **User data deletion** URL. Use your LazeePH privacy page; the app already lets people delete their account.
3. In **Settings → Advanced**, copy the **Client Token**.
4. Add the **Android** platform:
   - package name `ph.klik.app`, class name `ph.klik.app.MainActivity`;
   - key hash from your release keystore: `keytool -exportcert -alias <alias> -keystore <keystore> | openssl sha1 -binary | openssl base64`.
5. In **Use cases → Facebook Login**, keep the permissions `public_profile` and `email`.
6. Put the keys in place:
   - backend `.env`: `FACEBOOK_APP_ID=...` and `FACEBOOK_APP_SECRET=...`;
   - web build (`web/.env.production`): `VITE_FACEBOOK_APP_ID=...` and `VITE_FACEBOOK_CLIENT_TOKEN=...`;
   - `web/android/app/src/main/res/values/strings.xml`: add
     ```xml
     <string name="facebook_app_id">YOUR_APP_ID</string>
     <string name="facebook_client_token">YOUR_CLIENT_TOKEN</string>
     ```
   - `web/android/app/src/main/AndroidManifest.xml`, inside `<application>`: add
     ```xml
     <meta-data android:name="com.facebook.sdk.ApplicationId" android:value="@string/facebook_app_id"/>
     <meta-data android:name="com.facebook.sdk.ClientToken" android:value="@string/facebook_client_token"/>
     ```
7. Switch the Facebook app from *Development* to *Live*. Until then, only people added as testers in the Facebook app can use it.
8. Rebuild the web app and the passenger APK.

**How LazeePH checks a Facebook sign-in:** the server asks Facebook whether the token is valid and was made for **LazeePH's** app ID. A token made for another app is refused. The server reads the person's ID and name with an `appsecret_proof`, so a stolen token alone is not enough.

Facebook on iPhone uses "Limited Login", which needs one more server check. It is not built yet; the Facebook button shows only on Android.

## Email links

The links need an email sending service. Set it up in the backend `.env`:

```
MAIL_MAILER=smtp
MAIL_HOST=smtp-relay.brevo.com     # Brevo: 300 free emails a day
MAIL_PORT=587
MAIL_USERNAME=...                  # from Brevo → SMTP & API
MAIL_PASSWORD=...
MAIL_ENCRYPTION=tls
MAIL_FROM_ADDRESS=no-reply@<your domain>
MAIL_FROM_NAME=LazeePH
```

On the laptop, `MAIL_MAILER=log` writes the emails into `backend/storage/logs/laravel.log` instead of sending them. Open that file to copy a link while testing.

`APP_URL` must be the real address people open (for example `https://klik.example.ph/klik`). The link is signed for that exact address.
