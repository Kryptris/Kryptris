const path = require('node:path');
const { FuseState, FuseV1Options, FuseVersion, getCurrentFuseWire } = require('@electron/fuses');

/**
 * Every fuse of the wire, not only the flipped ones: a future Electron that changes a default or
 * adds a fuse fails here until it has been reviewed. Must match scripts/after-pack.cjs.
 */
const expected = new Map([
  [FuseV1Options.RunAsNode, FuseState.DISABLE],
  [FuseV1Options.EnableCookieEncryption, FuseState.ENABLE],
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable, FuseState.DISABLE],
  [FuseV1Options.EnableNodeCliInspectArguments, FuseState.DISABLE],
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation, FuseState.ENABLE],
  [FuseV1Options.OnlyLoadAppFromAsar, FuseState.ENABLE],
  [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot, FuseState.DISABLE],
  [FuseV1Options.GrantFileProtocolExtraPrivileges, FuseState.DISABLE],
  [FuseV1Options.WasmTrapHandlers, FuseState.ENABLE],
]);

async function check(executable) {
  const name = path.basename(executable);
  const { version, ...fuses } = await getCurrentFuseWire(executable);
  if (version !== FuseVersion.V1) {
    throw new Error(`${name} hat die Fuse-Version ${version}, erwartet ist ${FuseVersion.V1}.`);
  }
  const count = Object.keys(fuses).length;
  if (count !== expected.size) {
    throw new Error(`${name} hat ${count} Fuses, erwartet sind genau ${expected.size}.`);
  }
  for (const [option, expectedState] of expected) {
    if (fuses[option] !== expectedState) {
      throw new Error(`${FuseV1Options[option]} ist in ${name} nicht wie erwartet gesetzt.`);
    }
  }
  process.stdout.write(`Fuses geprüft: ${executable}\n`);
}

const executables = process.argv.slice(2);
if (executables.length === 0) throw new Error('Mindestens eine Kryptris.exe ist erforderlich.');
Promise.all(executables.map((executable) => check(path.resolve(executable)))).catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
