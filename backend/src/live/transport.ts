import type { Server } from 'node:http';
import {
  DEFAULT_CHECK_INTERVAL_MS,
  DEFAULT_IDLE_MS,
  DEFAULT_PONG_TIMEOUT_MS,
  LivenessTracker,
  startLivenessCheck,
} from './liveness.js';
import { attachGateway, type GatewayOptions } from './gateway.js';
import { ConnectionRegistry, type Connection, type RegistryOptions } from './registry.js';

export interface LiveTransportOptions extends GatewayOptions, RegistryOptions {
  liveness?: {
    idleMs: number;
    pongTimeoutMs: number;
    intervalMs: number;
  };
  // Called right after a connection is registered, with the URL of the upgrade request.
  // Runs in the same synchronous step as the registration, so no broadcast comes in between.
  onConnect?(connection: Connection, url: URL): void;
  // Called for every text message a client sends
  onMessage?(connection: Connection, data: string): void;
  // Called once a connection has closed and left the registry
  onDisconnect?(connection: Connection): void;
}

export function attachLiveTransport(
  server: Server,
  options: LiveTransportOptions
): {
  registry: ConnectionRegistry;
  close(): void;
} {
  const connections = new Map<number, Connection>();

  const liveness = options.liveness ?? {
    idleMs: DEFAULT_IDLE_MS,
    pongTimeoutMs: DEFAULT_PONG_TIMEOUT_MS,
    intervalMs: DEFAULT_CHECK_INTERVAL_MS,
  };

  const tracker = new LivenessTracker({
    idleMs: liveness.idleMs,
    pongTimeoutMs: liveness.pongTimeoutMs,
  });

  const registry = new ConnectionRegistry(
    { maxBufferedBytes: options.maxBufferedBytes, maxBufferedTotal: options.maxBufferedTotal },
    {
      onActivity(connection) {
        tracker.touch(connection.id, Date.now());
      },

      onMessage(connection, data) {
        options.onMessage?.(connection, data);
      },

      onClose(connection) {
        tracker.forget(connection.id);
        connections.delete(connection.id);
        options.onDisconnect?.(connection);
      },

      onOverBudget(dropped, before, after) {
        const mib = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);
        console.warn(
          `WebSocket queues above WS_MAX_BUFFERED_TOTAL: dropped ${dropped} furthest behind, ${mib(before)} → ${mib(after)} MiB in memory`
        );
      },
    }
  );

  const livenessCheck = startLivenessCheck({
    intervalMs: liveness.intervalMs,
    tracker,

    ping(id) {
      const connection = connections.get(id);

      if (connection) {
        registry.ping(connection);
      }
    },

    terminate(id) {
      const connection = connections.get(id);

      if (connection) {
        registry.terminate(connection);
      }
    },
  });

  // Between the batches too: a wave of reconnecting clients gets its catch-ups with send
  const budgetCheck = setInterval(() => registry.enforceBudget(), liveness.intervalMs);
  budgetCheck.unref();

  let closed = false;

  const gateway = attachGateway(
    server,
    options,
    () => registry.size,
    (ws, request) => {
      if (closed) {
        ws.close(1001, 'Server shutting down');
        return;
      }

      const connection = registry.add(ws, request.ip, request.owner);

      connections.set(connection.id, connection);
      tracker.touch(connection.id, Date.now());
      options.onConnect?.(connection, request.url);
    },
    (userId) => registry.countOfUser(userId)
  );

  return {
    registry,

    close(): void {
      if (closed) return;
      closed = true;

      gateway.close();
      livenessCheck.stop();
      clearInterval(budgetCheck);

      registry.closeAll(1001, 'Server shutting down');

      const timer = setTimeout(() => {
        for (const connection of connections.values()) {
          registry.terminate(connection);
        }
      }, 2_000);

      timer.unref();
    },
  };
}
