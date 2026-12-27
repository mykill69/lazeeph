<?php

namespace App\Models\Audit;

use Illuminate\Database\Eloquent\Model;

class SecurityEvent extends Model
{
    protected $connection = 'audit';
    protected $table = 'security_events';
    public $timestamps = false;
    protected $guarded = ['id'];
    protected $casts = ['created_at' => 'datetime', 'meta' => 'array'];
}
