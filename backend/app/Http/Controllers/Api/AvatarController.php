<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Support\Audit;
use App\Support\SecureFile;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Validation\ValidationException;

/**
 * The signed-in user's own profile picture. Saved encrypted (SecureFile) after re-encoding to a 512 px JPEG,
 * so the original file, its camera data and any GPS location are never kept. Only its owner can load it.
 */
class AvatarController extends Controller
{
    private const SIZE = 512;

    public function show(Request $request)
    {
        // Private to the owner; the app adds ?v=<avatar> (changes with every upload) so a new photo is fetched again.
        return SecureFile::response($request->user()->avatar_path, 'private, max-age=86400');
    }

    public function store(Request $request)
    {
        $request->validate(['photo' => 'required|file|image|mimes:jpeg,png,webp|max:8192|dimensions:min_width=64,min_height=64,max_width=6000,max_height=6000'],
            ['photo.image' => 'Choose a photo (JPG, PNG or WebP).', 'photo.max' => 'That photo is too big. Pick one under 8 MB.']);
        $user = $request->user();
        $jpeg = $this->squareJpeg($request->file('photo'));

        $tmp = tempnam(sys_get_temp_dir(), 'av');
        file_put_contents($tmp, $jpeg);
        try {
            $path = SecureFile::put(new UploadedFile($tmp, 'avatar.jpg', 'image/jpeg', null, true), 'avatars');
        } finally {
            @unlink($tmp);
        }
        $old = $user->avatar_path;
        $user->forceFill(['avatar_path' => $path, 'avatar_at' => now()])->save();
        SecureFile::delete($old);
        Audit::log('profile.avatar', $user, ['action' => 'set']);
        return app(AuthController::class)->userPayload($user->fresh());
    }

    public function destroy(Request $request)
    {
        $user = $request->user();
        SecureFile::delete($user->avatar_path);
        $user->forceFill(['avatar_path' => null, 'avatar_at' => null])->save();
        Audit::log('profile.avatar', $user, ['action' => 'removed']);
        return app(AuthController::class)->userPayload($user->fresh());
    }

    /** Centre-crop to a square, scale to SIZE, re-encode as JPEG (drops EXIF/GPS). Fails cleanly on a broken image. */
    private function squareJpeg(UploadedFile $file): string
    {
        $src = @imagecreatefromstring((string) file_get_contents($file->getRealPath()));
        if (! $src) throw ValidationException::withMessages(['photo' => 'That photo could not be read. Try another one.']);
        // Phone photos carry their rotation in EXIF; apply it before the metadata is dropped.
        if (function_exists('exif_read_data') && in_array($file->getMimeType(), ['image/jpeg'], true)) {
            $o = (int) (@exif_read_data($file->getRealPath())['Orientation'] ?? 1);
            $turn = [3 => 180, 6 => -90, 8 => 90][$o] ?? 0;
            if ($turn) { $r = imagerotate($src, $turn, 0); imagedestroy($src); $src = $r; }
        }
        $w = imagesx($src); $h = imagesy($src); $side = min($w, $h);
        $dst = imagecreatetruecolor(self::SIZE, self::SIZE);
        imagefill($dst, 0, 0, imagecolorallocate($dst, 255, 255, 255)); // transparent PNGs get a white background
        imagecopyresampled($dst, $src, 0, 0, intdiv($w - $side, 2), intdiv($h - $side, 2), self::SIZE, self::SIZE, $side, $side);
        ob_start(); imagejpeg($dst, null, 85); $out = (string) ob_get_clean();
        imagedestroy($src); imagedestroy($dst);
        return $out;
    }
}
