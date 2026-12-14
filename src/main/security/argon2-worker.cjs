'use strict';

// Worker thread for exactly one Argon2id derivation; started only by key-derivation.ts.
// Deliberately plain CommonJS without a build step: the same file runs under Vitest (from src/),
// in the development build (from dist/) and in the package (from inside app.asar).
const { performance } = require('node:perf_hooks');
const { parentPort, workerData } = require('node:worker_threads');
// Required by its bare name, so that it resolves from this file's directory in all three places.
const { argon2id } = require('hash-wasm');

const { password, salt, parallelism, iterations, memorySize, hashLength } = workerData;

// Only the Argon2id call is timed. Thread start, module load and thread exit must not reach the
// calibration, which turns this duration into the stored iteration count.
const startedAt = performance.now();
argon2id({ password, salt, parallelism, iterations, memorySize, hashLength, outputType: 'binary' })
  .then((hash) => {
    const elapsedMs = performance.now() - startedAt;
    const derived = new Uint8Array(hash.length);
    derived.set(hash);
    hash.fill(0);
    parentPort.postMessage({ derived, elapsedMs }, [derived.buffer]);
  })
  .finally(() => {
    password.fill(0);
    salt.fill(0);
  });
