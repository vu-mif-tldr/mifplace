import express from 'express';
import http, { type RequestListener } from 'node:http';

// How large a request may be. Above a limit the request is refused before it is read to the
// end, so a client cannot make the server hold a large request in memory.

// The largest JSON body each route reads; above it 413 with the API error (errors.ts). Without
// a limit express.json() takes 100 kB, far more than any of our bodies.

// POST /api/pixels: {"pos":16383,"colorIndex":12} is about 30 bytes
export const PIXEL_BODY_LIMIT = 1024;
// The admin forms (/api/admin): a block reason of 500 characters even with every character
// escaped as \uXXXX; the other bodies are a few numbers
export const FORM_BODY_LIMIT = 4 * 1024;
// POST /api/webhooks/clerk: a user.deleted event is about 500 bytes. A user.created or
// user.updated one (if more events are ever ticked in the Clerk Dashboard) can carry up to
// three metadata objects of 8 KB each; those are answered too, so they must fit.
export const WEBHOOK_BODY_LIMIT = 64 * 1024;

export const jsonBody = (limit: number) => express.json({ limit });

// The request line (with the URL) and the headers together; Node answers 431 above it, before
// Express sees the request. Node's default is 16 KiB; ours are far smaller (Clerk's session
// token, a JWT in the Authorization header or the __session cookie, is 1–2 KB), and Caddy in
// front passes them on as they are.
export const MAX_HEADER_BYTES = 8 * 1024;

// The HTTP server of the app, with the header limit. server.ts attaches the live server to it.
export function createHttpServer(app: RequestListener): http.Server {
  return http.createServer({ maxHeaderSize: MAX_HEADER_BYTES }, app);
}
