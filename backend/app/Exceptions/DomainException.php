<?php

namespace App\Exceptions;

use Exception;

/** A business-rule violation, rendered as a JSON error with a stable machine-readable code. */
class DomainException extends Exception
{
    public function __construct(string $message, public string $errorCode = 'domain_error', public int $status = 422, public array $extra = [])
    {
        parent::__construct($message);
    }

    public function render()
    {
        return response()->json(['message' => $this->getMessage(), 'code' => $this->errorCode] + $this->extra, $this->status);
    }
}
