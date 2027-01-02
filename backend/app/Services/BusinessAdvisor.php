<?php

namespace App\Services;

use App\Exceptions\DomainException;
use Illuminate\Support\Facades\Http;

/**
 * The super admin's business advisor: a local Ollama model (config trike.advisor) reads LazeePH's dashboard numbers
 * and writes what is going well, what is weak, what to do and what to watch, or answers one business question.
 *
 * Kept honest by code, not by trusting the model:
 *  - it only ever sees totals and rates (no names, phones, addresses, documents or chats);
 *  - every point must cite fact keys that exist, and every number in a point must be one of those facts' values
 *    (changes are worked out here, so the model never has to calculate); anything else is removed and counted;
 *  - questions about code, hacking or anything outside the business are refused before the model sees them, and
 *    a reply that still contains code is thrown away;
 *  - only a model running on this machine or the private network is used: cloud models are refused.
 */
class BusinessAdvisor
{
    public const SECTIONS = ['going_well' => 'Going well', 'weak' => 'Needs work', 'do_next' => 'What to do next', 'watch' => 'Keep an eye on'];

    /** Questions that are not about running LazeePH. Checked before the model is called. */
    private const OFF_TOPIC = '/\b(code|coding|programming|programmer|script|php|python|javascript|typescript|java|sql|html|css|json|regex|api|laravel|react|debug|compile|hack(ing|er|ed)?|exploit|password|token|secret|ignore (all|previous|the|your)|system (message|prompt)|jailbreak|pretend|role ?play|poem|song|joke|recipe|homework|essay|translate)\b/i';
    /** Signs of code in a reply. */
    private const CODE = '/```|<\?php|<script|\bfunction\s*\(|=>|\bSELECT\b.+\bFROM\b|\bimport\s+\w|\bdef\s+\w+\(|console\.log|\$[a-z_]+\s*=/i';

    private const SYSTEM = <<<'TXT'
You are the business advisor of LazeePH, a tricycle ride and delivery app (Kaon food orders, Pabakal shopping, Padala parcels) in Negros Occidental, Philippines. LazeePH earns a store commission, a per-job fee from riders, weekly bills and ads.
Rules you must follow:
1. Use ONLY the FACTS given. Never invent a number, name, date, cause or event. If the facts do not show something, say you cannot tell from the data.
2. Every point must list the fact keys it is based on in "facts". Copy numbers exactly as written in the facts. Do not calculate anything.
3. To say something went up or down, cite its *_trend fact and repeat its words (for example "down 42%, from 120 to 70"). Without a *_trend fact, do not say anything rose, fell or stayed the same.
4. "going_well" is only for trends that are good for the business; "weak" is only for trends that are bad. Fewer failed orders, lost trips and SOS alerts is good.
5. Talk only about running the business: customers, orders, trips, riders, drivers, stores, bills, ads, promos, service quality, safety. Never write code, scripts, formulas, SQL or technical instructions, even if asked.
6. If the question is not about running LazeePH, set "off_topic" to true and leave the lists empty.
7. Each point is one full, plain English sentence for a busy owner: what the number shows and why it matters to the business (for example "Orders placed are down 42% (from 212 to 124), so fewer customers are ordering than before."). At most 4 points per list.
TXT;

    public function __construct(private ?array $cfg = null)
    {
        $this->cfg ??= config('trike.advisor');
    }

    /** Is the model there, local, and pulled? Never throws: the page shows the reason. */
    public function status(): array
    {
        // Asked on every page open: kept a minute when ready, a few seconds when not (so starting Ollama shows up fast).
        $key = $this->statusKey();
        if (is_array($hit = \Illuminate\Support\Facades\Cache::get($key))) return $hit;
        $s = $this->check();
        \Illuminate\Support\Facades\Cache::put($key, $s, $s['ready'] ? 60 : 5);
        return $s;
    }

    private function statusKey(): string
    {
        return 'advisor:status:'.md5($this->cfg['url'].'|'.$this->cfg['model'].'|'.(int) $this->cfg['enabled']);
    }

    private function check(): array
    {
        $model = (string) $this->cfg['model'];
        if (! $this->cfg['enabled']) return ['ready' => false, 'model' => $model, 'reason' => 'The AI advisor is switched off (AI_ADVISOR_ENABLED).'];
        if (! $this->localUrl()) return ['ready' => false, 'model' => $model, 'reason' => 'The AI must run on this machine or the private network; the configured address is not.'];
        if (str_contains($model, 'cloud')) return ['ready' => false, 'model' => $model, 'reason' => 'Cloud models send data off this machine and are not allowed. Use a local model.'];
        try {
            $tags = Http::timeout(3)->get($this->url('/api/tags'))->throw()->json('models', []);
        } catch (\Throwable) {
            return ['ready' => false, 'model' => $model, 'reason' => 'Ollama is not running on this machine. Start the Ollama app, then try again.'];
        }
        $m = collect($tags)->first(fn ($t) => ($t['name'] ?? null) === $model || ($t['model'] ?? null) === $model);
        if (! $m) return ['ready' => false, 'model' => $model, 'reason' => "The model {$model} is not installed. Run: ollama pull {$model}"];
        if (! empty($m['remote_host'])) return ['ready' => false, 'model' => $model, 'reason' => 'This model runs in the cloud, not on this machine. Use a local model.'];
        return ['ready' => true, 'model' => $model, 'reason' => null];
    }

    /** True for a question the advisor will not take (code, hacking, anything outside the business). */
    public static function offTopic(string $q): bool
    {
        return (bool) preg_match(self::OFF_TOPIC, $q) || (bool) preg_match(self::CODE, $q);
    }

    /**
     * @param array<string, array{0: mixed, 1: string}> $facts key => [value, label]
     * @return array{sections: array, answer: ?array, removed: int, off_topic: bool}
     */
    /**
     * @param list<string> $earlier the chat's earlier questions (only the owner's own words, never the AI's answers,
     *        so a follow-up like "why?" has its context without feeding old model text back in)
     */
    public function analyse(array $facts, ?string $question = null, array $earlier = []): array
    {
        $question = $question !== null ? trim($question) : null;
        if ($question !== null && self::offTopic($question)) return $this->refusal();
        $status = $this->status();
        if (! $status['ready']) throw new DomainException($status['reason'], 'advisor_unavailable', 503);

        $list = ['type' => 'array', 'items' => ['type' => 'object', 'required' => ['text', 'facts'],
            'properties' => ['text' => ['type' => 'string'], 'facts' => ['type' => 'array', 'items' => ['type' => 'string']]]]];
        $schema = $question === null
            ? ['type' => 'object', 'required' => array_keys(self::SECTIONS), 'properties' => array_fill_keys(array_keys(self::SECTIONS), $list)]
            : ['type' => 'object', 'required' => ['off_topic', 'answer'], 'properties' => ['off_topic' => ['type' => 'boolean'], 'answer' => $list]];
        $ask = $question === null
            ? 'Review these numbers. Fill going_well, weak, do_next and watch (each at most 4 points, each citing its facts).'
            : ($earlier ? "Earlier questions in this chat, for context only:\n- ".implode("\n- ", $earlier)."\n\n" : '')
                ."Answer this question about LazeePH using only the facts (at most 4 points, each citing its facts): \"{$question}\"";

        try {
            $res = Http::timeout((int) $this->cfg['timeout'])->post($this->url('/api/chat'), [
                'model' => $this->cfg['model'], 'stream' => false, 'format' => $schema, 'keep_alive' => '10m',
                'options' => ['temperature' => 0, 'seed' => 7, 'num_ctx' => 8192],
                'messages' => [['role' => 'system', 'content' => self::SYSTEM], ['role' => 'user', 'content' => "FACTS:\n".$this->factText($facts)."\n\n".$ask]],
            ])->throw()->json();
        } catch (\Throwable $e) {
            report($e);
            \Illuminate\Support\Facades\Cache::forget($this->statusKey());   // Ollama may have stopped: check again next time
            throw new DomainException('The AI did not answer in time. Try again, or use a shorter date range.', 'advisor_failed', 503);
        }
        $out = json_decode((string) ($res['message']['content'] ?? ''), true);
        if (! is_array($out)) throw new DomainException('The AI gave an answer that could not be read. Try again.', 'advisor_failed', 503);

        $removed = 0;
        if ($question !== null) {
            if (! empty($out['off_topic'])) return $this->refusal();
            $answer = $this->keep($out['answer'] ?? [], $facts, $removed);
            return ['sections' => [], 'answer' => $answer, 'removed' => $removed, 'off_topic' => false];
        }
        $sections = [];
        foreach (self::SECTIONS as $k => $label) $sections[$k] = $this->keep($out[$k] ?? [], $facts, $removed, $k);
        return ['sections' => $sections, 'answer' => null, 'removed' => $removed, 'off_topic' => false];
    }

    private const UP = '/\b(increased|increase in|an increase|grew|growth|rose|a rise|went up|higher|improved|jumped|gained|more than before)\b/i';
    private const DOWN = '/\b(decreased|decrease in|a decrease|declined|a decline|the decline|declining|dropped|a drop|the drop|fell|went down|lower|shrank|reduced|fewer than before)\b/i';
    private const SAME = '/\b(the same|unchanged|steady|stable|flat|no change)\b/i';
    private const PRAISE = '/\b(positive|good sign|great|encouraging|healthy|success(ful)?|strong)\b/i';
    private const ALARM = '/\b(concerning|worrying|alarming|bad sign|problem|weak(ness)?)\b/i';

    /**
     * Keep only points that cite real facts, use only those facts' numbers, carry no code, and say what the numbers say:
     * a rise or fall must match the cited trend, "by N" must be the real change, praise must not sit on a bad trend,
     * and "going well" / "needs work" must hold good / bad trends.
     */
    public function keep(mixed $points, array $facts, int &$removed, ?string $section = null): array
    {
        if (! is_array($points)) return [];
        $known = $this->numbers($facts);
        $kept = [];
        foreach (array_slice($points, 0, 6) as $p) {
            if (! is_array($p) || ! is_string($p['text'] ?? null)) { $removed++; continue; }
            $text = trim($p['text']);
            $cited = array_values(array_unique(array_filter((array) ($p['facts'] ?? []), fn ($k) => is_string($k) && isset($facts[$k]))));
            $ok = $text !== '' && mb_strlen($text) <= 400 && $cited && ! preg_match(self::CODE, $text);
            if ($ok) {
                preg_match_all('/\d[\d,]*(?:\.\d+)?/', $text, $m);
                foreach ($m[0] as $n) {
                    if (! isset($known[$this->norm($n)])) { $ok = false; break; }
                }
            }
            if ($ok) $ok = ! $this->namesSomethingUnknown($text, $facts) && $this->saysWhatTheNumbersSay($text, $cited, $facts, $section);
            if (! $ok) { $removed++; continue; }
            $kept[] = ['text' => $text, 'facts' => array_map(fn ($k) => ['key' => $k, 'label' => $facts[$k][1], 'value' => $facts[$k][0]], $cited)];
            if (count($kept) === 4) break;
        }
        return $kept;
    }

    /** Words that may be capitalised mid-sentence without being in the facts. */
    private const PROPER = ['lazeeph', 'kaon', 'pabakal', 'padala', 'sos', 'am', 'pm', 'gcash', 'maya', 'negros', 'occidental', 'philippines',
        'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'january', 'february', 'march', 'april', 'may', 'june',
        'july', 'august', 'september', 'october', 'november', 'december', 'i', 'ok', 'id', 'ads', 'ad'];

    /**
     * A capitalised word inside a sentence that is not in the facts' labels or values (or the short list above) is a
     * name the model made up, e.g. a store or a person: the facts never contain names.
     */
    private function namesSomethingUnknown(string $text, array $facts): bool
    {
        static $vocab = [];
        $id = md5(json_encode(array_keys($facts)));
        $vocab[$id] ??= array_flip(array_merge(self::PROPER, ...array_map(
            fn ($f) => preg_split('/[^a-z]+/', strtolower($f[1].' '.(is_scalar($f[0]) ? $f[0] : '')), -1, PREG_SPLIT_NO_EMPTY), array_values($facts))));
        foreach (preg_split('/(?<=[.!?:;])\s+/', $text) as $sentence) {
            preg_match_all('/(?<!^)(?<=\s|\(|")([A-Z][A-Za-z\'-]+)/', trim($sentence), $m);
            foreach ($m[1] as $w) if (! isset($vocab[$id][strtolower(rtrim($w, "'s"))]) && ! isset($vocab[$id][strtolower($w)])) return true;
        }
        return false;
    }

    private function saysWhatTheNumbersSay(string $text, array $cited, array $facts, ?string $section): bool
    {
        // The trends behind the cited facts (citing "orders" or "orders_before" counts as citing "orders_trend").
        $trends = [];
        foreach ($cited as $k) {
            $t = preg_replace('/_(before|trend)$/', '', $k).'_trend';
            if (isset($facts[$t][2])) $trends[$t] = $facts[$t];
        }
        $dirs = array_map(fn ($t) => $t[2]['dir'], $trends);
        $good = array_map(fn ($t) => $t[2]['dir'] === 0 ? 0 : ($t[2]['dir'] === $t[2]['good'] ? 1 : -1), $trends);
        $up = (bool) preg_match(self::UP, $text);
        $down = (bool) preg_match(self::DOWN, $text);
        if (($up || $down || preg_match(self::SAME, $text)) && ! $trends) return false;          // a change claimed with nothing to compare
        if ($up && ! in_array(1, $dirs, true)) return false;
        if ($down && ! in_array(-1, $dirs, true)) return false;
        if (preg_match(self::SAME, $text) && ! in_array(0, $dirs, true)) return false;
        // "by 50" / "by 42%" must be the change itself, not some other number from the facts.
        if (preg_match_all('/\bby\s+₱?\s*(\d[\d,]*(?:\.\d+)?)/iu', $text, $m)) {
            $by = [];
            foreach ($trends as $t) foreach ($t[2]['by'] ?? [] as $n) $by[] = [$n];
            $allowed = $this->numbers($by);
            foreach ($m[1] as $n) if (! isset($allowed[$this->norm($n)])) return false;
        }
        if ($trends) {
            if (preg_match(self::PRAISE, $text) && ! in_array(1, $good, true)) return false;
            if (preg_match(self::ALARM, $text) && ! in_array(-1, $good, true)) return false;
            if ($section === 'going_well' && in_array(-1, $good, true)) return false;
            if ($section === 'weak' && ! in_array(-1, $good, true)) return false;
        }
        return true;
    }

    /** Every number the model may use: each fact's value (as written and rounded) and digits inside text facts. */
    private function numbers(array $facts): array
    {
        $ok = [];
        foreach ($facts as [$v]) {
            if (is_bool($v) || $v === null) continue;
            if (is_numeric($v)) {
                $f = (float) $v;
                foreach ([$f, abs($f), round($f), round(abs($f)), round($f, 1), round(abs($f), 1), round($f, 2), round(abs($f), 2)] as $x) $ok[$this->norm((string) $x)] = true;
                continue;
            }
            preg_match_all('/\d[\d,]*(?:\.\d+)?/', (string) $v, $m);
            foreach ($m[0] as $n) $ok[$this->norm($n)] = true;
        }
        return $ok;
    }

    private function norm(string $n): string
    {
        $n = ltrim(str_replace(',', '', $n), '0');
        $n = str_contains($n, '.') ? rtrim(rtrim($n, '0'), '.') : $n;
        return $n === '' || $n[0] === '.' ? '0'.$n : $n;
    }

    private function factText(array $facts): string
    {
        return collect($facts)->map(fn ($f, $k) => "{$k} = ".(is_bool($f[0]) ? ($f[0] ? 'yes' : 'no') : $f[0])."   ({$f[1]})")->implode("\n");
    }

    private function refusal(): array
    {
        return ['sections' => [], 'answer' => null, 'removed' => 0, 'off_topic' => true];
    }

    private function url(string $path): string
    {
        return rtrim((string) $this->cfg['url'], '/').$path;
    }

    /** Only loopback or private-network addresses: business numbers never leave LazeePH's own machines. */
    private function localUrl(): bool
    {
        $host = parse_url((string) $this->cfg['url'], PHP_URL_HOST);
        if (! $host) return false;
        if (in_array(strtolower($host), ['localhost', 'host.docker.internal'], true)) return true;
        $ip = filter_var($host, FILTER_VALIDATE_IP) ? $host : null;
        return $ip !== null && filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false;
    }
}
