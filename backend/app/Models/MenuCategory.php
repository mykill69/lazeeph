<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class MenuCategory extends Model
{
    use InDomain;
    protected const DOMAIN = 'food';
    public $timestamps = false;
    protected $guarded = ['id'];
}
