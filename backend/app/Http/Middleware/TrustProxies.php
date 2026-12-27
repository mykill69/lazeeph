<?php

namespace App\Http\Middleware;

use Illuminate\Http\Middleware\TrustProxies as Middleware;
use Illuminate\Http\Request;

class TrustProxies extends Middleware
{
    /**
     * The trusted proxies for this application.
     *
     * @var array<int, string>|string|null
     */
    protected $proxies;

    /**
     * Only proxies we run are trusted, from TRUSTED_PROXIES (comma list, e.g. the load balancer's
     * private IP). Trusting everyone would let any client fake X-Forwarded-For and dodge the
     * per-IP rate limits. Cloudflare's addresses are handled by Nginx's real_ip module instead
     * (deploy/nginx/cloudflare-realip.conf), so PHP already sees the visitor's IP.
     */
    protected function proxies()
    {
        return config('trike.trusted_proxies') ?: null;
    }

    /**
     * The headers that should be used to detect proxies.
     *
     * @var int
     */
    protected $headers =
        Request::HEADER_X_FORWARDED_FOR |
        Request::HEADER_X_FORWARDED_HOST |
        Request::HEADER_X_FORWARDED_PORT |
        Request::HEADER_X_FORWARDED_PROTO |
        Request::HEADER_X_FORWARDED_AWS_ELB;
}
