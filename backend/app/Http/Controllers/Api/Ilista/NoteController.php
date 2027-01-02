<?php

namespace App\Http\Controllers\Api\Ilista;

use App\Models\Ilista\Note;
use App\Models\Ilista\Task;
use App\Models\Ilista\TaskList;
use Illuminate\Http\Request;

/** Quick notes: a title and some text, pinned ones first. */
class NoteController extends Base
{
    public function index(Request $r)
    {
        $d = $r->validate(['q' => ['nullable', 'string', 'max:80']]);
        $tz = $this->prefs($r)->tz;
        $notes = Note::where('user_id', $r->user()->id)
            ->when($d['q'] ?? null, fn ($q, $s) => $q->where(fn ($w) => $w->where('title', 'like', '%'.addcslashes($s, '%_\\').'%')->orWhere('body', 'like', '%'.addcslashes($s, '%_\\').'%')))
            ->orderByDesc('pinned')->latest('updated_at')->limit(200)->get();
        return ['notes' => $notes->map(fn ($n) => $this->view($n, $tz))];
    }

    public function store(Request $r)
    {
        $this->cap($r, Note::class, 'notes');
        $n = new Note($this->validated($r));
        $n->user_id = $r->user()->id;
        $n->save();
        return response(['note' => $this->view($n, $this->prefs($r)->tz)], 201);
    }

    public function update(Request $r, $id)
    {
        $n = $this->own($r, Note::class, $id);
        $n->fill($this->validated($r, true))->save();
        return ['note' => $this->view($n, $this->prefs($r)->tz)];
    }

    public function destroy(Request $r, $id)
    {
        $this->own($r, Note::class, $id)->delete();
        return response()->noContent();
    }

    private function validated(Request $r, bool $edit = false): array
    {
        $d = $r->validate([
            'title' => ['sometimes', 'nullable', 'string', 'max:120'], 'body' => ['sometimes', 'nullable', 'string', 'max:10000'],
            'pinned' => ['sometimes', 'boolean'], 'task_id' => ['sometimes', 'nullable', 'integer'], 'list_id' => ['sometimes', 'nullable', 'integer'],
        ]);
        if (! $edit && blank($d['title'] ?? null) && blank($d['body'] ?? null)) abort(422, 'Write something first.');
        if (! empty($d['task_id'])) $this->own($r, Task::class, $d['task_id']);
        if (! empty($d['list_id'])) $this->own($r, TaskList::class, $d['list_id']);
        return $d;
    }

    private function view(Note $n, string $tz): array
    {
        return ['id' => $n->id, 'title' => $n->title, 'body' => $n->body, 'pinned' => $n->pinned, 'task_id' => $n->task_id, 'list_id' => $n->list_id, 'updated_at' => $this->local($n->updated_at, $tz)];
    }
}
