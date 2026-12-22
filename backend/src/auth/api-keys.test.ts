import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, it } from 'vitest';
import Database from 'better-sqlite3';
import express from 'express';
import { createClerkClient } from '@clerk/express';
import { MIGRATIONS_DIR, MifDb, loadMigrations, migrate } from '@mifplace/db';
import { createApp } from '../app.js';
import { serializeCanvas } from '../canvas-state.js';
import { createClerkProvider } from './clerk.js';
import { createFakeClerk } from './clerk.test.js';

// Clerk API keys (Authorization: Bearer ak_...): for administrators only, never for the live
// connection.

const ADMIN = 'admin@mif.vu.lt';
const USER = 'jonas@mif.stud.vu.lt';

const servers: Server[] = [];
let mif: MifDb | undefined;

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
  mif?.close();
  mif = undefined;
});

async function listening(server: Server): Promise<string> {
  servers.push(server);
  if (!server.listening) await new Promise((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function startApp() {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  migrate(raw, loadMigrations(MIGRATIONS_DIR));
  const store = new MifDb(raw);
  mif = store;
  const clerk = createFakeClerk();
  const app = createApp({
    canvasSize: { width: 4, height: 4 },
    palette: [{ id: 0, color: '#000000' }],
    checkDbHealth: () => {},
    getCanvasSnapshot: () => serializeCanvas({ pixels: [], eventId: 0, timestamp: 0 }),
    appendEvent: () => 1,
    auth: { store, emailDomains: ['vu.lt'], adminEmails: [ADMIN], clerk },
  });
  const base = await listening(app.listen(0, '127.0.0.1'));
  async function get(path: string, token: string) {
    const res = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    return { status: res.status, body: (await res.json()) as { code?: string; error?: string } };
  }
  return { get, clerk, store };
}

describe('API keys in the routes', () => {
  it('lets an administrator in, also on the first request of the account', async () => {
    const { get, clerk } = await startApp();
    clerk.signIn(ADMIN, 'user_admin');
    const key = clerk.createApiKey('user_admin');
    for (const path of ['/api/admin/cooldown', '/api/palette', '/api/auth/me']) {
      assert.equal((await get(path, key)).status, 200, path);
    }
  });

  it('refuses the key of anybody else on every route, while their session works', async () => {
    const { get, clerk } = await startApp();
    const session = clerk.signIn(USER, 'user_jonas');
    const key = clerk.createApiKey('user_jonas');
    for (const path of ['/api/admin/cooldown', '/api/palette', '/api/auth/me']) {
      const res = await get(path, key);
      assert.equal(res.status, 403, path);
      assert.equal(res.body.code, 'forbidden');
      assert.equal(res.body.error, 'API keys are for administrators.');
    }
    assert.equal((await get('/api/palette', session)).status, 200);
  });

  it('refuses the key once its owner is no longer an administrator', async () => {
    const { get, clerk, store } = await startApp();
    clerk.signIn(ADMIN, 'user_admin');
    const key = clerk.createApiKey('user_admin');
    assert.equal((await get('/api/palette', key)).status, 200);
    store.syncAdmins([]);
    assert.equal((await get('/api/palette', key)).status, 403);
  });
});

// The real SDK against a stand-in for the Clerk Backend API, which knows two keys
describe('createClerkProvider with API keys', () => {
  async function startProvider() {
    const subjects: Record<string, string> = { ak_user: 'user_1', ak_org: 'org_1' };
    const api = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        const secret = req.url === '/api_keys/verify' ? JSON.parse(body).secret : undefined;
        const subject = subjects[secret as string];
        res.writeHead(subject ? 200 : 404, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify(
            subject
              ? { object: 'api_key', id: 'key_1', name: 'test', subject, scopes: [], claims: null }
              : { errors: [{ code: 'api_key_not_found', message: 'not found' }] }
          )
        );
      });
    });
    const apiUrl = await listening(api.listen(0, '127.0.0.1'));
    const publishableKey = `pk_test_${Buffer.from('clerk.example.com$').toString('base64')}`;
    const secretKey = 'sk_test_example';
    const provider = createClerkProvider({
      client: createClerkClient({
        apiUrl,
        publishableKey,
        secretKey,
        telemetry: { disabled: true },
      }),
      publishableKey,
      secretKey,
    });
    const app = express();
    app.use(provider.middleware);
    app.get('/', (req, res) => {
      res.json({ identity: provider.getIdentity(req) ?? null });
    });
    const base = await listening(app.listen(0, '127.0.0.1'));
    async function identityOf(token: string) {
      const res = await fetch(base, { headers: { Authorization: `Bearer ${token}` } });
      return ((await res.json()) as { identity: unknown }).identity;
    }
    return { provider, identityOf };
  }

  it('takes the user of a key, without a session', async () => {
    const { identityOf } = await startProvider();
    assert.deepEqual(await identityOf('ak_user'), { userId: 'user_1', sessionId: null });
  });

  it('refuses an unknown key, the key of an organization and a made-up token', async () => {
    const { identityOf } = await startProvider();
    for (const token of ['ak_unknown', 'ak_org', 'not-a-token']) {
      assert.equal(await identityOf(token), null, token);
    }
  });

  it('refuses a key for the live connection', async () => {
    const { provider } = await startProvider();
    const upgrade = {
      url: '/api/ws',
      method: 'GET',
      headers: { host: 'vu.place', authorization: 'Bearer ak_user' },
    } as IncomingMessage;
    assert.equal(await provider.authenticateUpgrade!(upgrade), undefined);
  });
});
