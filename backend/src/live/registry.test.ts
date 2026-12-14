import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { ConnectionRegistry } from './registry.js';

class FakeSocket extends EventEmitter {
  readyState: number = WebSocket.OPEN;
  bufferedAmount = 0;
  autoClose = true;

  send = vi.fn();
  ping = vi.fn();

  close = vi.fn((code: number) => {
    this.readyState = WebSocket.CLOSING;

    if (this.autoClose) {
      this.finishClose(code);
    }
  });

  terminate = vi.fn(() => {
    this.readyState = WebSocket.CLOSING;

    if (this.autoClose) {
      this.finishClose(1006);
    }
  });

  finishClose(code: number): void {
    this.readyState = WebSocket.CLOSED;
    this.emit('close', code);
  }
}

// A budget for all the queues together that no test outside its own describe reaches
const NO_BUDGET = 1 << 30;

function addFakeSocket(registry: ConnectionRegistry, ip = '127.0.0.1') {
  const socket = new FakeSocket();
  const connection = registry.add(socket as unknown as WebSocket, ip);

  return { socket, connection };
}

describe('ConnectionRegistry', () => {
  it('registers connections with unique IDs', () => {
    const registry = new ConnectionRegistry({
      maxBufferedBytes: 1024,
      maxBufferedTotal: NO_BUDGET,
    });

    const first = addFakeSocket(registry);
    const second = addFakeSocket(registry);

    expect(first.connection.id).not.toBe(second.connection.id);
    expect(first.connection.ip).toBe('127.0.0.1');
    expect(first.connection.connectedAt).toEqual(expect.any(Number));
    expect(registry.size).toBe(2);
  });

  it('counts the connections of one user until they have closed', () => {
    const registry = new ConnectionRegistry({
      maxBufferedBytes: 1024,
      maxBufferedTotal: NO_BUDGET,
    });
    const owner = (userId: number) => ({ userId, session: 's' });
    const sockets = [7, 7, 8].map((userId) => {
      const socket = new FakeSocket();
      registry.add(socket as unknown as WebSocket, '127.0.0.1', owner(userId));
      return socket;
    });
    addFakeSocket(registry); // a server without accounts: nobody's

    expect(registry.countOfUser(7)).toBe(2);
    expect(registry.countOfUser(8)).toBe(1);
    expect(registry.countOfUser(9)).toBe(0);
    sockets[0].finishClose(1000);
    expect(registry.countOfUser(7)).toBe(1);
  });

  it('sends text to one connection', () => {
    const registry = new ConnectionRegistry({
      maxBufferedBytes: 1024,
      maxBufferedTotal: NO_BUDGET,
    });

    const first = addFakeSocket(registry);
    const second = addFakeSocket(registry);

    registry.send(first.connection, 'hello');

    expect(first.socket.send).toHaveBeenCalledWith('hello', { binary: false });
    expect(second.socket.send).not.toHaveBeenCalled();
  });

  it('broadcasts one Buffer of the text to every open connection, as a text frame', () => {
    const registry = new ConnectionRegistry({
      maxBufferedBytes: 1024,
      maxBufferedTotal: NO_BUDGET,
    });

    const first = addFakeSocket(registry);
    const second = addFakeSocket(registry);

    registry.broadcast('pixels');

    const [[frame, options]] = first.socket.send.mock.calls;
    expect(frame).toEqual(Buffer.from('pixels'));
    expect(options).toEqual({ binary: false });
    // The same bytes for both, not a copy each (MP-164)
    expect(second.socket.send).toHaveBeenCalledWith(frame, { binary: false }, expect.any(Function));
    expect(second.socket.send.mock.calls[0][0]).toBe(frame);
  });

  it('does not send to a socket that is not open', () => {
    const registry = new ConnectionRegistry({
      maxBufferedBytes: 1024,
      maxBufferedTotal: NO_BUDGET,
    });
    const { socket, connection } = addFakeSocket(registry);

    socket.readyState = WebSocket.CLOSING;

    registry.send(connection, 'hello');
    registry.ping(connection);

    expect(socket.send).not.toHaveBeenCalled();
    expect(socket.ping).not.toHaveBeenCalled();
  });

  it('drops a slow client and updates statistics', () => {
    const registry = new ConnectionRegistry({ maxBufferedBytes: 100, maxBufferedTotal: NO_BUDGET });
    const { socket, connection } = addFakeSocket(registry);

    socket.bufferedAmount = 101;

    registry.send(connection, 'hello');

    expect(socket.send).not.toHaveBeenCalled();
    expect(socket.terminate).toHaveBeenCalledOnce();
    expect(registry.stats()).toEqual({
      open: 0,
      buffered: 0,
      bufferedMemory: 0,
      slowDropped: 1,
      overBudgetDropped: 0,
      terminated: 1,
    });
  });

  it('sums the bytes queued for the open connections', () => {
    const registry = new ConnectionRegistry({ maxBufferedBytes: 100, maxBufferedTotal: NO_BUDGET });
    const first = addFakeSocket(registry);
    const second = addFakeSocket(registry);
    const closing = addFakeSocket(registry);
    closing.socket.autoClose = false;

    first.socket.bufferedAmount = 30;
    second.socket.bufferedAmount = 40;
    closing.socket.bufferedAmount = 50;
    registry.close(closing.connection, 1000, 'bye');

    expect(registry.stats()).toMatchObject({ open: 2, buffered: 70 });
  });

  it('allows sending at the buffer limit', () => {
    const registry = new ConnectionRegistry({ maxBufferedBytes: 100, maxBufferedTotal: NO_BUDGET });
    const { socket, connection } = addFakeSocket(registry);

    socket.bufferedAmount = 100;

    registry.send(connection, 'hello');

    expect(socket.send).toHaveBeenCalledWith('hello', { binary: false });
    expect(socket.terminate).not.toHaveBeenCalled();
  });

  it('calls message and activity hooks for text messages', () => {
    const onMessage = vi.fn();
    const onActivity = vi.fn();

    const registry = new ConnectionRegistry(
      { maxBufferedBytes: 1024, maxBufferedTotal: NO_BUDGET },
      { onMessage, onActivity }
    );

    const { socket, connection } = addFakeSocket(registry);

    socket.emit('message', Buffer.from('hello'), false);

    expect(onMessage).toHaveBeenCalledWith(connection, 'hello');
    expect(onActivity).toHaveBeenCalledWith(connection);
  });

  it('calls the activity hook when a pong arrives', () => {
    const onActivity = vi.fn();
    const registry = new ConnectionRegistry(
      { maxBufferedBytes: 1024, maxBufferedTotal: NO_BUDGET },
      { onActivity }
    );

    const { socket, connection } = addFakeSocket(registry);

    socket.emit('pong');

    expect(onActivity).toHaveBeenCalledWith(connection);
  });

  it('closes binary messages with code 1003', () => {
    const onMessage = vi.fn();
    const registry = new ConnectionRegistry(
      { maxBufferedBytes: 1024, maxBufferedTotal: NO_BUDGET },
      { onMessage }
    );

    const { socket } = addFakeSocket(registry);

    socket.emit('message', Buffer.from([1, 2, 3]), true);

    expect(socket.close).toHaveBeenCalledWith(1003, 'Binary messages are not supported');
    expect(onMessage).not.toHaveBeenCalled();
  });

  it('terminates a socket when an error occurs', () => {
    const registry = new ConnectionRegistry({
      maxBufferedBytes: 1024,
      maxBufferedTotal: NO_BUDGET,
    });
    const { socket } = addFakeSocket(registry);

    socket.emit('error', new Error('Socket failure'));

    expect(socket.terminate).toHaveBeenCalledOnce();
    expect(registry.size).toBe(0);
  });

  it('removes closed connections and calls onClose', () => {
    const onClose = vi.fn();
    const registry = new ConnectionRegistry(
      { maxBufferedBytes: 1024, maxBufferedTotal: NO_BUDGET },
      { onClose }
    );

    const { socket, connection } = addFakeSocket(registry);

    socket.emit('close', 1000);

    expect(registry.size).toBe(0);
    expect(onClose).toHaveBeenCalledWith(connection, 1000);
  });

  it('pings and closes an open connection', () => {
    const registry = new ConnectionRegistry({
      maxBufferedBytes: 1024,
      maxBufferedTotal: NO_BUDGET,
    });
    const { socket, connection } = addFakeSocket(registry);

    registry.ping(connection);
    registry.close(connection, 1001, 'Server shutdown');

    expect(socket.ping).toHaveBeenCalledOnce();
    expect(socket.close).toHaveBeenCalledWith(1001, 'Server shutdown');
  });

  it('closes all connections', () => {
    const registry = new ConnectionRegistry({
      maxBufferedBytes: 1024,
      maxBufferedTotal: NO_BUDGET,
    });
    const first = addFakeSocket(registry);
    const second = addFakeSocket(registry);

    registry.closeAll(1001, 'Server shutdown');

    expect(first.socket.close).toHaveBeenCalledWith(1001, 'Server shutdown');
    expect(second.socket.close).toHaveBeenCalledWith(1001, 'Server shutdown');
    expect(registry.size).toBe(0);
  });

  it('does not terminate the same connection twice', () => {
    const registry = new ConnectionRegistry({
      maxBufferedBytes: 1024,
      maxBufferedTotal: NO_BUDGET,
    });
    const { socket, connection } = addFakeSocket(registry);

    socket.autoClose = false;

    registry.terminate(connection);
    registry.terminate(connection);

    expect(socket.terminate).toHaveBeenCalledOnce();
    expect(registry.stats().terminated).toBe(1);
    expect(registry.stats().open).toBe(0);
    expect(registry.size).toBe(1);

    socket.finishClose(1006);

    expect(registry.size).toBe(0);
  });

  it('does not drop a slow client more than once', () => {
    const registry = new ConnectionRegistry({ maxBufferedBytes: 100, maxBufferedTotal: NO_BUDGET });
    const { socket, connection } = addFakeSocket(registry);

    socket.autoClose = false;
    socket.bufferedAmount = 101;

    registry.send(connection, 'first');
    registry.send(connection, 'second');

    expect(socket.terminate).toHaveBeenCalledOnce();
    expect(registry.stats().slowDropped).toBe(1);
    expect(registry.stats().terminated).toBe(1);
  });

  it('ignores messages and pongs after termination starts', () => {
    const onMessage = vi.fn();
    const onActivity = vi.fn();

    const registry = new ConnectionRegistry(
      { maxBufferedBytes: 1024, maxBufferedTotal: NO_BUDGET },
      { onMessage, onActivity }
    );

    const { socket, connection } = addFakeSocket(registry);

    socket.autoClose = false;
    registry.terminate(connection);

    socket.emit('message', Buffer.from('late message'), false);
    socket.emit('pong');

    expect(onMessage).not.toHaveBeenCalled();
    expect(onActivity).not.toHaveBeenCalled();
  });

  it('ignores messages and pongs after a connection closes', () => {
    const onMessage = vi.fn();
    const onActivity = vi.fn();

    const registry = new ConnectionRegistry(
      { maxBufferedBytes: 1024, maxBufferedTotal: NO_BUDGET },
      { onMessage, onActivity }
    );

    const { socket } = addFakeSocket(registry);

    socket.finishClose(1000);

    socket.emit('message', Buffer.from('late message'), false);
    socket.emit('pong');

    expect(onMessage).not.toHaveBeenCalled();
    expect(onActivity).not.toHaveBeenCalled();
    expect(registry.size).toBe(0);
  });

  it('does not send or ping while a connection is closing', () => {
    const registry = new ConnectionRegistry({
      maxBufferedBytes: 1024,
      maxBufferedTotal: NO_BUDGET,
    });
    const { socket, connection } = addFakeSocket(registry);

    socket.autoClose = false;

    registry.close(connection, 1001, 'Server shutdown');
    registry.send(connection, 'late message');
    registry.ping(connection);

    expect(socket.close).toHaveBeenCalledOnce();
    expect(socket.send).not.toHaveBeenCalled();
    expect(socket.ping).not.toHaveBeenCalled();

    socket.finishClose(1001);

    expect(registry.size).toBe(0);
  });
});

describe('ConnectionRegistry.closeWhere', () => {
  it('closes only the connections the test picks and counts them', () => {
    const registry = new ConnectionRegistry({
      maxBufferedBytes: 1024,
      maxBufferedTotal: NO_BUDGET,
    });
    const mine = new FakeSocket();
    const theirs = new FakeSocket();
    const nobody = new FakeSocket();
    const first = registry.add(mine as unknown as WebSocket, '1.1.1.1', {
      userId: 1,
      session: 'a',
    });
    registry.add(theirs as unknown as WebSocket, '1.1.1.1', { userId: 2, session: 'b' });
    // A server without accounts registers connections without an owner
    registry.add(nobody as unknown as WebSocket, '1.1.1.1');
    expect(first.owner).toEqual({ userId: 1, session: 'a' });

    const closed = registry.closeWhere(({ owner }) => owner?.userId === 1, 4401, 'Signed out');
    expect(closed).toBe(1);
    expect(mine.close).toHaveBeenCalledWith(4401, 'Signed out');
    expect(theirs.close).not.toHaveBeenCalled();
    expect(nobody.close).not.toHaveBeenCalled();
    expect(registry.size).toBe(2);
    expect(registry.closeWhere(() => false, 4401, 'Signed out')).toBe(0);

    // A connection whose close handshake is still going on is in the registry, but it is
    // not closed, or counted, a second time
    const slow = new FakeSocket();
    slow.autoClose = false;
    registry.add(slow as unknown as WebSocket, '1.1.1.1', { userId: 3, session: 'c' });
    const isSlow = ({ owner }: { owner?: { userId: number } }) => owner?.userId === 3;
    expect(registry.closeWhere(isSlow, 4401, 'Signed out')).toBe(1);
    expect(registry.closeWhere(isSlow, 4401, 'Signed out')).toBe(0);
    expect(slow.close).toHaveBeenCalledOnce();
  });
});

describe('ConnectionRegistry budget for all the queues together', () => {
  function withQueues(maxBufferedTotal: number, bytes: number[]) {
    const onOverBudget = vi.fn();
    const registry = new ConnectionRegistry(
      { maxBufferedBytes: 1024 * 1024, maxBufferedTotal },
      { onOverBudget }
    );
    const added = bytes.map((amount) => {
      const fake = addFakeSocket(registry);
      fake.socket.bufferedAmount = amount;
      return fake;
    });
    return {
      registry,
      sockets: added.map(({ socket }) => socket),
      connections: added.map(({ connection }) => connection),
      onOverBudget,
    };
  }

  // What ws does once a socket has taken the batch: the callback of the n-th send
  const written = (socket: FakeSocket, n = 0) => (socket.send.mock.calls[n][2] as () => void)();

  it('counts a batch the clients share once', () => {
    const { registry, sockets } = withQueues(150, [0, 0, 0]);

    for (let i = 0; i < 3; i++) registry.broadcast('x'.repeat(40));
    // Each client is three batches behind
    for (const socket of sockets) socket.bufferedAmount = 120;
    registry.enforceBudget();

    for (const socket of sockets) expect(socket.terminate).not.toHaveBeenCalled();
    expect(registry.stats()).toMatchObject({ buffered: 360, bufferedMemory: 120 });
  });

  it('frees a batch when the last queue has written it out', () => {
    const { registry, sockets } = withQueues(NO_BUDGET, [0, 0]);

    registry.broadcast('x'.repeat(40));
    expect(registry.stats().bufferedMemory).toBe(40);

    written(sockets[0]);
    expect(registry.stats().bufferedMemory).toBe(40);
    written(sockets[1]);
    expect(registry.stats().bufferedMemory).toBe(0);
    // A second callback changes nothing
    written(sockets[1]);
    expect(registry.stats().bufferedMemory).toBe(0);
  });

  it('counts what a queue holds of its own beside the batches', () => {
    const { registry, sockets } = withQueues(NO_BUDGET, [150, 0]);
    expect(registry.stats().bufferedMemory).toBe(150);

    registry.broadcast('x'.repeat(40));
    sockets[0].bufferedAmount = 190;
    sockets[1].bufferedAmount = 40;

    expect(registry.stats().bufferedMemory).toBe(190);
  });

  it('frees the batches of a connection that closed without writing them out', () => {
    const { registry, sockets } = withQueues(NO_BUDGET, [0, 0]);

    registry.broadcast('x'.repeat(40));
    sockets[0].finishClose(1006);
    expect(registry.stats().bufferedMemory).toBe(40);
    sockets[1].finishClose(1006);
    expect(registry.stats().bufferedMemory).toBe(0);
    // ws calling back afterwards changes nothing
    written(sockets[0]);
    expect(registry.stats().bufferedMemory).toBe(0);
  });

  it('drops the client furthest behind, which alone holds the oldest batch', () => {
    const { registry, sockets, onOverBudget } = withQueues(100, [0, 0]);

    registry.broadcast('a'.repeat(60));
    written(sockets[1]);
    sockets[0].bufferedAmount = 60;
    // The second batch puts both batches in memory: 120
    registry.broadcast('b'.repeat(60));

    expect(sockets[0].terminate).toHaveBeenCalledOnce();
    expect(sockets[1].terminate).not.toHaveBeenCalled();
    expect(onOverBudget).toHaveBeenCalledWith(1, 120, 60);
    expect(registry.stats()).toMatchObject({ open: 1, bufferedMemory: 60, overBudgetDropped: 1 });
  });

  it('drops nobody while the queues fit', () => {
    const { registry, sockets, onOverBudget } = withQueues(100, [40, 60, 0]);

    registry.enforceBudget();

    for (const socket of sockets) expect(socket.terminate).not.toHaveBeenCalled();
    expect(onOverBudget).not.toHaveBeenCalled();
    expect(registry.stats()).toMatchObject({ open: 3, buffered: 100, overBudgetDropped: 0 });
  });

  it('drops the longest queues first until the rest fit', () => {
    const { registry, sockets, onOverBudget } = withQueues(100, [30, 80, 10, 50, 0]);

    registry.enforceBudget();

    // 170 queued: without 80 there are 90 left
    expect(sockets[1].terminate).toHaveBeenCalledOnce();
    for (const i of [0, 2, 3, 4]) expect(sockets[i].terminate).not.toHaveBeenCalled();
    expect(onOverBudget).toHaveBeenCalledWith(1, 170, 90);
    expect(registry.stats()).toMatchObject({
      open: 4,
      buffered: 90,
      slowDropped: 0,
      overBudgetDropped: 1,
      terminated: 1,
    });
  });

  it('drops as many as it takes', () => {
    const { registry, sockets, onOverBudget } = withQueues(50, [40, 40, 40, 10]);

    registry.enforceBudget();

    const dropped = sockets.filter((socket) => socket.terminate.mock.calls.length > 0);
    expect(dropped).toHaveLength(2);
    expect(sockets[3].terminate).not.toHaveBeenCalled();
    expect(onOverBudget).toHaveBeenCalledWith(2, 130, 50);
    expect(registry.stats().overBudgetDropped).toBe(2);
  });

  it('does not count connections that are already closing', () => {
    const { registry, sockets } = withQueues(100, [90, 20]);
    sockets[0].autoClose = false;
    sockets[0].terminate.mockImplementation(() => {
      sockets[0].readyState = WebSocket.CLOSING;
    });
    registry.enforceBudget();
    expect(sockets[0].terminate).toHaveBeenCalledOnce();

    // Its queue is no longer counted, and it is not dropped a second time
    sockets[1].bufferedAmount = 90;
    registry.enforceBudget();
    expect(sockets[0].terminate).toHaveBeenCalledOnce();
    expect(sockets[1].terminate).not.toHaveBeenCalled();
    expect(registry.stats()).toMatchObject({ open: 1, buffered: 90, overBudgetDropped: 1 });
  });

  it('checks the budget after every broadcast', () => {
    const { registry, sockets } = withQueues(100, [70, 50]);

    registry.broadcast('pixels');

    // Both got the batch, then the longer queue was dropped
    expect(sockets[0].send).toHaveBeenCalledOnce();
    expect(sockets[1].send).toHaveBeenCalledOnce();
    expect(sockets[0].terminate).toHaveBeenCalledOnce();
    expect(sockets[1].terminate).not.toHaveBeenCalled();
  });

  it('leaves small single messages to the timer', () => {
    const { registry, sockets, connections } = withQueues(100, [70, 50]);

    registry.send(connections[0], 'online');

    expect(sockets[0].send).toHaveBeenCalledOnce();
    expect(sockets[0].terminate).not.toHaveBeenCalled();
  });

  it('checks the budget after a large single message, a catch-up', () => {
    const { registry, sockets, connections } = withQueues(30_000, [20_000, 0]);

    const catchUp = 'x'.repeat(16 * 1024);
    registry.send(connections[1], catchUp);
    // ws counts it in the queue at once
    sockets[1].bufferedAmount = catchUp.length;
    registry.send(connections[1], catchUp);

    expect(sockets[0].terminate).toHaveBeenCalledOnce();
    expect(sockets[1].terminate).not.toHaveBeenCalled();
  });
});
