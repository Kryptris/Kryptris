import { access } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

// Vitest loads the Argon2id worker from src/. This step checks the built dist/ instead: a build
// without the worker file could not unlock any profile.
const require = createRequire(import.meta.url);
const securityDir = path.resolve('dist/main/main/security');
await access(path.join(securityDir, 'argon2-worker.cjs'));

const { KeyDerivationService, setDerivationFallbackListener } = require(
  path.join(securityDir, 'key-derivation.js'),
);
const { argon2id } = require('hash-wasm');

const password = 'Build-Prüfung der Schlüsselableitung';
const parameters = {
  algorithm: 'argon2id',
  memorySizeKiB: 64,
  iterations: 1,
  parallelism: 1,
  hashLength: 32,
};
const salt = Buffer.alloc(16, 7);
// A worker that cannot start falls back to the main process and still gives the right key, so
// the result alone would hide a broken worker in the build.
let fallbackCode;
setDerivationFallbackListener((notice) => {
  fallbackCode = notice.code ?? 'unbekannt';
});
const derived = await new KeyDerivationService({
  parameters,
  allowUnsafeParametersForTests: true,
}).derive(password, salt);
const expected = await argon2id({
  password,
  salt,
  parallelism: parameters.parallelism,
  iterations: parameters.iterations,
  memorySize: parameters.memorySizeKiB,
  hashLength: parameters.hashLength,
  outputType: 'hex',
});
if (fallbackCode !== undefined) {
  throw new Error(
    `Der Argon2id-Worker im Build startet nicht (${fallbackCode}); die Ableitung lief im Hauptprozess.`,
  );
}
if (derived.toString('hex') !== expected) {
  throw new Error('Der Argon2id-Worker im Build liefert ein abweichendes Ergebnis.');
}
console.log('Argon2id-Worker ist im Build enthalten und liefert das Referenzergebnis.');
