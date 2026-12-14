import type { Request, Response } from 'express';
import { clerkUserOf, sessionUser } from './auth/guard.js';

// One log line per refused request (a rate limit, a body above its size limit, too many
// connections), so an attack or a limit set too low shows up in the server log. Who it was is
// a user id or the client address, never an email or the body. A client that keeps sending
// would fill the log, so a client is logged once per limit per minute; the requests in
// between are refused without a line.

const MINUTE = 60 * 1000;
// Above this many remembered clients (an attack from many addresses) the memory is cleared
// instead of growing: at worst a client is logged twice within a minute.
const MAX_REMEMBERED = 10_000;

export class RejectionLog {
  private readonly lastLogged = new Map<string, number>();

  constructor(
    // The line holds the path of the request, so it is an argument, never the format string
    private readonly write: (line: string) => void = (line) => console.warn('%s', line),
    private readonly now: () => number = Date.now,
    private readonly quietMs = MINUTE
  ) {}

  // status: the answer; limit: which limit refused it (its setting, where it has one);
  // client: "user 42", "clerk user_2abc" or "ip 203.0.113.7". False when the line was left out (logged recently).
  log(status: number, method: string, path: string, limit: string, client: string): boolean {
    const key = `${limit}|${client}`;
    const now = this.now();
    const last = this.lastLogged.get(key);
    if (last !== undefined && now - last < this.quietMs) return false;
    if (this.lastLogged.size >= MAX_REMEMBERED) this.lastLogged.clear();
    this.lastLogged.set(key, now);
    // The path comes from the request: without the query string, cut to a sane length
    this.write(`Refused ${status} ${method} ${path.slice(0, 200)}: ${limit}, ${client}`);
    return true;
  }
}

// The one of the server: the limits of every route share it
export const rejections = new RejectionLog();

// The path of a request without the query string, also inside a router
export function requestPath(req: Request): string {
  return req.baseUrl + req.path;
}

// The client address of a request, as Express sees it (TRUST_PROXY)
export function ipOf(req: Request): string {
  return `ip ${req.ip ?? 'unknown'}`;
}

// The signed-in user of a request, undefined before the session check or without a session
export function userOf(res: Response): string | undefined {
  const user = sessionUser(res);
  return user && `user ${user.id}`;
}

// The verified Clerk user of a request, also before the session check (identify() in
// auth/guard.ts): what the limits per user count. Undefined without a session.
export function signedInOf(res: Response): string | undefined {
  const clerkUserId = clerkUserOf(res);
  return clerkUserId && `clerk ${clerkUserId}`;
}

// Who sent a request: the local user after the session check, the Clerk user before it, the
// address without a session
export function clientOf(req: Request, res: Response): string {
  return userOf(res) ?? signedInOf(res) ?? ipOf(req);
}
