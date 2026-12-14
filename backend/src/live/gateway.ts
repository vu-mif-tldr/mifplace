import http, { type IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';
import proxyaddr from 'proxy-addr';
import WebSocket, { WebSocketServer } from 'ws';
import { isAllowedOrigin } from '../origin.js';
import { rejections } from '../rejections.js';
import type { ConnectionOwner } from './registry.js';

export interface GatewayOptions {
  path: string;
  maxConnections: number;
  // Live connections of one signed-in user (tabs, devices); above it an upgrade gets 429.
  // Left out, no limit per user.
  maxConnectionsPerUser?: number;
  allowedOrigins: string[];
  maxPayload: number;
  // Which proxies may set X-Forwarded-For: the "trust proxy fn" of the Express app (TRUST_PROXY),
  // so a connection gets the same client address as req.ip of an HTTP request. Left out, no
  // proxy is trusted: the address of the peer, the header is ignored.
  trustProxy?: TrustProxy;
  // Who the upgrade request comes from; undefined refuses it with 401.
  // Left out, anyone may connect (a server without accounts).
  authenticate?: (
    cookieHeader: string | undefined,
    request: IncomingMessage
  ) => ConnectionOwner | undefined | Promise<ConnectionOwner | undefined>;
}

// Says whether the address at the given hop (0 is the peer) is a proxy we trust
export type TrustProxy = (address: string, hop: number) => boolean;

const trustNobody: TrustProxy = () => false;

// The client address of an upgrade request, worked out as Express works out req.ip: from the
// right of X-Forwarded-For, skipping the trusted proxies, so a client cannot choose it by putting
// an address of its own first in the header.
export function clientIpOf(request: IncomingMessage, trust: TrustProxy = trustNobody): string {
  // The types say string, but the address of a socket that has already closed is undefined
  const ip: string | undefined = proxyaddr(request, trust);
  return ip ?? 'unknown';
}

export function attachGateway(
  server: http.Server,
  options: GatewayOptions,
  currentCount: () => number,
  onConnection: (ws: WebSocket, request: { ip: string; url: URL; owner?: ConnectionOwner }) => void,
  // The open connections of one user, for maxConnectionsPerUser
  countOfUser: (userId: number) => number = () => 0
): { close(): void } {
  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: options.maxPayload,
  });

  function reject(socket: Socket, status: number, message: string): void {
    if (!socket.writable) {
      socket.destroy();
      return;
    }

    socket.end(
      `HTTP/1.1 ${status} ${message}\r\n` +
        'Connection: close\r\n' +
        'Content-Length: 0\r\n' +
        '\r\n'
    );
  }

  async function handleUpgrade(
    request: IncomingMessage,
    socket: Socket,
    head: Buffer
  ): Promise<void> {
    let url: URL;

    try {
      url = new URL(request.url ?? '/', 'http://localhost');
    } catch {
      socket.destroy();
      return;
    }

    // Reject upgrades on other paths.
    if (url.pathname !== options.path) {
      socket.destroy();
      return;
    }

    // Reject unauthorized origins.
    if (!isAllowedOrigin(request.headers.origin, request.headers.host, options.allowedOrigins)) {
      reject(socket, 403, 'Forbidden');
      return;
    }

    // Only a signed-in visitor may connect.
    let owner: ConnectionOwner | undefined;
    try {
      owner = await options.authenticate?.(request.headers.cookie, request);
    } catch (error) {
      // The lookup reads the database or verifies the Clerk session. Unlike in a route,
      // nothing catches an error thrown in an upgrade handler: it would take the process down.
      console.error('Live connection: the session could not be checked:', error);
      reject(socket, 503, 'Service Unavailable');
      return;
    }
    if (socket.destroyed || !socket.writable) return;
    if (options.authenticate && !owner) {
      reject(socket, 401, 'Unauthorized');
      return;
    }

    const ip = clientIpOf(request, options.trustProxy);

    // Enforce the connection limits: of the server, then of one user, so one account cannot
    // take the connections of everybody else. Logged like a rate limit (rejections.ts).
    if (currentCount() >= options.maxConnections) {
      const client = owner ? `user ${owner.userId}` : `ip ${ip}`;
      rejections.log(503, 'GET', options.path, 'WS_MAX_CONNECTIONS', client);
      reject(socket, 503, 'Service Unavailable');
      return;
    }
    const perUser = options.maxConnectionsPerUser;
    if (owner && perUser !== undefined && countOfUser(owner.userId) >= perUser) {
      rejections.log(
        429,
        'GET',
        options.path,
        'WS_MAX_CONNECTIONS_PER_USER',
        `user ${owner.userId}`
      );
      reject(socket, 429, 'Too Many Requests');
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      // Prevent an unhandled WebSocket error when Gateway
      // is used without a ConnectionRegistry.
      //
      // If Registry has installed its own error listener,
      // Registry is responsible for terminating the socket
      // and updating its statistics.
      ws.on('error', () => {
        if (ws.listenerCount('error') === 1) {
          ws.terminate();
        }
      });

      onConnection(ws, { ip, url, owner });
    });
  }

  const onUpgrade = (request: IncomingMessage, socket: Socket, head: Buffer) => {
    void handleUpgrade(request, socket, head);
  };
  server.on('upgrade', onUpgrade);

  return {
    close(): void {
      server.off('upgrade', onUpgrade);
      wss.close();
    },
  };
}
