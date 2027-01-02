<?php

namespace App\Http\Controllers\Api\Ilista;

use App\Exceptions\DomainException;
use App\Models\Ilista\Task;
use App\Services\Ilista\Assistant;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Validation\Rule;

/** The iLista assistant: proposals only. Nothing here writes to the user's data. */
class AiController extends Base
{
    public function __construct(private Assistant $ai) {}

    public function status(Request $r)
    {
        return $this->prefs($r)->ai ? $this->ai->status() : ['ready' => false, 'reason' => 'The assistant is switched off in your iLista settings.'];
    }

    public function ask(Request $r)
    {
        $d = $r->validate([
            'mode' => ['required', Rule::in(['task', 'list', 'steps', 'plan', 'prioritize', 'review', 'spend'])],
            'text' => [Rule::requiredIf(in_array($r->input('mode'), ['task', 'list'], true)), 'nullable', 'string', 'min:3', 'max:600'],
            'task_id' => [Rule::requiredIf($r->input('mode') === 'steps'), 'nullable', 'integer'],
        ]);
        // Plan and prioritize use no model (see Assistant::order), so they work with the assistant switched off.
        if (in_array($d['mode'], ['plan', 'prioritize'], true)) return $this->ai->order($r->user()->id, $d['mode'], $this->prefs($r), $this->prefs($r)->now());
        if (! $this->prefs($r)->ai) throw new DomainException('The assistant is switched off in your iLista settings.', 'ai_off', 403);
        $task = ! empty($d['task_id']) ? $this->own($r, Task::class, $d['task_id']) : null;
        // One question at a time per person: the local model is shared by everyone.
        $lock = Cache::lock('ilista-ai:'.$r->user()->id, (int) config('trike.ilista.ai_timeout', 150) + 5);
        if (! $lock->get()) throw new DomainException('The assistant is still working on your last request.', 'ai_busy', 429);
        try {
            return $this->ai->ask($r->user()->id, $d['mode'], trim($d['text'] ?? ''), $task);
        } finally {
            $lock->release();
        }
    }
}
