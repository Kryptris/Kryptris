import { mkdtemp, rm } from 'node:fs/promises';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installDiagnosticSink } from '../../src/main/diagnostics/diagnostics';
import {
  adaptNativePipe,
  browserPipeName,
  createBrowserPipeLoader,
  MAX_PIPE_FRAME_BYTES,
  PipeError,
  type PipeHandler,
} from '../../src/main/native/browser-pipe';
import { NATIVE_MODULE_FILE } from '../../src/main/native/native-module';
import { BROWSER_BRIDGE_AVAILABLE, PIPE_PREFIX } from '../../src/shared/features.generated';
import {
  encodeFrame,
  FakeBrowserPipe,
  FakePipeClient,
  fakePipeName,
} from '../../src/e2e-support/fake-browser-pipe';

// ADR 0012: the pipe of the browser bridge. The native server exists only on Windows (CI smoke:
// scripts/pipe-smoke.mjs); here the adapter, the loader, the name and the node:net fake.

type NativeEvent = { kind: string; connId: number; data: Buffer; reason: string };

function nativeModule() {
  let listener: ((event: NativeEvent) => void) | null = null;
  const native = {
    pipeStart: vi.fn((_name: string, onEvent: (event: NativeEvent) => void) => {
      listener = onEvent;
    }),
    pipeSend: vi.fn(),
    pipeClose: vi.fn(),
    pipeStop: vi.fn(),
  };
  const emit = (event: Partial<NativeEvent>) => {
    listener?.({ kind: 'open', connId: 1, data: Buffer.alloc(0), reason: '', ...event });
  };
  return { native, emit };
}

function recorder() {
  const events: string[] = [];
  const frames: Buffer[] = [];
  const handler: PipeHandler = {
    onOpen: (id) => events.push(`open ${id}`),
    onFrame: (id, payload) => {
      events.push(`frame ${id} ${payload.length}`);
      frames.push(payload);
    },
    onClose: (id, reason) => events.push(`close ${id} ${reason}`),
    onError: (reason) => events.push(`error ${reason}`),
  };
  return { events, frames, handler };
}

function sink() {
  const record = vi.fn();
  installDiagnosticSink({ appRoot: process.cwd(), record, recordSync: vi.fn() });
  return record;
}

afterEach(() => {
  installDiagnosticSink(null);
});

describe('browserPipeName', () => {
  it('leitet den Namen wie das Relay ab (gleiche Testwerte wie in kryptris-browser-host)', () => {
    expect(browserPipeName(String.raw`C:\Users\Tester\AppData\Roaming`, 'kryptris-browser-')).toBe(
      String.raw`\\.\pipe\kryptris-browser-91f9c51f472ed1865385fefe93d8d213`,
    );
    expect(browserPipeName(String.raw`c:\USERS\tester\appdata\ROAMING`, 'kryptris-browser-')).toBe(
      String.raw`\\.\pipe\kryptris-browser-91f9c51f472ed1865385fefe93d8d213`,
    );
    // Only A-Z are lowered: Ö stays as it is.
    expect(browserPipeName(String.raw`C:\Users\JÖRG\AppData\Roaming`, 'kryptris-browser-')).toBe(
      String.raw`\\.\pipe\kryptris-browser-f763a69a06b19f329048b7c423767e62`,
    );
  });

  it('nutzt das Präfix der Build-Variante', () => {
    expect(PIPE_PREFIX).toBe('kryptris-browser-');
    expect(browserPipeName('C:\\x')).toMatch(/^\\\\\.\\pipe\\kryptris-browser-[0-9a-f]{32}$/u);
  });
});

describe('Pipe: Laden des nativen Moduls', () => {
  it('lädt in der Release-Variante nie, auch nicht unter Windows', () => {
    expect(BROWSER_BRIDGE_AVAILABLE).toBe(false);
    const dlopen = vi.fn();
    const load = createBrowserPipeLoader({ platform: 'win32', resourcesPath: 'C:\\r', dlopen });
    expect(load()).toBeNull();
    expect(dlopen).not.toHaveBeenCalled();
  });

  it('lädt außerhalb von Windows nie', () => {
    const dlopen = vi.fn();
    expect(createBrowserPipeLoader({ available: true, platform: 'linux', dlopen })()).toBeNull();
    expect(dlopen).not.toHaveBeenCalled();
  });

  it('lädt einmal aus resources/native/ und merkt sich das Ergebnis', () => {
    const { native } = nativeModule();
    const dlopen = vi.fn<(module: { exports: unknown }, filename: string) => void>((module) => {
      module.exports = native;
    });
    const resourcesPath = path.join('C:', 'Programme', 'Kryptris', 'resources');
    const load = createBrowserPipeLoader({
      available: true,
      platform: 'win32',
      resourcesPath,
      dlopen,
    });
    const transport = load();
    expect(transport).not.toBeNull();
    expect(load()).toBe(transport);
    expect(dlopen).toHaveBeenCalledTimes(1);
    expect(dlopen.mock.calls[0]?.[1]).toBe(path.join(resourcesPath, 'native', NATIVE_MODULE_FILE));
  });

  it('meldet fehlende Exporte und Ladefehler nur mit einem Code', () => {
    const record = sink();
    const missing = createBrowserPipeLoader({
      available: true,
      platform: 'win32',
      resourcesPath: 'C:\\r',
      dlopen: (module) => {
        module.exports = { isSupported: () => true };
      },
    });
    expect(missing()).toBeNull();
    expect(record).toHaveBeenCalledWith('browser-pipe.load', undefined, {
      reason: 'missing-exports',
    });
    const failing = createBrowserPipeLoader({
      available: true,
      platform: 'win32',
      resourcesPath: 'C:\\r',
      dlopen: () => {
        throw Object.assign(new Error('C:\\geheim\\pfad'), { code: 'ERR_DLOPEN_FAILED' });
      },
    });
    expect(failing()).toBeNull();
    expect(failing()).toBeNull();
    expect(record).toHaveBeenLastCalledWith('browser-pipe.load', undefined, {
      reason: 'ERR_DLOPEN_FAILED',
    });
    expect(JSON.stringify(record.mock.calls)).not.toContain('geheim');
  });
});

describe('adaptNativePipe', () => {
  it('reicht Ereignisse weiter und verwirft ungültige', async () => {
    const { native, emit } = nativeModule();
    const transport = adaptNativePipe(native);
    const { events, handler } = recorder();
    await transport.start('\\\\.\\pipe\\kryptris-browser-x', handler);
    expect(native.pipeStart).toHaveBeenCalledWith(
      '\\\\.\\pipe\\kryptris-browser-x',
      expect.any(Function),
    );
    emit({ kind: 'open', connId: 3 });
    emit({ kind: 'frame', connId: 3, data: Buffer.from('abc') });
    emit({ kind: 'close', connId: 3, reason: 'remote' });
    emit({ kind: 'error', connId: 0, reason: 'squatted' });
    emit({ kind: 'frame', connId: 3, data: Buffer.alloc(0) });
    emit({ kind: 'frame', connId: 3, data: Buffer.alloc(MAX_PIPE_FRAME_BYTES + 1) });
    emit({ kind: 'open', connId: 0 });
    emit({ kind: 'open', connId: 1.5 });
    emit({ kind: 'surprise', connId: 3 });
    emit({ kind: 'close', connId: 4, reason: '' });
    expect(events).toEqual([
      'open 3',
      'frame 3 3',
      'close 3 remote',
      'error squatted',
      'close 4 unknown',
    ]);
  });

  it('ruft den Handler nach stop() und für einen früheren Start nie mehr auf', async () => {
    const { native, emit } = nativeModule();
    const transport = adaptNativePipe(native);
    const first = recorder();
    await transport.start('a', first.handler);
    const firstListener = native.pipeStart.mock.calls[0]?.[1];
    await transport.stop();
    expect(native.pipeStop).toHaveBeenCalledTimes(1);
    emit({ kind: 'open', connId: 1 });
    const second = recorder();
    await transport.start('a', second.handler);
    firstListener?.({ kind: 'open', connId: 9, data: Buffer.alloc(0), reason: '' });
    emit({ kind: 'open', connId: 2 });
    expect(first.events).toEqual([]);
    expect(second.events).toEqual(['open 2']);
  });

  it('lässt einen Fehler des Handlers nie bis zum nativen Teil durch', async () => {
    const record = sink();
    const { native, emit } = nativeModule();
    const transport = adaptNativePipe(native);
    await transport.start('a', {
      onOpen: () => {
        throw new Error('kaputt');
      },
      onFrame: vi.fn(),
      onClose: vi.fn(),
      onError: vi.fn(),
    });
    expect(() => emit({ kind: 'open', connId: 1 })).not.toThrow();
    expect(record).toHaveBeenCalledWith('browser-bridge.failed', undefined, { reason: 'handler' });
  });

  it('übersetzt Fehler in Codes und prüft die Größe vor dem Senden', async () => {
    const { native } = nativeModule();
    const transport = adaptNativePipe(native);
    native.pipeStart.mockImplementationOnce(() => {
      throw new Error('squatted');
    });
    await expect(transport.start('a', recorder().handler)).rejects.toMatchObject({
      code: 'squatted',
    });
    native.pipeStart.mockImplementationOnce(() => {
      throw new Error('windows-error:0x00000005');
    });
    await expect(transport.start('a', recorder().handler)).rejects.toMatchObject({
      code: 'windows-error:0x00000005',
    });
    await transport.start('a', recorder().handler);
    await expect(transport.start('a', recorder().handler)).rejects.toMatchObject({
      code: 'already-running',
    });
    native.pipeSend.mockImplementationOnce(() => {
      throw new Error('C:\\Pfad mit Daten');
    });
    expect(() => transport.send(1, Buffer.from('x'))).toThrow(new PipeError('unknown-error'));
    native.pipeSend.mockImplementationOnce(() => {
      throw new Error('out-of-turn');
    });
    expect(() => transport.send(1, Buffer.from('x'))).toThrow(new PipeError('out-of-turn'));
    expect(() => transport.send(1, Buffer.alloc(0))).toThrow(new PipeError('invalid-argument'));
    expect(() => transport.send(1, Buffer.alloc(MAX_PIPE_FRAME_BYTES + 1))).toThrow(
      new PipeError('invalid-argument'),
    );
    expect(native.pipeSend).toHaveBeenCalledTimes(2);
    native.pipeClose.mockImplementationOnce(() => {
      throw new Error('not-running');
    });
    expect(() => transport.close(1)).not.toThrow();
  });
});

describe('FakeBrowserPipe (node:net)', () => {
  let directory: string;
  let socketPath: string;
  let pipe: FakeBrowserPipe;
  const clients: FakePipeClient[] = [];

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'kryptris-pipe-'));
    socketPath = fakePipeName(directory);
    pipe = new FakeBrowserPipe();
  });

  afterEach(async () => {
    for (const client of clients.splice(0)) client.end();
    await pipe.stop();
    await rm(directory, { recursive: true, force: true });
  });

  async function connect(): Promise<FakePipeClient> {
    const client = await FakePipeClient.connect(socketPath);
    clients.push(client);
    return client;
  }

  function waitFor(events: string[], entry: string): Promise<void> {
    return vi.waitFor(() => {
      expect(events).toContain(entry);
    });
  }

  it('beantwortet jeden Rahmen genau einmal, auch einen von 64 KiB', async () => {
    const { events, frames, handler } = recorder();
    await pipe.start(socketPath, handler);
    const client = await connect();
    await waitFor(events, 'open 1');
    client.send(Buffer.from('hallo'));
    await waitFor(events, 'frame 1 5');
    expect(frames[0]?.toString()).toBe('hallo');
    expect(() => pipe.send(1, Buffer.from('a'))).not.toThrow();
    expect(() => pipe.send(1, Buffer.from('b'))).toThrow(new PipeError('out-of-turn'));
    expect((await client.next()).toString()).toBe('a');
    const big = Buffer.alloc(MAX_PIPE_FRAME_BYTES, 7);
    client.send(big);
    await waitFor(events, `frame 1 ${MAX_PIPE_FRAME_BYTES}`);
    pipe.send(1, big);
    expect((await client.next()).equals(big)).toBe(true);
  });

  it('schließt bei einem Rahmen außer der Reihe und bei ungültiger Länge', async () => {
    const { events, handler } = recorder();
    await pipe.start(socketPath, handler);
    const first = await connect();
    first.send(Buffer.from('eins'));
    first.send(Buffer.from('zwei'));
    await first.closed;
    await waitFor(events, 'close 1 out-of-turn');
    const second = await connect();
    second.writeRaw(Buffer.from([0, 0, 0, 0]));
    await second.closed;
    await waitFor(events, 'close 2 invalid-frame');
    const third = await connect();
    const header = Buffer.alloc(4);
    header.writeUInt32LE(MAX_PIPE_FRAME_BYTES + 1, 0);
    third.writeRaw(header);
    await third.closed;
    await waitFor(events, 'close 3 invalid-frame');
    expect(() => pipe.send(1, Buffer.from('x'))).toThrow(new PipeError('not-connected'));
  });

  it('unterscheidet lokales und entferntes Schließen', async () => {
    const { events, handler } = recorder();
    await pipe.start(socketPath, handler);
    const client = await connect();
    await waitFor(events, 'open 1');
    pipe.close(1);
    await client.closed;
    await waitFor(events, 'close 1 local');
    const other = await connect();
    await waitFor(events, 'open 2');
    other.end();
    await waitFor(events, 'close 2 remote');
  });

  it('beendet eine geschlossene Verbindung nach zwei Sekunden, auch wenn der Client offen bleibt', async () => {
    // Like the native server, which disconnects the instance: a client that keeps its end open
    // after the answer must not hold a connection for good.
    const { events, handler } = recorder();
    await pipe.start(socketPath, handler);
    const socket = net.connect({ path: socketPath, allowHalfOpen: true });
    const received: Buffer[] = [];
    socket.on('data', (chunk: Buffer) => received.push(chunk));
    const closed = new Promise<void>((resolve) => socket.on('close', () => resolve()));
    await waitFor(events, 'open 1');
    socket.write(encodeFrame(Buffer.from('frage')));
    await waitFor(events, 'frame 1 5');
    const started = Date.now();
    pipe.send(1, Buffer.from('antwort'));
    pipe.close(1);
    await vi.waitFor(() => expect(pipe.openConnections).toBe(0), { timeout: 4_000 });
    // Named pipes have no half-close: on Windows libuv closes the pipe itself soon after end(),
    // once the client has read everything. The native server's two seconds are checked by
    // scripts/pipe-smoke.mjs on the Windows runners.
    if (process.platform !== 'win32') expect(Date.now() - started).toBeGreaterThanOrEqual(1_900);
    expect(events).toContain('close 1 local');
    expect(Buffer.concat(received).equals(encodeFrame(Buffer.from('antwort')))).toBe(true);
    socket.destroy();
    await closed;
  });

  it('erkennt einen belegten Namen als squatted', async () => {
    await pipe.start(socketPath, recorder().handler);
    const squatter = new FakeBrowserPipe();
    await expect(squatter.start(socketPath, recorder().handler)).rejects.toMatchObject({
      code: 'squatted',
    });
    expect(squatter.listening).toBe(false);
  });

  it('ruft nach stop() nichts mehr auf und trennt alle Verbindungen', async () => {
    const { events, handler } = recorder();
    await pipe.start(socketPath, handler);
    const client = await connect();
    await waitFor(events, 'open 1');
    client.send(Buffer.from('x'));
    await waitFor(events, 'frame 1 1');
    await pipe.stop();
    await client.closed;
    expect(pipe.listening).toBe(false);
    expect(events).toEqual(['open 1', 'frame 1 1']);
    expect(() => pipe.send(1, Buffer.from('x'))).toThrow(new PipeError('not-running'));
    await expect(FakePipeClient.connect(socketPath)).rejects.toThrow();
  });

  it('nimmt unter Windows eine Named Pipe, weil node:net dort keine Unix-Sockets kennt', () => {
    expect(fakePipeName('/tmp/x', 'linux')).toBe(path.join('/tmp/x', 'pipe.sock'));
    const name = fakePipeName('C:\\x', 'win32');
    expect(name).toMatch(/^\\\\\.\\pipe\\kryptris-fake-[0-9a-f]{16}$/u);
    expect(fakePipeName('C:\\x', 'win32')).not.toBe(name);
  });

  it('rahmt wie das Relay: 4 Byte Länge (little-endian) plus Nutzdaten', () => {
    expect([...encodeFrame(Buffer.from('ab'))]).toEqual([2, 0, 0, 0, 0x61, 0x62]);
  });
});
