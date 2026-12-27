<?php

namespace App\Models;

use App\Support\Media;
use Illuminate\Database\Eloquent\Model;

/** A photo of a store or stall (front, counter, dining area), shown on its Kaon page. */
class MerchantPhoto extends Model
{
    use InDomain;
    protected const DOMAIN = 'food';
    protected $guarded = ['id'];

    public function view(): array
    {
        return ['id' => $this->id, 'url' => Media::url($this->path), 'caption' => $this->caption];
    }
}
