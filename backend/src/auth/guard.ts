import type { RequestHandler, Response } from 'express';
import type { AuthErrorResponse } from '@mifplace/shared';
import { isAllowedOrigin } from '../origin.js';
import {
  authenticateExpressRequest,
  requestIdentity,
  type AuthOptions,
  type SessionUser,
} from './clerk.js';

// What stands in front of the routes: who may call them and from where.

// A request that changes something must come from our page (the Origin header), not from a
// form on another site.
export function sameOrigin(allowedOrigins: readonly string[]): RequestHandler {
  return (req, res: Response<AuthErrorResponse>, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    if (isAllowedOrigin(req.headers.origin, req.headers.host, allowedOrigins)) return next();
    return res.status(403).json({
      success: false,
      code: 'forbidden_origin',
      error: 'This request must come from the page itself.',
    });
  };
}

// Notes who a request is signed in as, before anything else of /api: the Clerk user of a
// verified session, found with clerkUserOf(). It answers nothing and costs little (Clerk's
// middleware has already checked the token; no database, no call to Clerk), so the limits can
// count per user before the session check, which may have to ask Clerk (MP-167).
export function identify(options: AuthOptions): RequestHandler {
  return async (req, res, next) => {
    try {
      const clerkUserId = await requestIdentity(req, options);
      if (clerkUserId !== undefined) res.locals.clerkUserId = clerkUserId;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

// The Clerk user noted by identify(), or the one of the session; undefined without a session
export function clerkUserOf(res: Response): string | undefined {
  return (res.locals.clerkUserId as string | undefined) ?? sessionUser(res)?.clerkUserId;
}

// Lets a request through only with a verified Clerk session mapped to a non-banned local
// user; the routes after it find the user with sessionUser(). Answered before the per-route
// limits, after the shared one of all these routes (RATE_LIMIT_SESSION_PER_MINUTE and
// RATE_LIMIT_SESSION_PER_USER_PER_MINUTE, app.ts).
export function requireSession(options: AuthOptions): RequestHandler {
  return async (req, res: Response<AuthErrorResponse>, next) => {
    try {
      const result = await authenticateExpressRequest(req, options);
      if (!result.ok) {
        return res
          .status(result.status)
          .json({ success: false, code: result.code, error: result.error });
      }
      res.locals.user = result.user;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

// The signed-in user of the request, set by requireSession. Undefined on a route that is
// not behind it.
export function sessionUser(res: Response): SessionUser | undefined {
  return res.locals.user as SessionUser | undefined;
}
