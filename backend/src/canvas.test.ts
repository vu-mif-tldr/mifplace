import { afterAll, beforeAll, test } from 'vitest';
import assert from 'node:assert';
import type { AddressInfo } from 'node:net';
import http, { Server } from 'node:http';
import { gunzipSync } from 'node:zlib';
import { CanvasStateSchema, type CanvasState } from '@mifplace/shared';
import { createApp } from './app.js';
import { serializeCanvas } from './canvas-state.js';

// The example of docs/api.md for a 3 x 2 canvas
const SNAPSHOT: CanvasState = {
  pixels: [5, 12, -1, -2, 5, -3],
  eventId: 102,
  timestamp: 1760000000000,
};

// getCanvasSnapshot throws when failing is true
let failing = false;

const app = createApp({
  canvasSize: { width: 3, height: 2 },
  palette: [{ id: 0, color: '#000000' }],
  checkDbHealth: () => {},
  getCanvasSnapshot: () => {
    if (failing) throw new Error('canvas is broken');
    return serializeCanvas(SNAPSHOT);
  },
  appendEvent: () => 1,
});

let testServer: Server;
let baseUrl: string;

// Port 0: the OS picks a free port, so this file can run in parallel with the other tests.
beforeAll(async () => {
  testServer = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => testServer.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(testServer.address() as AddressInfo).port}`;
});

afterAll(() => {
  return new Promise<void>((resolve) => testServer.close(() => resolve()));
});

test('GET /api/canvas - returns the snapshot with its checkpoint', async () => {
  failing = false;
  const response = await fetch(`${baseUrl}/api/canvas`);

  assert.strictEqual(response.status, 200);
  const body: unknown = await response.json();
  assert.deepStrictEqual(body, SNAPSHOT);
  // The frontend checks the response with this schema
  assert.ok(CanvasStateSchema.safeParse(body).success);
});

test('GET /api/canvas - a failure returns 500 without a snapshot', async () => {
  failing = true;
  const response = await fetch(`${baseUrl}/api/canvas`);

  assert.strictEqual(response.status, 500);
  assert.deepStrictEqual(await response.json(), {
    success: false,
    error: 'Internal server error',
  });
});

// The raw response, without the decompression fetch does on its own
function getRaw(
  acceptEncoding: string | undefined
): Promise<{ headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const headers = acceptEncoding === undefined ? {} : { 'Accept-Encoding': acceptEncoding };
    http
      .get(`${baseUrl}/api/canvas`, { headers }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => resolve({ headers: res.headers, body: Buffer.concat(chunks) }));
      })
      .on('error', reject);
  });
}

test('GET /api/canvas - gzipped for a client that accepts gzip, so Caddy does not compress it again', async () => {
  failing = false;
  const { headers, body } = await getRaw('gzip, deflate, br, zstd');

  assert.strictEqual(headers['content-encoding'], 'gzip');
  assert.strictEqual(headers['content-type'], 'application/json; charset=utf-8');
  assert.match(String(headers.vary), /Accept-Encoding/);
  assert.deepStrictEqual(JSON.parse(gunzipSync(body).toString()), SNAPSHOT);
});

test('GET /api/canvas - plain JSON for a client without gzip', async () => {
  failing = false;
  for (const acceptEncoding of [undefined, 'identity', 'gzip;q=0']) {
    const { headers, body } = await getRaw(acceptEncoding);

    assert.strictEqual(headers['content-encoding'], undefined);
    assert.strictEqual(headers['content-type'], 'application/json; charset=utf-8');
    assert.match(String(headers.vary), /Accept-Encoding/);
    assert.deepStrictEqual(JSON.parse(body.toString()), SNAPSHOT);
  }
});
