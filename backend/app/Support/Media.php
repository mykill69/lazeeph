<?php

namespace App\Support;

use Illuminate\Contracts\Filesystem\Filesystem;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Public photos (menu items, stall photos, store covers, ad images).
 *
 * Every photo goes through here, so the storage can be swapped without touching the features:
 * MEDIA_DISK=local (default, storage/app/media) today; later a Google Drive disk, by adding a "google" disk
 * to config/filesystems.php (e.g. a Flysystem Google Drive adapter) and setting MEDIA_DISK=google.
 * Files keep random names and are always served through /api/v1/media/{file}, so app links never change.
 *
 * Private documents (driver and rider IDs, selfies, receipts) do NOT use this; they stay on the private local disk.
 */
class Media
{
    public static function disk(): Filesystem
    {
        return Storage::disk(config('trike.media.disk', 'local'));
    }

    /** Store an upload and return its path ("media/<random>.<ext>"); removes the photo it replaces. */
    public static function put(UploadedFile $file, ?string $replaces = null): string
    {
        $ext = strtolower($file->extension());
        $name = Str::random(32).'.'.$ext;
        // Public photos: re-save JPEGs so hidden details (EXIF: GPS position of a home kitchen, phone model) are dropped.
        $clean = in_array($ext, ['jpg', 'jpeg'], true) && function_exists('imagecreatefromstring') ? self::withoutExif($file) : null;
        $clean !== null ? static::disk()->put('media/'.$name, $clean) : static::disk()->putFileAs('media', $file, $name);
        static::delete($replaces);
        return 'media/'.$name;
    }

    public static function delete(?string $path): void
    {
        if ($path) static::disk()->delete($path);
    }

    /** The JPEG re-encoded without metadata, upright (EXIF orientation applied), or null if it can't be read. */
    private static function withoutExif(UploadedFile $file): ?string
    {
        $bytes = @file_get_contents($file->getRealPath());
        $img = $bytes !== false ? @imagecreatefromstring($bytes) : false;
        if (! $img) return null;
        $o = function_exists('exif_read_data') ? (@exif_read_data($file->getRealPath())['Orientation'] ?? 1) : 1;
        $turn = [3 => 180, 6 => -90, 8 => 90][$o] ?? 0;
        if ($turn && ($r = imagerotate($img, $turn, 0))) { imagedestroy($img); $img = $r; }
        ob_start(); imagejpeg($img, null, 88); imagedestroy($img);
        return ob_get_clean() ?: null;
    }

    public static function url(?string $path): ?string
    {
        return $path ? url('api/v1/media/'.basename($path)) : null;
    }

    /** Serve a photo by its file name (random names only: nothing can be listed or guessed). */
    public static function response(string $file)
    {
        if (! preg_match('/^[A-Za-z0-9]{32}\.(jpg|jpeg|png|webp)$/', $file)) abort(404);
        $path = 'media/'.$file;
        $disk = static::disk();
        if (! $disk->exists($path)) abort(404);
        $headers = ['Cache-Control' => 'public, max-age=86400', 'X-Content-Type-Options' => 'nosniff'];
        if (config('trike.media.disk', 'local') === 'local') return response()->file(Storage::disk('local')->path($path), $headers);
        $type = ['jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp'][pathinfo($file, PATHINFO_EXTENSION)];
        return response($disk->get($path), 200, $headers + ['Content-Type' => $type]);
    }
}
