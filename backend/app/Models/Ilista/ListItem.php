<?php

namespace App\Models\Ilista;

use App\Models\InDomain;
use Illuminate\Database\Eloquent\Model;

class ListItem extends Model
{
    use InDomain;

    protected const DOMAIN = 'ilista';
    protected $table = 'ilista_list_items';
    protected $guarded = ['id', 'list_id'];
    protected $casts = ['qty' => 'decimal:2', 'price' => 'decimal:2', 'done' => 'boolean', 'position' => 'integer'];
    protected $touches = ['list'];

    public function list() { return $this->belongsTo(TaskList::class, 'list_id'); }
}
