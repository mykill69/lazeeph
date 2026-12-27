<?php

namespace App\Services;

use App\Models\PushSubscription;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Standard Web Push (works with Chrome/Android, Firefox, Edge, and Safari/iOS 16.4+ home-screen apps).
 * Payload encryption: RFC 8291 (aes128gcm). Server identification: RFC 8292 (VAPID, ES256).
 * Uses PHP's OpenSSL only, so it needs no ext-gmp and no extra packages.
 */
class WebPush
{
    private const SPKI_P256_PREFIX = '3059301306072a8648ce3d020106082a8648ce3d030107034200';

    /** @return array{public: string, private: string} base64url raw keys (65-byte public, 32-byte private) */
    public static function generateVapidKeys(): array
    {
        $key = self::newEcKey();
        $d = openssl_pkey_get_details($key)['ec'];
        return [
            'public' => self::b64u("\x04".self::pad($d['x']).self::pad($d['y'])),
            'private' => self::b64u(self::pad($d['d'])),
        ];
    }

    public static function configured(): bool
    {
        return (bool) config('trike.push.vapid.public') && (bool) config('trike.push.vapid.private');
    }

    /**
     * Send one message. Returns the push service's HTTP status.
     * 404/410 mean the subscription is gone and should be deleted by the caller.
     */
    public function send(PushSubscription $sub, array $payload, int $ttl = 3600, string $urgency = 'high'): int
    {
        $json = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $body = $this->encrypt($json, self::unb64u($sub->p256dh), self::unb64u($sub->auth));

        $response = Http::timeout(8)
            ->withHeaders([
                'Authorization' => $this->vapidHeader($sub->endpoint),
                'TTL' => (string) $ttl,
                'Urgency' => $urgency,
                'Content-Encoding' => 'aes128gcm',
            ])
            ->withBody($body, 'application/octet-stream')
            ->post($sub->endpoint);

        return $response->status();
    }

    /** RFC 8291 single-record aes128gcm content coding. */
    public function encrypt(string $plaintext, string $uaPublic, string $authSecret): string
    {
        if (strlen($uaPublic) !== 65 || $uaPublic[0] !== "\x04" || strlen($authSecret) !== 16) {
            throw new RuntimeException('Invalid push subscription keys');
        }
        if (strlen($plaintext) > 3800) {
            throw new RuntimeException('Push payload too large');
        }
        $local = self::newEcKey();
        $ld = openssl_pkey_get_details($local)['ec'];
        $asPublic = "\x04".self::pad($ld['x']).self::pad($ld['y']);

        $peer = openssl_pkey_get_public(self::spkiPem($uaPublic));
        $shared = openssl_pkey_derive($peer, $local, 32);
        if ($shared === false) throw new RuntimeException('ECDH failed: '.openssl_error_string());

        $ikm = hash_hkdf('sha256', $shared, 32, "WebPush: info\0".$uaPublic.$asPublic, $authSecret);
        $salt = random_bytes(16);
        $cek = hash_hkdf('sha256', $ikm, 16, "Content-Encoding: aes128gcm\0", $salt);
        $nonce = hash_hkdf('sha256', $ikm, 12, "Content-Encoding: nonce\0", $salt);

        $tag = '';
        $cipher = openssl_encrypt($plaintext."\x02", 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag, '', 16);
        if ($cipher === false) throw new RuntimeException('Encryption failed');

        return $salt.pack('N', 4096).chr(65).$asPublic.$cipher.$tag;
    }

    /** RFC 8292: "vapid t=<ES256 JWT>, k=<public key>". */
    public function vapidHeader(string $endpoint): string
    {
        $parts = parse_url($endpoint);
        $aud = $parts['scheme'].'://'.$parts['host'].(isset($parts['port']) ? ':'.$parts['port'] : '');
        $header = self::b64u(json_encode(['typ' => 'JWT', 'alg' => 'ES256']));
        $claims = self::b64u(json_encode([
            'aud' => $aud,
            'exp' => time() + 12 * 3600,
            'sub' => config('trike.push.vapid.subject'),
        ], JSON_UNESCAPED_SLASHES));
        $input = $header.'.'.$claims;

        $public = self::unb64u(config('trike.push.vapid.public'));
        $private = self::unb64u(config('trike.push.vapid.private'));
        if (! openssl_sign($input, $der, self::sec1Pem($private, $public), OPENSSL_ALGO_SHA256)) {
            throw new RuntimeException('VAPID signing failed: '.openssl_error_string());
        }
        return 'vapid t='.$input.'.'.self::b64u(self::derToRaw($der)).', k='.config('trike.push.vapid.public');
    }

    // ---------- helpers ----------

    private static function newEcKey()
    {
        $key = openssl_pkey_new([
            'curve_name' => 'prime256v1',
            'private_key_type' => OPENSSL_KEYTYPE_EC,
            'config' => resource_path('openssl/openssl.cnf'),
        ]);
        if (! $key) throw new RuntimeException('Cannot create EC key: '.openssl_error_string());
        return $key;
    }

    private static function spkiPem(string $rawPublic): string
    {
        return "-----BEGIN PUBLIC KEY-----\n"
            .chunk_split(base64_encode(hex2bin(self::SPKI_P256_PREFIX).$rawPublic), 64, "\n")
            ."-----END PUBLIC KEY-----\n";
    }

    /** SEC1 ECPrivateKey DER for P-256, wrapped as PEM. */
    private static function sec1Pem(string $d, string $rawPublic): string
    {
        $der = "\x30\x77\x02\x01\x01\x04\x20".self::pad($d)
            ."\xa0\x0a\x06\x08\x2a\x86\x48\xce\x3d\x03\x01\x07"
            ."\xa1\x44\x03\x42\x00".$rawPublic;
        return "-----BEGIN EC PRIVATE KEY-----\n".chunk_split(base64_encode($der), 64, "\n")."-----END EC PRIVATE KEY-----\n";
    }

    /** ECDSA DER SEQUENCE{INTEGER r, INTEGER s} to the 64-byte r||s form JWS needs. */
    private static function derToRaw(string $der): string
    {
        $pos = 2;
        if (ord($der[1]) & 0x80) $pos += ord($der[1]) & 0x7f; // long-form length (not expected for P-256)
        $out = '';
        for ($i = 0; $i < 2; $i++) {
            $len = ord($der[$pos + 1]);
            $int = ltrim(substr($der, $pos + 2, $len), "\x00");
            $out .= self::pad($int);
            $pos += 2 + $len;
        }
        return $out;
    }

    private static function pad(string $bin, int $len = 32): string
    {
        return str_pad($bin, $len, "\x00", STR_PAD_LEFT);
    }

    public static function b64u(string $bin): string
    {
        return rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
    }

    public static function unb64u(string $s): string
    {
        return base64_decode(strtr($s, '-_', '+/').str_repeat('=', (4 - strlen($s) % 4) % 4));
    }
}
