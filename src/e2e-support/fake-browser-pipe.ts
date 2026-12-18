import { randomBytes } from 'node:crypto';
import net from 'node:net';
import path from 'node:path';

import {
  MAX_PIPE_FRAME_BYTES,
  PipeError,
  type PipeHandler,
  type PipeTransport,
} from '../main/native/browser-pipe';
import { FAKE_ADAPTER_MARKER } from './index';

/**
 * The pipe of the browser bridge over node:net, for tests and the e2e-flags build (ADR 0012): a
 * unix socket, on Windows a named pipe of libuv (see fakePipeName). It keeps the rules of the
 * native server: frames of a 4-byte little-endian length plus 1 to 64 KiB, one answer per frame (a
 * frame before the answer closes the connection with `out-of-turn`), at most four connections, a
 * closed connection ends two seconds later at the latest even if the client keeps its end open
 * (on Windows libuv closes it sooner, once the client has read everything), and a name somebody
 * else listens on already is `squatted`. It has no DACL and no remote-client check; those exist
 * only in the native server. Never part of a release build (FAKE_ADAPTER_MARKER).
 */

const HEADER_BYTES = 4;
const MAX_CONNECTIONS = 4;
/** Like the native server: after `close` the client has two seconds to read and hang up. */
const CLOSE_LINGER_MS = 2_000;

interface Connection {
  socket: net.Socket;
  buffered: Buffer;
  awaitingAnswer: boolean;
  /** Set when this side ends the connection, so its close reason is not `remote`. */
  reason: string | null;
}

/**
 * A fresh name for the fake: a unix socket in `directory`, on Windows a named pipe with a random
 * suffix, because node:net listens on nothing else there.
 */
export function fakePipeName(
  directory: string,
  platform: NodeJS.Platform = process.platform,
): string {
  return platform === 'win32'
    ? `\\\\.\\pipe\\kryptris-fake-${randomBytes(8).toString('hex')}`
    : path.join(directory, 'pipe.sock');
}

export function encodeFrame(payload: Buffer): Buffer {
  const header = Buffer.alloc(HEADER_BYTES);
  header.writeUInt32LE(payload.length, 0);
  return Buffer.concat([header, payload]);
}

export class FakeBrowserPipe implements PipeTransport {
  public readonly marker = FAKE_ADAPTER_MARKER;
  /** Every start, with its name, in order. */
  public readonly starts: string[] = [];
  private server: net.Server | null = null;
  private handler: PipeHandler | null = null;
  private readonly connections = new Map<number, Connection>();
  private nextId = 1;

  public get listening(): boolean {
    return this.server !== null;
  }

  public get openConnections(): number {
    return this.connections.size;
  }

  public async start(name: string, handler: PipeHandler): Promise<void> {
    if (this.server !== null) throw new PipeError('already-running');
    this.starts.push(name);
    const server = net.createServer((socket) => {
      this.accept(socket);
    });
    server.maxConnections = MAX_CONNECTIONS;
    this.server = server;
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(name, () => {
          server.off('error', reject);
          resolve();
        });
      });
    } catch (error) {
      this.server = null;
      const code = (error as { code?: unknown }).code;
      throw new PipeError(code === 'EADDRINUSE' ? 'squatted' : 'unknown-error');
    }
    this.handler = handler;
  }

  public send(connId: number, payload: Buffer): void {
    if (payload.length === 0 || payload.length > MAX_PIPE_FRAME_BYTES) {
      throw new PipeError('invalid-argument');
    }
    if (this.server === null) throw new PipeError('not-running');
    const connection = this.connections.get(connId);
    if (connection === undefined || connection.reason !== null) {
      throw new PipeError('not-connected');
    }
    if (!connection.awaitingAnswer) throw new PipeError('out-of-turn');
    connection.awaitingAnswer = false;
    connection.socket.write(encodeFrame(payload));
  }

  public close(connId: number): void {
    const connection = this.connections.get(connId);
    if (connection === undefined || connection.reason !== null) return;
    connection.reason = 'local';
    connection.socket.end();
    setTimeout(() => connection.socket.destroy(), CLOSE_LINGER_MS).unref();
  }

  public async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.handler = null;
    for (const connection of this.connections.values()) connection.socket.destroy();
    this.connections.clear();
    if (server !== null) await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  private accept(socket: net.Socket): void {
    const id = this.nextId;
    this.nextId += 1;
    const connection: Connection = {
      socket,
      buffered: Buffer.alloc(0),
      awaitingAnswer: false,
      reason: null,
    };
    this.connections.set(id, connection);
    socket.on('data', (chunk: Buffer) => {
      this.receive(id, connection, chunk);
    });
    socket.on('error', () => {
      // 'close' follows and reports the connection as ended.
    });
    socket.on('close', () => {
      if (this.connections.get(id) !== connection) return;
      this.connections.delete(id);
      this.call((handler) => handler.onClose(id, connection.reason ?? 'remote'));
    });
    this.call((handler) => handler.onOpen(id));
  }

  private receive(id: number, connection: Connection, chunk: Buffer): void {
    if (connection.reason !== null) return;
    connection.buffered = Buffer.concat([connection.buffered, chunk]);
    while (connection.buffered.length >= HEADER_BYTES) {
      const length = connection.buffered.readUInt32LE(0);
      if (length === 0 || length > MAX_PIPE_FRAME_BYTES) {
        this.end(connection, 'invalid-frame');
        return;
      }
      if (connection.buffered.length < HEADER_BYTES + length) return;
      const payload = Buffer.from(
        connection.buffered.subarray(HEADER_BYTES, HEADER_BYTES + length),
      );
      connection.buffered = connection.buffered.subarray(HEADER_BYTES + length);
      if (connection.awaitingAnswer) {
        this.end(connection, 'out-of-turn');
        return;
      }
      connection.awaitingAnswer = true;
      this.call((handler) => handler.onFrame(id, payload));
    }
  }

  private end(connection: Connection, reason: string): void {
    connection.reason = reason;
    connection.socket.destroy();
  }

  private call(event: (handler: PipeHandler) => void): void {
    const handler = this.handler;
    if (handler === null) return;
    try {
      event(handler);
    } catch {
      // Like the native adapter: a failing handler never ends the server.
    }
  }
}

/**
 * The relay's side of the fake pipe, for tests: sends frames and reads the answers in order.
 * Marked like every fake ({@link FAKE_ADAPTER_MARKER}).
 */
export class FakePipeClient {
  public readonly marker = FAKE_ADAPTER_MARKER;
  private buffered = Buffer.alloc(0);
  private readonly frames: Buffer[] = [];
  private waiting: Array<{ resolve: (frame: Buffer) => void; reject: (error: Error) => void }> = [];
  private ended = false;
  /** Resolves once the server has closed the connection (or it broke). */
  public readonly closed: Promise<void>;

  private constructor(private readonly socket: net.Socket) {
    this.closed = new Promise((resolve) => {
      socket.on('close', () => {
        this.ended = true;
        for (const waiter of this.waiting) waiter.reject(new Error('closed'));
        this.waiting = [];
        resolve();
      });
    });
    socket.on('error', () => {
      // 'close' follows.
    });
    socket.on('data', (chunk: Buffer) => {
      this.buffered = Buffer.concat([this.buffered, chunk]);
      while (this.buffered.length >= HEADER_BYTES) {
        const length = this.buffered.readUInt32LE(0);
        if (this.buffered.length < HEADER_BYTES + length) return;
        const frame = Buffer.from(this.buffered.subarray(HEADER_BYTES, HEADER_BYTES + length));
        this.buffered = this.buffered.subarray(HEADER_BYTES + length);
        const waiter = this.waiting.shift();
        if (waiter === undefined) this.frames.push(frame);
        else waiter.resolve(frame);
      }
    });
  }

  public static connect(name: string): Promise<FakePipeClient> {
    return new Promise((resolve, reject) => {
      const socket = net.connect(name);
      socket.once('error', reject);
      socket.once('connect', () => {
        socket.off('error', reject);
        resolve(new FakePipeClient(socket));
      });
    });
  }

  public get isClosed(): boolean {
    return this.ended;
  }

  /** Writes raw bytes, for malformed frames. */
  public writeRaw(bytes: Buffer): void {
    this.socket.write(bytes);
  }

  public send(payload: Buffer): void {
    this.socket.write(encodeFrame(payload));
  }

  /** The next frame from the server; rejects once the connection is closed. */
  public next(): Promise<Buffer> {
    const frame = this.frames.shift();
    if (frame !== undefined) return Promise.resolve(frame);
    if (this.ended) return Promise.reject(new Error('closed'));
    return new Promise((resolve, reject) => {
      this.waiting.push({ resolve, reject });
    });
  }

  public end(): void {
    this.socket.end();
  }
}
