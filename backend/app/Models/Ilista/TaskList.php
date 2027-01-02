<?php

namespace App\Models\Ilista;

use App\Models\InDomain;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

/** A shopping list or a checklist. "List" is a PHP keyword, hence TaskList. */
class TaskList extends Model
{
    use InDomain, SoftDeletes;

    protected const DOMAIN = 'ilista';
    protected $table = 'ilista_lists';
    protected $guarded = ['id', 'user_id'];
    protected $casts = ['store' => 'array', 'buy_at' => 'datetime', 'used_at' => 'datetime', 'archived_at' => 'datetime'];

    public function items() { return $this->hasMany(ListItem::class, 'list_id')->orderBy('position')->orderBy('id'); }
}
