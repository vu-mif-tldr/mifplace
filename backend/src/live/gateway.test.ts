import http, { type IncomingMessage } from 'node:http';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { attachGateway, clientIpOf, type GatewayOptions, type TrustProxy } from './gateway.js';
import { rejections } from '../rejections.js';

const defaultOptions: GatewayOptions = {
  path: '/api/ws',
  maxConnections: 10,
  allowedOrigins: [],
  maxPayload: 1024,
};

type GatewayHandle = ReturnType<typeof attachGateway>;

type ConnectionHandler = (ws: WebSocket, request: { ip: string; url: URL }) => void;

const servers: http.Server[] = [];
const gateways: GatewayHandle[] = [];
const clients: WebSocket[] = [];

async function createServer(
  overrides: Partial<GatewayOptions> = {},
  currentCount: () => number = () => 0,
  onConnection: ConnectionHandler = () => {},
  countOfUser: (userId: number) => number = () => 0
): Promise<{
  address: string;
  server: http.Server;
  gateway: GatewayHandle;
}> {
  const server = http.createServer();
  servers.push(server);

  const gateway = attachGateway(
    server,
    { ...defaultOptions, ...overrides },
    currentCount,
    onConnection,
    countOfUser
  );

  gateways.push(gateway);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address();

  if (!address || typeof address === 'string') {
    throw new Error('Expected a TCP server address');
  }

  return {
    address: `ws://127.0.0.1:${address.port}`,
    server,
    gateway,
  };
}

function connect(
  address: string,
  options: WebSocket.ClientOptions = {}
): Promise<{
  ws: WebSocket;
  status?: number;
  error?: Error;
}> {
  return new Promise((resolve) => {
    const ws = new WebSocket(address, options);
    clients.push(ws);

    ws.once('open', () => {
      resolve({ ws });
    });

    ws.once('unexpected-response', (_request, response) => {
      const status = response.statusCode;

      response.resume();
      ws.terminate();

      resolve({ ws, status });
    });

    ws.once('error', (error: Error) => {
      resolve({ ws, error });
    });
  });
}

afterEach(async () => {
  for (const ws of clients.splice(0)) {
    ws.on('error', () => {});
    ws.terminate();
  }

  for (const gateway of gateways.splice(0)) {
    gateway.close();
  }

  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => {
            if (error) {
              reject(error);
            } else {
              resolve();
            }
          });
        })
    )
  );

  vi.restoreAllMocks();
});

describe('attachGateway', () => {
  it('destroys the socket for a wrong path', async () => {
    const onConnection = vi.fn<ConnectionHandler>();

    const { address } = await createServer({}, () => 0, onConnection);

    const result = await connect(`${address}/wrong-path`);

    expect(result.error).toBeDefined();
    expect(onConnection).not.toHaveBeenCalled();
  });

  it('rejects a foreign Origin with 403', async () => {
    const onConnection = vi.fn<ConnectionHandler>();

    const { address } = await createServer({}, () => 0, onConnection);

    const result = await connect(`${address}/api/ws`, {
      origin: 'https://foreign.example',
    });

    expect(result.status).toBe(403);
    expect(onConnection).not.toHaveBeenCalled();
  });

  it('rejects connections with 503 when the limit is reached', async () => {
    const onConnection = vi.fn<ConnectionHandler>();

    const { address } = await createServer({ maxConnections: 2 }, () => 2, onConnection);

    const result = await connect(`${address}/api/ws`);

    expect(result.status).toBe(503);
    expect(onConnection).not.toHaveBeenCalled();
  });

  it('accepts a valid request and passes its IP and URL', async () => {
    const onConnection = vi.fn<ConnectionHandler>();

    const { address } = await createServer({}, () => 0, onConnection);

    const result = await connect(`${address}/api/ws?afterEventId=123`);

    expect(result.ws.readyState).toBe(WebSocket.OPEN);
    expect(onConnection).toHaveBeenCalledOnce();

    const [ws, request] = onConnection.mock.calls[0];

    expect(ws).toBeInstanceOf(WebSocket);
    expect(ws.readyState).toBe(WebSocket.OPEN);

    expect(request.ip).toBe('127.0.0.1');
    expect(request.url.pathname).toBe('/api/ws');
    expect(request.url.searchParams.get('afterEventId')).toBe('123');
  });

  it('allows an Origin matching the Host header', async () => {
    const onConnection = vi.fn<ConnectionHandler>();

    const { address } = await createServer({}, () => 0, onConnection);

    const origin = address.replace('ws://', 'http://');

    const result = await connect(`${address}/api/ws`, {
      origin,
    });

    expect(result.ws.readyState).toBe(WebSocket.OPEN);
    expect(onConnection).toHaveBeenCalledOnce();
  });

  it('allows an Origin from allowedOrigins', async () => {
    const onConnection = vi.fn<ConnectionHandler>();

    const { address } = await createServer(
      {
        allowedOrigins: ['https://frontend.example'],
      },
      () => 0,
      onConnection
    );

    const result = await connect(`${address}/api/ws`, {
      origin: 'https://frontend.example',
    });

    expect(result.ws.readyState).toBe(WebSocket.OPEN);
    expect(onConnection).toHaveBeenCalledOnce();
  });

  it('allows requests without an Origin header', async () => {
    const onConnection = vi.fn<ConnectionHandler>();

    const { address } = await createServer({}, () => 0, onConnection);

    const result = await connect(`${address}/api/ws`);

    expect(result.ws.readyState).toBe(WebSocket.OPEN);
    expect(onConnection).toHaveBeenCalledOnce();
  });

  it('ignores X-Forwarded-For when no proxy is trusted', async () => {
    const onConnection = vi.fn<ConnectionHandler>();

    const { address } = await createServer({}, () => 0, onConnection);

    const result = await connect(`${address}/api/ws`, {
      headers: { 'X-Forwarded-For': '203.0.113.42' },
    });

    expect(result.ws.readyState).toBe(WebSocket.OPEN);
    expect(onConnection.mock.calls[0][1].ip).toBe('127.0.0.1');
  });

  it('takes the address the trusted proxy appended, not a forged first entry', async () => {
    const onConnection = vi.fn<ConnectionHandler>();

    const { address } = await createServer(
      { trustProxy: trustOf('loopback') },
      () => 0,
      onConnection
    );

    await connect(`${address}/api/ws`, {
      headers: { 'X-Forwarded-For': '198.51.100.66, 203.0.113.42' },
    });

    expect(onConnection.mock.calls[0][1].ip).toBe('203.0.113.42');
  });

  it('removes the upgrade listener after close()', async () => {
    const onConnection = vi.fn<ConnectionHandler>();

    const { server, gateway } = await createServer({}, () => 0, onConnection);

    expect(server.listenerCount('upgrade')).toBe(1);

    gateway.close();

    expect(server.listenerCount('upgrade')).toBe(0);
    expect(onConnection).not.toHaveBeenCalled();
  });

  it('closes a client that sends a message larger than maxPayload', async () => {
    const onConnection = vi.fn<ConnectionHandler>();

    const { address } = await createServer({ maxPayload: 16 }, () => 0, onConnection);

    const result = await connect(`${address}/api/ws`);

    expect(result.ws.readyState).toBe(WebSocket.OPEN);
    expect(onConnection).toHaveBeenCalledOnce();

    const closeCode = new Promise<number>((resolve) => {
      result.ws.once('close', (code) => resolve(code));
    });

    // 32 bytes exceeds the configured 16-byte limit.
    result.ws.send('x'.repeat(32));

    // ws terminates the connection after rejecting the oversized frame.
    expect(await closeCode).toBe(1009);
  });
});

// The "trust proxy fn" Express compiles from a TRUST_PROXY value, as boot.ts passes it
function trustOf(value: boolean | number | string): TrustProxy {
  return express().set('trust proxy', value).get('trust proxy fn') as TrustProxy;
}

// An upgrade request as it reaches the gateway, from the given peer
function upgradeFrom(peer: string, forwardedFor?: string): IncomingMessage {
  return {
    socket: { remoteAddress: peer },
    headers: forwardedFor === undefined ? {} : { 'x-forwarded-for': forwardedFor },
  } as unknown as IncomingMessage;
}

describe('clientIpOf', () => {
  it('takes the peer and ignores the header with TRUST_PROXY unset', () => {
    expect(clientIpOf(upgradeFrom('172.18.0.1', '203.0.113.42'), trustOf(false))).toBe(
      '172.18.0.1'
    );
    expect(clientIpOf(upgradeFrom('172.18.0.1', '203.0.113.42'))).toBe('172.18.0.1');
  });

  it('takes the address from the header of a proxy on the Docker network (uniquelocal)', () => {
    // Caddy on the host reaches the container through the Docker bridge: a private peer
    const trust = trustOf('uniquelocal');

    expect(clientIpOf(upgradeFrom('172.18.0.1', '203.0.113.42'), trust)).toBe('203.0.113.42');
    expect(clientIpOf(upgradeFrom('::ffff:172.18.0.1', '203.0.113.42'), trust)).toBe(
      '203.0.113.42'
    );
  });

  it('ignores the header of a peer that is not trusted', () => {
    const trust = trustOf('uniquelocal');

    expect(clientIpOf(upgradeFrom('198.51.100.25', '203.0.113.42'), trust)).toBe('198.51.100.25');
  });

  it('skips only the trusted hops of the header, from the right', () => {
    const forged = '198.51.100.66, 203.0.113.42';

    expect(clientIpOf(upgradeFrom('172.18.0.1', forged), trustOf('uniquelocal'))).toBe(
      '203.0.113.42'
    );
    // A number of hops trusts that many proxies, whatever their addresses
    expect(clientIpOf(upgradeFrom('172.18.0.1', forged), trustOf(1))).toBe('203.0.113.42');
    expect(clientIpOf(upgradeFrom('172.18.0.1', forged), trustOf(2))).toBe('198.51.100.66');
  });

  it('says unknown when the socket has already closed', () => {
    const request = { socket: {}, headers: {} } as unknown as IncomingMessage;

    expect(clientIpOf(request)).toBe('unknown');
  });
});

describe('the gateway and Express', () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map(
        (server) =>
          new Promise<void>((resolve) => {
            server.closeAllConnections();
            server.close(() => resolve());
          })
      )
    );
  });

  it('give a connection the same client address as req.ip of an HTTP request', async () => {
    const app = express();
    app.set('trust proxy', 'loopback');
    app.get('/ip', (req, res) => {
      res.send(req.ip);
    });

    const server = http.createServer(app);
    servers.push(server);
    const ips: string[] = [];
    const gateway = attachGateway(
      server,
      { ...defaultOptions, trustProxy: app.get('trust proxy fn') as TrustProxy },
      () => 0,
      (ws, request) => {
        ips.push(request.ip);
        ws.close();
      }
    );
    server.on('close', () => gateway.close());

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };

    for (const header of ['203.0.113.42', '198.51.100.66, 203.0.113.42', undefined]) {
      const headers: Record<string, string> = header ? { 'X-Forwarded-For': header } : {};
      const httpIp = await (await fetch(`http://127.0.0.1:${port}/ip`, { headers })).text();

      const ws = new WebSocket(`ws://127.0.0.1:${port}/api/ws`, { headers });
      await new Promise((resolve) => ws.once('close', resolve));

      expect(ips[ips.length - 1]).toBe(httpIp);
    }
    expect(ips).toEqual(['203.0.113.42', '203.0.113.42', '127.0.0.1']);
  });
});

describe('attachGateway with accounts', () => {
  const owner = { userId: 7, session: 's'.repeat(64) };
  // Knows one session, by the cookie of the upgrade request
  const authenticate = (cookie: string | undefined) =>
    cookie === 'session=abc' ? owner : undefined;

  it('refuses an upgrade without a session with 401', async () => {
    const onConnection = vi.fn<ConnectionHandler>();
    const { address } = await createServer({ authenticate }, () => 0, onConnection);

    expect((await connect(`${address}/api/ws`)).status).toBe(401);
    const stale = await connect(`${address}/api/ws`, { headers: { cookie: 'session=old' } });
    expect(stale.status).toBe(401);
    expect(onConnection).not.toHaveBeenCalled();
  });

  it('lets a signed-in visitor in and says whose connection it is', async () => {
    const onConnection = vi.fn<ConnectionHandler>();
    const { address } = await createServer({ authenticate }, () => 0, onConnection);

    const result = await connect(`${address}/api/ws`, { headers: { cookie: 'session=abc' } });
    expect(result.status).toBeUndefined();
    expect(result.error).toBeUndefined();
    expect(onConnection).toHaveBeenCalledOnce();
    const request = onConnection.mock.calls[0][1] as { owner?: typeof owner };
    expect(request.owner).toEqual(owner);
  });

  it('answers 503 and stays up when the session cannot be checked', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let broken = true;
    const flaky = (cookie: string | undefined) => {
      if (broken) throw new Error('database is locked');
      return authenticate(cookie);
    };
    const { address } = await createServer({ authenticate: flaky });
    const options = { headers: { cookie: 'session=abc' } };

    expect((await connect(`${address}/api/ws`, options)).status).toBe(503);
    // The server is still there for the next visitor
    broken = false;
    expect((await connect(`${address}/api/ws`, options)).status).toBeUndefined();
  });

  it('refuses a user above maxConnectionsPerUser with 429 and logs it', async () => {
    const log = vi.spyOn(rejections, 'log').mockReturnValue(true);
    const onConnection = vi.fn<ConnectionHandler>();
    let open = 2;
    const { address } = await createServer(
      { authenticate, maxConnectionsPerUser: 2 },
      () => open,
      onConnection,
      (userId) => (userId === owner.userId ? open : 0)
    );
    const options = { headers: { cookie: 'session=abc' } };

    expect((await connect(`${address}/api/ws`, options)).status).toBe(429);
    expect(onConnection).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(
      429,
      'GET',
      '/api/ws',
      'WS_MAX_CONNECTIONS_PER_USER',
      'user 7'
    );
    // One of them closed: room again
    open = 1;
    expect((await connect(`${address}/api/ws`, options)).status).toBeUndefined();
    expect(onConnection).toHaveBeenCalledOnce();
  });

  it('answers 401 before it counts the connections', async () => {
    const { address } = await createServer({ authenticate, maxConnections: 1 }, () => 1);
    expect((await connect(`${address}/api/ws`)).status).toBe(401);
    const signedIn = await connect(`${address}/api/ws`, { headers: { cookie: 'session=abc' } });
    expect(signedIn.status).toBe(503);
  });
});
