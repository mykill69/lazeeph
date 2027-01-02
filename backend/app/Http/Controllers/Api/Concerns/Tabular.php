<?php

namespace App\Http\Controllers\Api\Concerns;

use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Http\Request;

/**
 * Server side of the console's data table (web/src/pages/admin/DataTable.tsx): rows per page, sorting by a column
 * and a search, from the query string (per_page, sort, dir, q). Only the sort keys listed by the endpoint are
 * accepted, so nothing from the browser ever becomes a column name in SQL.
 */
trait Tabular
{
    /**
     * @param array<string, string|\Closure> $sorts key => column, or fn ($query, 'asc'|'desc')
     * @param \Closure|null $search fn ($query, string $q, string $like): applied when q is given
     */
    protected function tablePage(Request $request, $query, array $sorts = [], ?\Closure $search = null, int $default = 25): LengthAwarePaginator
    {
        $d = $request->validate(['per_page' => 'nullable|integer|in:10,25,50,100', 'sort' => 'nullable|string|max:30',
            'dir' => 'nullable|in:asc,desc', 'q' => 'nullable|string|max:80']);
        $q = trim((string) ($d['q'] ?? ''));
        if ($search && $q !== '') $search($query, $q, '%'.addcslashes($q, '%_\\').'%');
        $key = $d['sort'] ?? null;
        if ($key && isset($sorts[$key])) {
            $dir = $d['dir'] ?? 'desc';
            $query->reorder();
            $sorts[$key] instanceof \Closure ? $sorts[$key]($query, $dir) : $query->orderBy($sorts[$key], $dir);
            // A stable order between pages. Qualified only when joined: a union read under an alias has no real table name.
            $m = $query->getModel();
            $query->orderBy($query->getQuery()->joins ? $m->getQualifiedKeyName() : $m->getKeyName(), 'desc');
        }
        return $query->paginate($d['per_page'] ?? $default)->withQueryString();
    }
}
