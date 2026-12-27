<?php

namespace App\Models\Audit;

use Illuminate\Database\Eloquent\Model;

class SosLog extends Model
{
    protected $connection = 'audit';
    protected $table = 'sos_logs';
    public $timestamps = false;
    protected $guarded = ['id'];
    protected $casts = ['created_at' => 'datetime', 'meta' => 'array'];
}
