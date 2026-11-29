// The one place that calls fetch. Adds the login token and turns every
// non-2xx answer into an ApiError, so components never touch fetch themselves.

export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:6790';

const TOKEN_KEY = 'token';

// localStorage can throw (private windows, blocked storage): fall back to "logged out".
export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* the user just has to log in again after a refresh */
  }
}

export interface FieldProblem {
  field: string;
  message: string;
}

/** The server's error shape: { error: { code, message, details? } }. Branch on `code`. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: FieldProblem[] = []
  ) {
    super(message);
  }
}

// Called when the server says the token is missing or expired (set by App).
let onUnauthenticated: () => void = () => {};
export function setUnauthenticatedHandler(handler: () => void): void {
  onUnauthenticated = handler;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api${path}`, {
      method,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    throw new ApiError(0, 'NETWORK', "Can't reach the server. Is it running?");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error;
    // A 401 on log-in just means wrong credentials; anywhere else the session is over.
    if (e?.code === 'UNAUTHENTICATED') onUnauthenticated();
    throw new ApiError(res.status, e?.code ?? 'UNKNOWN', e?.message ?? `The server answered ${res.status}`, e?.details);
  }
  return data as T;
}

/** A message for the user: the server's text, plus each field problem on 400. */
export function describeError(err: unknown): string {
  if (err instanceof ApiError) {
    return [err.message, ...err.details.map((d) => `${d.field}: ${d.message}`)].join(' — ');
  }
  return 'Something went wrong. Please try again.';
}
