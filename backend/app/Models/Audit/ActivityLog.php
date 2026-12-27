<?php

namespace App\Models\Audit;

use Illuminate\Database\Eloquent\Model;

class ActivityLog extends Model
{
    protected $connection = 'audit';
    protected $table = 'activity_logs';
    public $timestamps = false;
    protected $guarded = ['id'];
    protected $casts = ['created_at' => 'datetime', 'meta' => 'array'];
}
