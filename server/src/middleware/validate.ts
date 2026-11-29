import { ValidationError, type FieldProblem } from '../db/errors.js';

/**
 * Whitelist step for a request body (docs/endpoints.md, section 5): it must be
 * a JSON object with no field outside `allowed`. Returns it as a plain record
 * for the caller to type-check; the body itself is never passed to the database.
 */
export function readBody(body: unknown, allowed: string[]): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new ValidationError([{ field: 'body', message: 'Body must be a JSON object' }]);
  }
  const unknown: FieldProblem[] = Object.keys(body)
    .filter((key) => !allowed.includes(key))
    .map((field) => ({ field, message: 'Unknown field' }));
  if (unknown.length > 0) throw new ValidationError(unknown);
  return body as Record<string, unknown>;
}

/** A trimmed, non-empty string within [min, max], or a problem is pushed. */
export function readString(
  body: Record<string, unknown>,
  field: string,
  max: number,
  problems: FieldProblem[],
  opts: { trim?: boolean; min?: number } = {}
): string {
  const value = body[field];
  if (typeof value !== 'string') {
    problems.push({ field, message: 'Must be a string' });
    return '';
  }
  const text = opts.trim === false ? value : value.trim();
  if (text.length < (opts.min ?? 1) || text.length > max) {
    problems.push({ field, message: `Must be ${opts.min ?? 1}-${max} characters` });
  }
  return text;
}
