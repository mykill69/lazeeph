<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'mailgun' => [
        'domain' => env('MAILGUN_DOMAIN'),
        'secret' => env('MAILGUN_SECRET'),
        'endpoint' => env('MAILGUN_ENDPOINT', 'api.mailgun.net'),
        'scheme' => 'https',
    ],

    'postmark' => [
        'token' => env('POSTMARK_TOKEN'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    // "Continue with Google" for passengers. A Web client ID from Google Cloud Console; empty hides the button.
    // Google sign-in: the web client id (browser button), plus the Android and iOS client ids of the store apps.
    'google' => ['client_id' => env('GOOGLE_CLIENT_ID'), 'client_ids' => env('GOOGLE_APP_CLIENT_IDS')],
    // Sign in with Apple: the iOS bundle id (e.g. ph.klik.app), and a Services ID if used on the web. Comma separated.
    'apple' => ['client_ids' => env('APPLE_CLIENT_IDS')],
    // Continue with Facebook (passengers). Both from developers.facebook.com > your app > Settings > Basic. Empty = off.
    'facebook' => ['app_id' => env('FACEBOOK_APP_ID'), 'app_secret' => env('FACEBOOK_APP_SECRET')],
    // Native push for the store apps (Firebase Cloud Messaging reaches Android and, through APNs, iPhone).
    'fcm' => ['project_id' => env('FCM_PROJECT_ID'), 'credentials' => env('FCM_CREDENTIALS')],

];
