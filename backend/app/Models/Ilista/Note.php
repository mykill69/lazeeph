<?php

namespace App\Models\Ilista;

use App\Models\InDomain;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

class Note extends Model
{
    use InDomain, SoftDeletes;

    protected const DOMAIN = 'ilista';
    protected $table = 'ilista_notes';
    protected $guarded = ['id', 'user_id'];
    protected $casts = ['pinned' => 'boolean'];
}
