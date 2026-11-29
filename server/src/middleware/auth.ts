import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { jwtSecret } from '../config.js';
import type { UserRole } from '../types/user.js';
import { ApiError } from './error-handler.js';

// What requireAuth leaves on the request. The owner of anything is always
// taken from here, never from a request body.
declare module 'express-serve-static-core' {
  interface Request {
    auth?: { userId: string; role: UserRole };
  }
}

/** Check 2 in docs/endpoints.md section 6: a valid, unexpired Bearer token. */
export const requireAuth: RequestHandler = (req, _res, next) => {
  const match = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
  try {
    if (!match) throw new Error('no token');
    const payload = jwt.verify(match[1], jwtSecret) as jwt.JwtPayload;
    if (typeof payload.sub !== 'string' || (payload.role !== 'jobseeker' && payload.role !== 'admin')) {
      throw new Error('bad payload');
    }
    req.auth = { userId: payload.sub, role: payload.role };
    next();
  } catch {
    next(new ApiError(401, 'UNAUTHENTICATED', 'Log in to continue'));
  }
};

/** Check 3: the caller's role is allowed. Use after requireAuth. */
export function requireRole(role: UserRole): RequestHandler {
  return (req, _res, next) => {
    if (req.auth?.role !== role) {
      next(new ApiError(403, 'FORBIDDEN', 'This endpoint is not available for your role'));
      return;
    }
    next();
  };
}
