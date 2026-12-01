import type { ErrorRequestHandler, Response } from 'express';
import { STATUS_CODES } from 'node:http';
import type { AuthErrorResponse } from '@mifplace/shared';
import { clientOf, rejections, requestPath } from './rejections.js';

// The last word on an error no route answered itself: the API error body instead of the HTML
// page of Express, which shows the stack trace with the server's paths.

// Fixed texts for the errors of body-parser (express.json()), by their `type`. Its own messages
// may quote the body, so they are not sent back.
const BODY_ERRORS: Readonly<Record<string, string>> = {
  'entity.parse.failed': 'Malformed JSON body',
  'entity.too.large': 'Request body too large',
  'request.size.invalid': 'Request body size does not match Content-Length',
  'request.aborted': 'Request aborted',
  'encoding.unsupported': 'Unsupported content encoding',
  'charset.unsupported': 'Unsupported charset',
};

// An error the client caused: one with an exposed 4xx status, as body-parser and the static
// files throw them (http-errors). Undefined for anything else, which is our fault.
export function clientError(err: unknown): { status: number; error: string } | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const { status, expose, type } = err as { status?: unknown; expose?: unknown; type?: unknown };
  if (expose !== true || typeof status !== 'number' || !Number.isInteger(status)) return undefined;
  if (status < 400 || status > 499) return undefined;
  const text = typeof type === 'string' ? BODY_ERRORS[type] : undefined;
  return { status, error: text ?? STATUS_CODES[status] ?? 'Bad request' };
}

// A client error keeps its status (400 for malformed JSON, 413 for a body above the limit of
// its route, request-limits.ts ...), anything else is logged and answered with 500. codes: also send the
// `code` of the account routes (invalid_request, internal), for the routers whose errors
// carry one (/api/auth, /api/admin).
export function apiErrors({ codes = false }: { codes?: boolean } = {}): ErrorRequestHandler {
  return (err, req, res: Response<AuthErrorResponse>, next) => {
    // Too late for another answer: Express's own handler closes the connection
    if (res.headersSent) return next(err);
    const known = clientError(err);
    if (known) {
      // A body above the limit of its route: logged like a rate limit (rejections.ts)
      if (known.status === 413) {
        const { limit } = err as { limit?: unknown };
        const name = typeof limit === 'number' ? `body limit ${limit} bytes` : 'body limit';
        rejections.log(413, req.method, requestPath(req), name, clientOf(req, res));
      }
      const code = codes ? { code: 'invalid_request' as const } : {};
      return res.status(known.status).json({ success: false, ...code, error: known.error });
    }
    // The path comes from the request, so it is an argument, never the format string
    console.error('%s %s failed:', req.method, req.baseUrl + req.path, err);
    const code = codes ? { code: 'internal' as const } : {};
    return res.status(500).json({ success: false, ...code, error: 'Internal server error' });
  };
}
