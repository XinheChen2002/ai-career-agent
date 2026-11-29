import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ValidationError } from '../db/errors.js';

// Every error response has the same shape (docs/endpoints.md, section 8):
// { error: { code, message, details? } }

/** An error a controller throws on purpose; the handler turns it into a response. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: 'UNAUTHENTICATED' | 'INVALID_CREDENTIALS' | 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT',
    message: string
  ) {
    super(message);
  }
}

/** For requests that matched no route. */
export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
};

/**
 * Turns known errors into their documented responses; anything else is a 500
 * whose details go to the server log, not to the client.
 * Express recognizes an error handler by its four parameters, so `_next`
 * has to stay even though it is unused.
 */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ApiError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  if (err instanceof ValidationError) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: err.message, details: err.details } });
    return;
  }
  // express.json() rejects malformed JSON before any controller runs.
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Body must be a JSON object' } });
    return;
  }
  console.error(err);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
};
