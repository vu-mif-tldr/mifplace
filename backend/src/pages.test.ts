import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import http, { type Server } from 'node:http';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { createApp, listen } from './app.js';
import { serializeCanvas } from './canvas-state.js';

// The page and its files (frontend/dist): the page, the sign-up page of an invitation (the
// same page), the rules and the privacy policy (FR-26) and the 404 page for everything else.
// No route here asks for a session: the app is made without Clerk.

let dir: string;
let server: Server;
let base: string;

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'mifplace-pages-'));
  writeFileSync(path.join(dir, 'index.html'), '<p>the page</p>');
  writeFileSync(path.join(dir, '404.html'), '<p>not found</p>');
  writeFileSync(path.join(dir, 'terms.html'), '<p>the rules</p>');
  writeFileSync(path.join(dir, 'privacy.html'), '<p>the privacy policy</p>');
  const app = createApp({
    canvasSize: { width: 10, height: 10 },
    palette: [{ id: 0, color: '#000000' }],
    checkDbHealth: () => {},
    getCanvasSnapshot: () => serializeCanvas({ pixels: [], eventId: 0, timestamp: 0 }),
    appendEvent: () => 1,
    staticPath: dir,
  });
  server = await listen(http.createServer(app), 0, '127.0.0.1');
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(dir, { recursive: true, force: true });
});

async function get(url: string) {
  const response = await fetch(`${base}${url}`);
  return { status: response.status, text: await response.text() };
}

describe('pages', () => {
  it('serves the page at /', async () => {
    expect(await get('/')).toEqual({ status: 200, text: '<p>the page</p>' });
  });

  it.each(['/sign-up', '/sign-up/', '/sign-up?__clerk_ticket=abc&__clerk_status=sign_up'])(
    'serves the page at %s, where Clerk sends an invitation',
    async (url) => {
      expect(await get(url)).toEqual({ status: 200, text: '<p>the page</p>' });
    }
  );

  it.each([
    ['/terms', '<p>the rules</p>'],
    ['/terms/', '<p>the rules</p>'],
    ['/terms.html', '<p>the rules</p>'],
    ['/privacy', '<p>the privacy policy</p>'],
    ['/privacy/', '<p>the privacy policy</p>'],
    ['/privacy?from=clerk', '<p>the privacy policy</p>'],
  ])('serves %s without a session', async (url, text) => {
    expect(await get(url)).toEqual({ status: 200, text });
  });

  it.each(['/no-such-page', '/sign-up/more', '/terms/more'])(
    'answers %s with the 404 page',
    async (url) => {
      expect(await get(url)).toEqual({ status: 404, text: '<p>not found</p>' });
    }
  );
});
