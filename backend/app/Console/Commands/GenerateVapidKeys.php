<?php

namespace App\Console\Commands;

use App\Services\WebPush;
use Illuminate\Console\Command;

/** Creates the VAPID key pair for Web Push and writes it to .env (like key:generate). */
class GenerateVapidKeys extends Command
{
    protected $signature = 'trike:vapid {--show : print the keys instead of writing .env} {--force : replace existing keys}';
    protected $description = 'Generate VAPID keys for push notifications';

    public function handle(): int
    {
        $keys = WebPush::generateVapidKeys();
        if ($this->option('show')) {
            $this->line("VAPID_PUBLIC_KEY={$keys['public']}");
            $this->line("VAPID_PRIVATE_KEY={$keys['private']}");
            return self::SUCCESS;
        }

        $path = base_path('.env');
        $env = file_exists($path) ? file_get_contents($path) : '';
        if (preg_match('/^VAPID_PRIVATE_KEY=.+$/m', $env) && ! $this->option('force')) {
            $this->warn('VAPID keys already exist. Replacing them unsubscribes every device; use --force to do it anyway.');
            return self::FAILURE;
        }
        $set = function (string $name, string $value) use (&$env) {
            $line = "{$name}={$value}";
            $env = preg_match("/^{$name}=.*$/m", $env) ? preg_replace("/^{$name}=.*$/m", $line, $env) : rtrim($env)."\n{$line}\n";
        };
        $set('VAPID_PUBLIC_KEY', $keys['public']);
        $set('VAPID_PRIVATE_KEY', $keys['private']);
        if (! preg_match('/^TRIKE_PUSH_DRIVER=webpush$/m', $env)) $set('TRIKE_PUSH_DRIVER', 'webpush');
        file_put_contents($path, $env);

        $this->info('VAPID keys written to .env and TRIKE_PUSH_DRIVER set to webpush.');
        $this->line('Run "php artisan config:clear" if the config is cached.');
        return self::SUCCESS;
    }
}
