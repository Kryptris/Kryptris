// The pipe server of the native module (ADR 0012) on a Windows CI runner, with the real relay:
//
//   node scripts/pipe-smoke.mjs --arch=x64|arm64 <kryptris_native.node> <kryptris-browser-host.exe>
//
// The relay must carry the release pipe prefix (build-native.mjs without a build variant). Each
// scenario runs in its own child process, which this script kills after 60 seconds, because a
// native call that never returns can keep a Node process from exiting:
//
// - serve: a name held by another server is reported as squatted; a second server on our name
//   fails; \\localhost\pipe\<name> (the remote path) is refused; two turns through the relay, one
//   of them 60,000 bytes; a frame out of turn and an invalid length close the connection;
//   pipeStop while the relay waits for an answer returns promptly and the relay ends with exit
//   code 1; the server starts again afterwards.
// - exit-connected: process.exit() while the relay waits for an answer.
// - exit-idle: Node ends on its own with the server running and a client connected.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { open } from 'node:fs/promises';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STEP_LIMIT_MS = 10_000;
const CHILD_LIMIT_MS = 60_000;
const STOP_LIMIT_MS = 2_000;
const RELAY_PREFIX = 'kryptris-browser-';
const SCENARIOS = ['serve', 'exit-connected', 'exit-idle'];
const CHILD_FLAG = '--child=';

class SmokeError extends Error {}

function withLimit(promise, what) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new SmokeError(`${what}: keine Antwort binnen ${STEP_LIMIT_MS / 1000} s.`)),
      STEP_LIMIT_MS,
    );
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

/** The name as main and the relay derive it (browser-pipe.ts, kryptris-browser-host). */
function pipeName(appData) {
  const lower = appData.replace(/[A-Z]/gu, (letter) => letter.toLowerCase());
  const digest = createHash('sha256').update(lower, 'utf8').digest('hex').slice(0, 32);
  return `\\\\.\\pipe\\${RELAY_PREFIX}${digest}`;
}

function frame(payload) {
  const header = Buffer.alloc(4);
  header.writeUInt32LE(payload.length, 0);
  return Buffer.concat([header, payload]);
}

function expectCode(what, error, code) {
  const message = error instanceof Error ? error.message : String(error);
  if (message !== code) throw new SmokeError(`${what}: "${message}", erwartet "${code}".`);
  console.log(`${what} -> ${code}`);
}

function throws(call) {
  try {
    call();
  } catch (error) {
    return error;
  }
  throw new SmokeError('Der Aufruf hätte fehlschlagen müssen.');
}

/** Collects the server's events and lets a scenario wait for the next one of a kind. */
class Events {
  constructor() {
    this.queue = [];
    this.waiters = [];
    this.listener = (event) => {
      const waiter = this.waiters.findIndex(({ kind }) => kind === event.kind);
      if (waiter === -1) this.queue.push(event);
      else this.waiters.splice(waiter, 1)[0].resolve(event);
    };
  }

  next(kind) {
    const queued = this.queue.findIndex((event) => event.kind === kind);
    if (queued !== -1) return Promise.resolve(this.queue.splice(queued, 1)[0]);
    return withLimit(
      new Promise((resolve) => this.waiters.push({ kind, resolve })),
      `Ereignis "${kind}"`,
    );
  }
}

/** The relay as Chrome starts it, with its stdout parsed into frames. */
function startRelay(relay, appData) {
  const child = spawn(relay, ['chrome-extension://kryptris-ci/'], {
    env: { ...process.env, APPDATA: appData },
    stdio: ['pipe', 'pipe', 'inherit'],
    windowsHide: true,
  });
  let buffered = Buffer.alloc(0);
  const frames = [];
  const waiters = [];
  child.stdout.on('data', (chunk) => {
    buffered = Buffer.concat([buffered, chunk]);
    while (buffered.length >= 4 && buffered.length >= 4 + buffered.readUInt32LE(0)) {
      const payload = buffered.subarray(4, 4 + buffered.readUInt32LE(0));
      buffered = buffered.subarray(4 + payload.length);
      const waiter = waiters.shift();
      if (waiter === undefined) frames.push(payload);
      else waiter(payload);
    }
  });
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  return {
    send: (payload) => child.stdin.write(frame(payload)),
    next: () =>
      withLimit(
        frames.length > 0
          ? Promise.resolve(frames.shift())
          : new Promise((resolve) => waiters.push(resolve)),
        'Antwort über das Relay',
      ),
    end: () => child.stdin.end(),
    exited: () => withLimit(exited, 'Ende des Relays'),
  };
}

async function expectRefused(what, promise) {
  try {
    const handle = await withLimit(promise, what);
    await handle.close?.();
  } catch (error) {
    if (error instanceof SmokeError) throw error;
    console.log(`${what} -> abgelehnt (${error.code ?? error.message})`);
    return;
  }
  throw new SmokeError(`${what} wurde angenommen.`);
}

function listen(name) {
  const server = net.createServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(name, () => resolve(server));
  });
}

async function serve(native, relay, appData) {
  const name = pipeName(appData);

  // Squatting: a name another server holds is never shared.
  const squatter = await listen(pipeName(`${appData}-besetzt`));
  expectCode(
    'pipeStart auf besetztem Namen',
    throws(() => native.pipeStart(pipeName(`${appData}-besetzt`), () => {})),
    'squatted',
  );
  await new Promise((resolve) => squatter.close(resolve));
  expectCode(
    'pipeStart mit ungültigem Namen',
    throws(() => native.pipeStart('\\\\.\\pipe\\Kryptris', () => {})),
    'invalid-argument',
  );

  const events = new Events();
  native.pipeStart(name, events.listener);
  expectCode(
    'zweites pipeStart',
    throws(() => native.pipeStart(name, () => {})),
    'already-running',
  );
  await expectRefused('zweiter Pipe-Server mit demselben Namen', listen(name));
  const suffix = name.slice('\\\\.\\pipe\\'.length);
  await expectRefused(
    'Öffnen über \\\\localhost\\pipe\\ (entfernter Pfad)',
    open(`\\\\localhost\\pipe\\${suffix}`, 'r+'),
  );

  // Two turns through the real relay.
  const client = startRelay(relay, appData);
  const opened = await events.next('open');
  for (const size of [12, 60_000]) {
    const request = randomBytes(size);
    client.send(request);
    const received = await events.next('frame');
    if (received.connId !== opened.connId || !received.data.equals(request)) {
      throw new SmokeError(`Rahmen mit ${size} Bytes kam verändert an.`);
    }
    expectCode(
      'pipeSend vor dem nächsten Rahmen',
      throws(() => {
        native.pipeSend(received.connId, Buffer.from('a'));
        native.pipeSend(received.connId, Buffer.from('b'));
      }),
      'out-of-turn',
    );
    const answer = await client.next();
    if (answer.toString() !== 'a') throw new SmokeError('Die Antwort kam verändert an.');
    console.log(`Runde mit ${size} Bytes über das Relay: in Ordnung`);
  }
  client.end();
  const closed = await events.next('close');
  if (closed.reason !== 'remote') throw new SmokeError(`Schließgrund "${closed.reason}".`);
  const code = await client.exited();
  if (code !== 0) throw new SmokeError(`Das Relay endete mit ${code}, erwartet 0.`);
  console.log('Relay nach Ende der Eingabe: Exitcode 0');

  // Frames out of turn and invalid lengths close the connection.
  for (const [what, bytes, reason] of [
    [
      'Rahmen außer der Reihe',
      Buffer.concat([frame(Buffer.from('1')), frame(Buffer.from('2'))]),
      'out-of-turn',
    ],
    ['Länge 0', Buffer.alloc(4), 'invalid-frame'],
    ['Länge 65537', Buffer.from([1, 0, 1, 0]), 'invalid-frame'],
  ]) {
    const handle = await withLimit(open(name, 'r+'), 'Öffnen der Pipe');
    await events.next('open');
    await handle.write(bytes);
    if (reason === 'out-of-turn') await events.next('frame');
    const ended = await events.next('close');
    await handle.close();
    if (ended.reason !== reason)
      throw new SmokeError(`${what}: "${ended.reason}", erwartet "${reason}".`);
    console.log(`${what} -> ${reason}`);
  }

  // pipeStop while the relay waits for an answer.
  const waiting = startRelay(relay, appData);
  await events.next('open');
  waiting.send(Buffer.from('wartet'));
  await events.next('frame');
  const started = Date.now();
  native.pipeStop();
  const took = Date.now() - started;
  if (took > STOP_LIMIT_MS) throw new SmokeError(`pipeStop brauchte ${took} ms.`);
  console.log(`pipeStop bei wartendem Relay: ${took} ms`);
  const stopped = await waiting.exited();
  if (stopped !== 1) throw new SmokeError(`Das Relay endete mit ${stopped}, erwartet 1.`);
  console.log('Relay nach pipeStop: Exitcode 1');
  expectCode(
    'pipeSend nach pipeStop',
    throws(() => native.pipeSend(1, Buffer.from('x'))),
    'not-running',
  );
  native.pipeClose(1);
  native.pipeStop();

  // The name is free again, and the server starts once more.
  native.pipeStart(name, () => {});
  native.pipeStop();
  console.log('Neustart nach pipeStop: in Ordnung');
}

async function exitConnected(native, relay, appData) {
  const events = new Events();
  native.pipeStart(pipeName(appData), events.listener);
  const client = startRelay(relay, appData);
  await events.next('open');
  client.send(Buffer.from('wartet'));
  await events.next('frame');
  console.log('process.exit(0) bei wartendem Relay');
  process.exit(0);
}

async function exitIdle(native, appData) {
  const events = new Events();
  native.pipeStart(pipeName(appData), events.listener);
  const handle = await withLimit(open(pipeName(appData), 'r+'), 'Öffnen der Pipe');
  await events.next('open');
  // The handle stays open and nothing is stopped: Node must still end on its own.
  void handle;
  console.log('Node endet von selbst, Server und Verbindung offen');
}

async function child(scenario, arch, moduleFile, relay) {
  if (process.arch !== arch) throw new SmokeError(`Node läuft als ${process.arch}, nicht ${arch}.`);
  const native = createRequire(import.meta.url)(moduleFile);
  // A random folder name per run, so no other pipe on the runner can match.
  const appData = `C:\\kryptris-ci\\${scenario}-${randomBytes(8).toString('hex')}`;
  if (scenario === 'serve') {
    await serve(native, relay, appData);
    process.exit(0);
  } else if (scenario === 'exit-connected') {
    await exitConnected(native, relay, appData);
  } else {
    await exitIdle(native, appData);
  }
}

function parent(arch, moduleFile, relay) {
  for (const scenario of SCENARIOS) {
    console.log(`--- ${scenario}`);
    const result = spawnSync(
      process.execPath,
      [
        fileURLToPath(import.meta.url),
        `${CHILD_FLAG}${scenario}`,
        `--arch=${arch}`,
        moduleFile,
        relay,
      ],
      { stdio: 'inherit', timeout: CHILD_LIMIT_MS, killSignal: 'SIGKILL', windowsHide: true },
    );
    if (result.error !== undefined && result.signal === null) throw result.error;
    if (result.signal !== null) {
      throw new SmokeError(
        `${scenario} wurde nach ${CHILD_LIMIT_MS / 1000} s abgebrochen (${result.signal}).`,
      );
    }
    if (result.status !== 0)
      throw new SmokeError(`${scenario} endete mit Status ${result.status}.`);
  }
  console.log('Pipe-Server: Prüfung bestanden.');
}

const args = process.argv.slice(2);
const arch = args.find((arg) => arg.startsWith('--arch='))?.slice('--arch='.length);
const scenario = args.find((arg) => arg.startsWith(CHILD_FLAG))?.slice(CHILD_FLAG.length);
const files = args.filter((arg) => !arg.startsWith('--'));
try {
  if (process.platform !== 'win32') throw new SmokeError('Die Prüfung läuft nur unter Windows.');
  if (arch !== 'x64' && arch !== 'arm64')
    throw new SmokeError('--arch=x64 oder --arch=arm64 fehlt.');
  if (files.length !== 2) throw new SmokeError('Erwartet: Pfad zum Modul und Pfad zum Relay.');
  const [moduleFile, relay] = files.map((file) => path.resolve(file));
  if (scenario === undefined) parent(arch, moduleFile, relay);
  else if (SCENARIOS.includes(scenario)) await child(scenario, arch, moduleFile, relay);
  else throw new SmokeError(`Unbekanntes Szenario "${scenario}".`);
} catch (error) {
  console.error(error instanceof SmokeError ? error.message : error);
  process.exit(1);
}
