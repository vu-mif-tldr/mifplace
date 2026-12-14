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

function addFakeSocket(registry: ConnectionRegistry, ip = '127.0.0.1') {
  const socket = new FakeSocket();
  const connection = registry.add(socket as unknown as WebSocket, ip);

  return { socket, connection };
}

describe('ConnectionRegistry', () => {
  it('registers connections with unique IDs', () => {
    const registry = new ConnectionRegistry({ maxBufferedBytes: 1024 });

    const first = addFakeSocket(registry);
    const second = addFakeSocket(registry);

    expect(first.connection.id).not.toBe(second.connection.id);
    expect(first.connection.ip).toBe('127.0.0.1');
    expect(first.connection.connectedAt).toEqual(expect.any(Number));
    expect(registry.size).toBe(2);
  });

  it('counts the connections of one user until they have closed', () => {
    const registry = new ConnectionRegistry({ maxBufferedBytes: 1024 });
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
    const registry = new ConnectionRegistry({ maxBufferedBytes: 1024 });

    const first = addFakeSocket(registry);
    const second = addFakeSocket(registry);

    registry.send(first.connection, 'hello');

    expect(first.socket.send).toHaveBeenCalledWith('hello', { binary: false });
    expect(second.socket.send).not.toHaveBeenCalled();
  });

  it('broadcasts one Buffer of the text to every open connection, as a text frame', () => {
    const registry = new ConnectionRegistry({ maxBufferedBytes: 1024 });

    const first = addFakeSocket(registry);
    const second = addFakeSocket(registry);

    registry.broadcast('pixels');

    const [[frame, options]] = first.socket.send.mock.calls;
    expect(frame).toEqual(Buffer.from('pixels'));
    expect(options).toEqual({ binary: false });
    // The same bytes for both, not a copy each (MP-164)
    expect(second.socket.send).toHaveBeenCalledWith(frame, { binary: false });
    expect(second.socket.send.mock.calls[0][0]).toBe(frame);
  });

  it('does not send to a socket that is not open', () => {
    const registry = new ConnectionRegistry({ maxBufferedBytes: 1024 });
    const { socket, connection } = addFakeSocket(registry);

    socket.readyState = WebSocket.CLOSING;

    registry.send(connection, 'hello');
    registry.ping(connection);

    expect(socket.send).not.toHaveBeenCalled();
    expect(socket.ping).not.toHaveBeenCalled();
  });

  it('drops a slow client and updates statistics', () => {
    const registry = new ConnectionRegistry({ maxBufferedBytes: 100 });
    const { socket, connection } = addFakeSocket(registry);

    socket.bufferedAmount = 101;

    registry.send(connection, 'hello');

    expect(socket.send).not.toHaveBeenCalled();
    expect(socket.terminate).toHaveBeenCalledOnce();
    expect(registry.stats()).toEqual({
      open: 0,
      buffered: 0,
      slowDropped: 1,
      terminated: 1,
    });
  });

  it('sums the bytes queued for the open connections', () => {
    const registry = new ConnectionRegistry({ maxBufferedBytes: 100 });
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
    const registry = new ConnectionRegistry({ maxBufferedBytes: 100 });
    const { socket, connection } = addFakeSocket(registry);

    socket.bufferedAmount = 100;

    registry.send(connection, 'hello');

    expect(socket.send).toHaveBeenCalledWith('hello', { binary: false });
    expect(socket.terminate).not.toHaveBeenCalled();
  });

  it('calls message and activity hooks for text messages', () => {
    const onMessage = vi.fn();
    const onActivity = vi.fn();

    const registry = new ConnectionRegistry({ maxBufferedBytes: 1024 }, { onMessage, onActivity });

    const { socket, connection } = addFakeSocket(registry);

    socket.emit('message', Buffer.from('hello'), false);

    expect(onMessage).toHaveBeenCalledWith(connection, 'hello');
    expect(onActivity).toHaveBeenCalledWith(connection);
  });

  it('calls the activity hook when a pong arrives', () => {
    const onActivity = vi.fn();
    const registry = new ConnectionRegistry({ maxBufferedBytes: 1024 }, { onActivity });

    const { socket, connection } = addFakeSocket(registry);

    socket.emit('pong');

    expect(onActivity).toHaveBeenCalledWith(connection);
  });

  it('closes binary messages with code 1003', () => {
    const onMessage = vi.fn();
    const registry = new ConnectionRegistry({ maxBufferedBytes: 1024 }, { onMessage });

    const { socket } = addFakeSocket(registry);

    socket.emit('message', Buffer.from([1, 2, 3]), true);

    expect(socket.close).toHaveBeenCalledWith(1003, 'Binary messages are not supported');
    expect(onMessage).not.toHaveBeenCalled();
  });

  it('terminates a socket when an error occurs', () => {
    const registry = new ConnectionRegistry({ maxBufferedBytes: 1024 });
    const { socket } = addFakeSocket(registry);

    socket.emit('error', new Error('Socket failure'));

    expect(socket.terminate).toHaveBeenCalledOnce();
    expect(registry.size).toBe(0);
  });

  it('removes closed connections and calls onClose', () => {
    const onClose = vi.fn();
    const registry = new ConnectionRegistry({ maxBufferedBytes: 1024 }, { onClose });

    const { socket, connection } = addFakeSocket(registry);

    socket.emit('close', 1000);

    expect(registry.size).toBe(0);
    expect(onClose).toHaveBeenCalledWith(connection, 1000);
  });

  it('pings and closes an open connection', () => {
    const registry = new ConnectionRegistry({ maxBufferedBytes: 1024 });
    const { socket, connection } = addFakeSocket(registry);

    registry.ping(connection);
    registry.close(connection, 1001, 'Server shutdown');

    expect(socket.ping).toHaveBeenCalledOnce();
    expect(socket.close).toHaveBeenCalledWith(1001, 'Server shutdown');
  });

  it('closes all connections', () => {
    const registry = new ConnectionRegistry({ maxBufferedBytes: 1024 });
    const first = addFakeSocket(registry);
    const second = addFakeSocket(registry);

    registry.closeAll(1001, 'Server shutdown');

    expect(first.socket.close).toHaveBeenCalledWith(1001, 'Server shutdown');
    expect(second.socket.close).toHaveBeenCalledWith(1001, 'Server shutdown');
    expect(registry.size).toBe(0);
  });

  it('does not terminate the same connection twice', () => {
    const registry = new ConnectionRegistry({ maxBufferedBytes: 1024 });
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
    const registry = new ConnectionRegistry({ maxBufferedBytes: 100 });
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

    const registry = new ConnectionRegistry({ maxBufferedBytes: 1024 }, { onMessage, onActivity });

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

    const registry = new ConnectionRegistry({ maxBufferedBytes: 1024 }, { onMessage, onActivity });

    const { socket } = addFakeSocket(registry);

    socket.finishClose(1000);

    socket.emit('message', Buffer.from('late message'), false);
    socket.emit('pong');

    expect(onMessage).not.toHaveBeenCalled();
    expect(onActivity).not.toHaveBeenCalled();
    expect(registry.size).toBe(0);
  });

  it('does not send or ping while a connection is closing', () => {
    const registry = new ConnectionRegistry({ maxBufferedBytes: 1024 });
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
    const registry = new ConnectionRegistry({ maxBufferedBytes: 1024 });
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
