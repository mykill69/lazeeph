<?php

namespace App\Console\Commands;

use App\Models\Driver;
use App\Models\DriverApplication;
use App\Models\PasugoOrder;
use App\Models\Prescription;
use App\Models\Rider;
use App\Support\SecureFile;
use Illuminate\Console\Command;

/** One-off: encrypt private documents saved before encryption existed (see App\Support\SecureFile). Safe to run twice. */
class EncryptFiles extends Command
{
    protected $signature = 'files:encrypt';
    protected $description = 'Encrypt rider and driver documents, receipts and photos saved before encryption';

    public function handle(): int
    {
        $n = 0;
        $one = function ($model, string $col) use (&$n) {
            $p = $model->{$col};
            if (! $p || str_ends_with($p, '.enc')) return;
            $new = SecureFile::encryptExisting($p);
            if ($new !== $p) { $model->forceFill([$col => $new])->saveQuietly(); $n++; }
        };
        Rider::query()->each(fn ($r) => [$one($r, 'id_photo_path'), $one($r, 'selfie_path'), $one($r, 'or_photo_path'), $one($r, 'cr_photo_path')]);
        PasugoOrder::query()->where(fn ($q) => $q->whereNotNull('receipt_path')->orWhereNotNull('pickup_photo_path'))
            ->each(fn ($o) => [$one($o, 'receipt_path'), $one($o, 'pickup_photo_path')]);
        Prescription::query()->each(fn ($p) => $one($p, 'path'));
        // A driver's photo may be the same file as their application photo: encrypt once, point both at it.
        $moved = [];
        DriverApplication::query()->each(function ($a) use (&$n, &$moved, $one) {
            foreach (['photo_path', 'vehicle_photo_path'] as $c) {
                $old = $a->{$c};
                $one($a, $c);
                if ($old && $a->{$c} !== $old) $moved[$old] = $a->{$c};
            }
            $docs = $a->documents ?? [];
            foreach ($docs as $i => $d) {
                if (! empty($d['path']) && ! str_ends_with($d['path'], '.enc')) { $docs[$i]['path'] = SecureFile::encryptExisting($d['path']); $n++; }
            }
            if ($docs !== ($a->documents ?? [])) $a->forceFill(['documents' => $docs])->saveQuietly();
        });
        Driver::query()->whereNotNull('photo_path')->each(function ($d) use ($moved, $one) {
            if (isset($moved[$d->photo_path])) $d->forceFill(['photo_path' => $moved[$d->photo_path]])->saveQuietly();
            else $one($d, 'photo_path');
        });
        \App\Models\Vehicle::query()->whereNotNull('photo_path')->each(function ($v) use ($moved, $one) {
            if (isset($moved[$v->photo_path])) $v->forceFill(['photo_path' => $moved[$v->photo_path]])->saveQuietly();
            else $one($v, 'photo_path');
        });
        $this->info("Encrypted {$n} file(s).");
        return self::SUCCESS;
    }
}
