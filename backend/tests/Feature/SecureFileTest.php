<?php

namespace Tests\Feature;

use App\Support\SecureFile;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** Private documents are unreadable on disk and open only through the server. */
class SecureFileTest extends TestCase
{
    public function test_documents_are_encrypted_on_disk_and_open_only_through_the_server(): void
    {
        Storage::fake('local');
        $file = UploadedFile::fake()->image('licence.jpg', 400, 300);
        $original = file_get_contents($file->getRealPath());

        $path = SecureFile::put($file, 'riders');
        $onDisk = Storage::disk('local')->get($path);
        $this->assertStringEndsWith('.enc', $path);
        $this->assertStringNotContainsString(substr($original, 0, 4), $onDisk, 'no JPEG bytes on disk');
        $this->assertSame($original, SecureFile::read($path));

        $res = SecureFile::response($path);
        $this->assertSame('image/jpeg', $res->headers->get('Content-Type'));
        $this->assertStringContainsString('no-store', $res->headers->get('Cache-Control'));

        // A file saved before encryption is converted in place.
        Storage::disk('local')->put('riders/old.jpg', $original);
        $new = SecureFile::encryptExisting('riders/old.jpg');
        $this->assertFalse(Storage::disk('local')->exists('riders/old.jpg'));
        $this->assertSame($original, SecureFile::read($new));
    }
}
