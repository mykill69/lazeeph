<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** One live face check (see face-service/face_service.py). The embedding is encrypted and never sent to the apps. */
class FaceCheck extends Model
{
    protected $guarded = ['id'];
    protected $hidden = ['embedding'];
    protected $casts = ['steps' => 'array', 'reasons' => 'array', 'device' => 'array', 'embedding' => 'encrypted:array',
        'match_score' => 'float', 'real_score' => 'float', 'expires_at' => 'datetime', 'completed_at' => 'datetime'];
}
