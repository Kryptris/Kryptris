// Loads the built native module (ADR-0010) in Node and calls every export that needs no user:
//
//   node scripts/native-smoke.mjs --arch=x64|arm64 <path to kryptris_native.node>
//
// Expected on a CI runner: the exact export list (the pipe exports are checked by
// scripts/pipe-smoke.mjs), isSupported() true, helloIsRemoteSession()
// false, helloIsSupported() a boolean, helloCancelAll() returning nothing and not affecting a
// later call, helloOpen('kryptris-ci-missing') rejected with not-found or not-supported, and invalid arguments of helloCreate/helloSign/helloDelete rejected with
// invalid-argument before Windows Hello is asked (so no prompt can appear). A hung WinRT call
// must not hang CI: every call has its own 10-second limit, and the checks run in a child
// process that this script terminates after 60 seconds, because a native call that never returns
// can keep a Node process from exiting.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CALL_LIMIT_MS = 10_000;
const CHILD_LIMIT_MS = 60_000;
const EXPORTS = [
  'helloCancelAll',
  'helloCreate',
  'helloDelete',
  'helloIsRemoteSession',
  'helloIsSupported',
  'helloOpen',
  'helloSign',
  'isSupported',
  'pipeClose',
  'pipeSend',
  'pipeStart',
  'pipeStop',
];
const CHILD_FLAG = '--child';

class SmokeError extends Error {}

function withLimit(promise, what) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new SmokeError(`${what} antwortet nicht binnen ${CALL_LIMIT_MS / 1000} s.`)),
      CALL_LIMIT_MS,
    );
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

/** The error code of a rejected call; a fulfilled call is a failure of the check. */
async function rejection(promise, what) {
  try {
    await withLimit(promise, what);
  } catch (error) {
    if (error instanceof SmokeError) throw error;
    return error instanceof Error ? error.message : String(error);
  }
  throw new SmokeError(`${what} wurde erfüllt, erwartet war eine Ablehnung.`);
}

function expectCode(what, code, allowed) {
  if (!allowed.includes(code)) {
    throw new SmokeError(`${what} lehnt mit "${code}" ab, erwartet: ${allowed.join(' oder ')}.`);
  }
  console.log(`${what} -> ${code}`);
}

async function child(arch, file) {
  if (process.arch !== arch) throw new SmokeError(`Node läuft als ${process.arch}, nicht ${arch}.`);
  const native = createRequire(import.meta.url)(file);
  const keys = Object.keys(native).sort();
  if (keys.join() !== EXPORTS.join()) {
    throw new SmokeError(`Exporte: ${keys.join(', ')}; erwartet: ${EXPORTS.join(', ')}.`);
  }
  if (native.isSupported() !== true) throw new SmokeError('isSupported() ist nicht true.');
  console.log('isSupported() = true');
  if (native.helloIsRemoteSession() !== false) {
    throw new SmokeError('helloIsRemoteSession() ist nicht false.');
  }
  console.log('helloIsRemoteSession() = false');
  const supported = await withLimit(native.helloIsSupported(), 'helloIsSupported()');
  if (typeof supported !== 'boolean') throw new SmokeError('helloIsSupported() ist kein boolean.');
  console.log(`helloIsSupported() = ${supported}`);
  if (native.helloCancelAll() !== undefined) {
    throw new SmokeError('helloCancelAll() gibt etwas zurück.');
  }
  console.log('helloCancelAll() = undefined');
  expectCode(
    "helloOpen('kryptris-ci-missing')",
    await rejection(native.helloOpen('kryptris-ci-missing'), 'helloOpen()'),
    ['not-found', 'not-supported'],
  );
  const empty = Buffer.alloc(0);
  const invalid = ['invalid-argument'];
  expectCode(
    "helloCreate('')",
    await rejection(native.helloCreate('', empty), 'helloCreate()'),
    invalid,
  );
  expectCode(
    "helloSign('kryptris ci', …)",
    await rejection(native.helloSign('kryptris ci', Buffer.alloc(32), empty), 'helloSign()'),
    invalid,
  );
  expectCode(
    'helloSign(…, leere Challenge)',
    await rejection(native.helloSign('kryptris-ci-missing', empty, empty), 'helloSign()'),
    invalid,
  );
  expectCode(
    'helloSign(…, Fensterhandle mit 3 Bytes)',
    await rejection(
      native.helloSign('kryptris-ci-missing', Buffer.alloc(32), Buffer.alloc(3)),
      'helloSign()',
    ),
    invalid,
  );
  expectCode(
    "helloDelete('../x')",
    await rejection(native.helloDelete('../x'), 'helloDelete()'),
    invalid,
  );
}

function parent(arch, file) {
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(import.meta.url), CHILD_FLAG, `--arch=${arch}`, file],
    { stdio: 'inherit', timeout: CHILD_LIMIT_MS, killSignal: 'SIGKILL', windowsHide: true },
  );
  if (result.error !== undefined && result.signal === null) throw result.error;
  if (result.signal !== null) {
    throw new SmokeError(
      `Die Prüfung wurde nach ${CHILD_LIMIT_MS / 1000} s abgebrochen (${result.signal}).`,
    );
  }
  if (result.status !== 0) throw new SmokeError(`Die Prüfung endete mit Status ${result.status}.`);
  console.log('Natives Modul: Prüfung bestanden.');
}

const args = process.argv.slice(2);
const arch = args.find((arg) => arg.startsWith('--arch='))?.slice('--arch='.length);
const files = args.filter((arg) => !arg.startsWith('--'));
try {
  if (arch !== 'x64' && arch !== 'arm64')
    throw new SmokeError('--arch=x64 oder --arch=arm64 fehlt.');
  if (files.length !== 1) throw new SmokeError('Genau ein Pfad zum Modul wird erwartet.');
  const file = path.resolve(files[0]);
  if (args.includes(CHILD_FLAG)) {
    await child(arch, file);
    // Leaves at once: a WinRT callback that arrives late must not keep the process alive.
    process.exit(0);
  } else {
    parent(arch, file);
  }
} catch (error) {
  console.error(error instanceof SmokeError ? error.message : error);
  process.exit(1);
}
