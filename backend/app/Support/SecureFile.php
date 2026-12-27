<?php

namespace App\Support;

use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Private documents (driver and rider IDs, licences, OR/CR, selfies, receipts, parcel photos, prescriptions).
 *
 * Saved encrypted (AES-256 with the app key, APP_KEY in .env): a copied disk or backup shows only scrambled
 * bytes. Only this server, with its key, can open them, and only for a signed-in reviewer (each view is
 * audited by the caller). Losing APP_KEY means losing these files: back up .env separately and safely.
 * Files saved before encryption (no ".enc") are still served; `php artisan files:encrypt` converts them.
 */
class SecureFile
{
    private const DISK = 'local';

    /** Encrypt an upload and save it under $dir; returns the stored path ("<dir>/<random>.enc"). */
    public static function put(UploadedFile $file, string $dir): string
    {
        $path = $dir.'/'.Str::random(40).'.enc';
        Storage::disk(self::DISK)->put($path, Crypt::encryptString(base64_encode((string) file_get_contents($file->getRealPath()))));
        return $path;
    }

    public static function exists(?string $path): bool
    {
        return $path !== null && $path !== '' && Storage::disk(self::DISK)->exists($path);
    }

    public static function delete(?string $path): void
    {
        if ($path) Storage::disk(self::DISK)->delete($path);
    }

    /** The original bytes (decrypted). */
    public static function read(string $path): string
    {
        $raw = Storage::disk(self::DISK)->get($path);
        return str_ends_with($path, '.enc') ? base64_decode(Crypt::decryptString($raw)) : $raw;
    }

    /** Send the file to a reviewer, never cached by the browser or a proxy. 404 when missing. */
    public static function response(?string $path, string $cache = 'private, no-store')
    {
        if (! self::exists($path)) abort(404);
        $bytes = self::read($path);
        $type = (new \finfo(FILEINFO_MIME_TYPE))->buffer($bytes) ?: 'application/octet-stream';
        // Only show images and PDFs inline; anything else downloads, so a planted HTML file can't run.
        $inline = str_starts_with($type, 'image/') || $type === 'application/pdf';
        return response($bytes, 200, ['Content-Type' => $inline ? $type : 'application/octet-stream', 'Cache-Control' => $cache,
            'X-Content-Type-Options' => 'nosniff', 'Content-Disposition' => $inline ? 'inline' : 'attachment']);
    }

    /** Encrypt one file saved before encryption existed; returns the new path (unchanged when already encrypted). */
    public static function encryptExisting(string $path): string
    {
        if (str_ends_with($path, '.enc') || ! self::exists($path)) return $path;
        $new = preg_replace('/\.[A-Za-z0-9]+$/', '', $path).'.enc';
        Storage::disk(self::DISK)->put($new, Crypt::encryptString(base64_encode(Storage::disk(self::DISK)->get($path))));
        Storage::disk(self::DISK)->delete($path);
        return $new;
    }
}
