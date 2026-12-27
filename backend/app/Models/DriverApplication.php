<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class DriverApplication extends Model
{
    use InDomain;
    protected const DOMAIN = 'rides';
    use BelongsToCity;

    protected $guarded = ['id'];
    protected $hidden = ['photo_path', 'vehicle_photo_path', 'documents'];
    protected $casts = [
        'license_no' => \App\Casts\Sealed::class, 'license_expiry' => 'date', 'franchise_expiry' => 'date', 'reviewed_at' => 'datetime', 'documents' => 'array',
    ];

    public function barangay() { return $this->belongsTo(Barangay::class); }
    public function reviewer() { return $this->belongsTo(User::class, 'reviewer_id'); }
    public function driver() { return $this->hasOne(Driver::class, 'application_id'); }
}
