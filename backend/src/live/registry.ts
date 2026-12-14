import WebSocket, { type RawData } from 'ws';

// Whose connection it is: the user and the session (the hash of its token) of the upgrade
// request. Absent on a server without accounts.
export interface ConnectionOwner {
  userId: number;
  session: string;
}

export interface Connection {
  readonly id: number;
  readonly ip: string;
  readonly connectedAt: number;
  readonly owner?: ConnectionOwner;
}

export interface RegistryHooks {
  onMessage?(connection: Connection, data: string): void;
  onActivity?(connection: Connection): void;
  onClose?(connection: Connection, code: number): void;
  // The queues took more memory than the budget: how many connections were dropped, and the
  // bytes in memory before and after
  onOverBudget?(dropped: number, memoryBefore: number, memoryAfter: number): void;
}

export interface RegistryOptions {
  // A connection with more bytes queued than this is dropped as slow (WS_MAX_BUFFERED_BYTES)
  maxBufferedBytes: number;
  // The memory the queues of all the connections may take together, a shared batch counted once;
  // above it the connections furthest behind are dropped until the rest fit
  // (WS_MAX_BUFFERED_TOTAL, MP-164)
  maxBufferedTotal: number;
}

// Without it ws sends a Buffer as a binary frame
const TEXT = { binary: false };

// A single message this long makes send check the budget: a catch-up of some 800 events. The
// check walks every connection, so the online counts, sent to everyone, do not trigger it.
const CHECK_BUDGET_AFTER = 16 * 1024;

// A broadcast batch: one Buffer in the queues of every client that has not written it out yet
type SharedFrame = {
  bytes: number;
  // How many queues hold it; at 0 nobody refers to it any more
  holders: number;
};

type RegisteredConnection = {
  connection: Connection;
  ws: WebSocket;
  terminating: boolean;
  // The shared batches in this connection's queue, and their bytes: the rest of its
  // bufferedAmount is its own (catch-ups, online counts)
  frames: Set<SharedFrame>;
  sharedBytes: number;
};

export class ConnectionRegistry {
  private readonly connections = new Map<number, RegisteredConnection>();
  private nextId = 1;
  private slowDropped = 0;
  private overBudgetDropped = 0;
  private terminated = 0;
  // The bytes of the shared batches some queue still holds, each counted once
  private sharedMemory = 0;

  constructor(
    private readonly options: RegistryOptions,
    private readonly hooks: RegistryHooks = {}
  ) {}

  add(ws: WebSocket, ip: string, owner?: ConnectionOwner): Connection {
    const connection: Connection = {
      id: this.nextId++,
      ip,
      connectedAt: Date.now(),
      owner,
    };

    const entry: RegisteredConnection = {
      connection,
      ws,
      terminating: false,
      frames: new Set(),
      sharedBytes: 0,
    };

    this.connections.set(connection.id, entry);

    ws.on('message', (data: RawData, isBinary: boolean) => {
      if (!this.isActive(entry)) {
        return;
      }

      if (isBinary) {
        this.close(connection, 1003, 'Binary messages are not supported');
        return;
      }

      this.hooks.onActivity?.(connection);
      this.hooks.onMessage?.(connection, data.toString());
    });

    ws.on('pong', () => {
      if (this.isActive(entry)) {
        this.hooks.onActivity?.(connection);
      }
    });

    ws.on('error', () => {
      this.terminate(connection);
    });

    ws.on('close', (code: number) => {
      // ws may not call back the sends a closed socket never wrote
      this.releaseAll(entry);

      if (!this.connections.delete(connection.id)) {
        return;
      }

      this.hooks.onClose?.(connection, code);
    });

    return connection;
  }

  private isActive(entry: RegisteredConnection): boolean {
    return (
      this.connections.get(entry.connection.id) === entry &&
      !entry.terminating &&
      entry.ws.readyState === WebSocket.OPEN
    );
  }

  // A message of its own for one client. A large one (a catch-up) is checked against the budget
  // at once: a wave of reconnecting clients gets theirs between the batches.
  send(connection: Connection, data: string): void {
    const entry = this.connections.get(connection.id);

    if (entry && this.writable(entry)) {
      entry.ws.send(data, TEXT);
      if (data.length >= CHECK_BUDGET_AFTER) this.enforceBudget();
    }
  }

  // Open and not too far behind; a connection with more than maxBufferedBytes queued is dropped
  private writable(entry: RegisteredConnection): boolean {
    if (!this.isActive(entry)) {
      return false;
    }

    if (entry.ws.bufferedAmount > this.options.maxBufferedBytes) {
      this.slowDropped++;
      this.terminate(entry.connection);
      return false;
    }

    return true;
  }

  // Encoded once for all clients (MP-164). ws queues a Buffer without copying it, and Node hands
  // it to the socket by reference, so every client that has not sent it yet holds the same bytes.
  // A string would be turned into bytes on the way to each socket, a copy per client. ws calls
  // back once a client's socket has taken the batch: then that queue no longer holds it.
  broadcast(data: string): void {
    const buffer = Buffer.from(data);
    const frame: SharedFrame = { bytes: buffer.length, holders: 0 };
    this.sharedMemory += frame.bytes;

    for (const entry of this.connections.values()) {
      if (!this.writable(entry)) continue;
      entry.frames.add(frame);
      entry.sharedBytes += frame.bytes;
      frame.holders++;
      entry.ws.send(buffer, TEXT, () => this.release(entry, frame));
    }

    if (frame.holders === 0) this.sharedMemory -= frame.bytes;
    this.enforceBudget();
  }

  // The batch left this connection's queue (written out, or the socket is gone). Returns the
  // bytes that left memory: the batch's, if no other queue holds it.
  private release(entry: RegisteredConnection, frame: SharedFrame): number {
    if (!entry.frames.delete(frame)) return 0;
    entry.sharedBytes -= frame.bytes;
    frame.holders--;
    if (frame.holders > 0) return 0;
    this.sharedMemory -= frame.bytes;
    return frame.bytes;
  }

  private releaseAll(entry: RegisteredConnection): number {
    let freed = 0;
    for (const frame of entry.frames) freed += this.release(entry, frame);
    return freed;
  }

  // The bytes a connection's queue holds of its own: bufferedAmount without the shared batches
  private ownBytes(entry: RegisteredConnection): number {
    return Math.max(0, entry.ws.bufferedAmount - entry.sharedBytes);
  }

  // Drops the connections furthest behind until the queues of all of them take no more memory
  // than maxBufferedTotal: what each holds of its own, and every shared batch once. Clients that
  // are all behind on the same batches cost those batches once and are left alone. A dropped
  // client reconnects and catches up from the log like after any lost connection. Called after
  // every broadcast, after a large send and by the transport on a timer.
  enforceBudget(): void {
    let memory = this.sharedMemory;
    const queues: { entry: RegisteredConnection; bytes: number }[] = [];

    for (const entry of this.connections.values()) {
      if (!this.isActive(entry)) continue;
      const bytes = entry.ws.bufferedAmount;
      if (bytes === 0) continue;
      memory += this.ownBytes(entry);
      queues.push({ entry, bytes });
    }

    if (memory <= this.options.maxBufferedTotal) return;

    const before = memory;
    let dropped = 0;
    // Furthest behind first: they hold their own bytes and the oldest batches, which the
    // others have written out already
    queues.sort((a, b) => b.bytes - a.bytes);
    for (const { entry } of queues) {
      if (memory <= this.options.maxBufferedTotal) break;
      memory -= this.ownBytes(entry) + this.releaseAll(entry);
      this.terminate(entry.connection);
      dropped++;
    }
    this.overBudgetDropped += dropped;
    this.hooks.onOverBudget?.(dropped, before, memory);
  }

  ping(connection: Connection): void {
    const entry = this.connections.get(connection.id);

    if (entry && this.isActive(entry)) {
      entry.ws.ping();
    }
  }

  // Starts closing an open connection. False if it is unknown or already closing: it stays
  // in the registry until its close handshake is over.
  close(connection: Connection, code: number, reason: string): boolean {
    const entry = this.connections.get(connection.id);

    if (!entry || !this.isActive(entry)) {
      return false;
    }

    entry.ws.close(code, reason);
    return true;
  }

  terminate(connection: Connection): void {
    const entry = this.connections.get(connection.id);

    if (!entry || entry.terminating) {
      return;
    }

    entry.terminating = true;
    this.terminated++;
    // The socket and its queue are gone at once
    this.releaseAll(entry);
    entry.ws.terminate();
  }

  // Closes the connections the test picks and returns how many.
  closeWhere(matches: (connection: Connection) => boolean, code: number, reason: string): number {
    let closed = 0;
    for (const { connection } of this.connections.values()) {
      // One that is already closing (its session ended a moment ago) is not closed twice
      if (matches(connection) && this.close(connection, code, reason)) closed++;
    }
    return closed;
  }

  closeAll(code: number, reason: string): void {
    for (const { connection } of this.connections.values()) {
      this.close(connection, code, reason);
    }
  }

  // The connections of one user, also those still closing
  countOfUser(userId: number): number {
    let count = 0;
    for (const { connection } of this.connections.values()) {
      if (connection.owner?.userId === userId) count++;
    }
    return count;
  }

  get size(): number {
    return this.connections.size;
  }

  // buffered: the bytes queued for the open connections and not yet written to their sockets,
  // summed as each client counts them: a batch once per client.
  // bufferedMemory: the memory those queues take, a shared batch counted once (the budget's).
  // overBudgetDropped: the connections enforceBudget dropped.
  stats(): {
    open: number;
    buffered: number;
    bufferedMemory: number;
    slowDropped: number;
    overBudgetDropped: number;
    terminated: number;
  } {
    let open = 0;
    let buffered = 0;
    let bufferedMemory = this.sharedMemory;

    for (const entry of this.connections.values()) {
      if (this.isActive(entry)) {
        open++;
        buffered += entry.ws.bufferedAmount;
        bufferedMemory += this.ownBytes(entry);
      }
    }

    return {
      open,
      buffered,
      bufferedMemory,
      slowDropped: this.slowDropped,
      overBudgetDropped: this.overBudgetDropped,
      terminated: this.terminated,
    };
  }
}
