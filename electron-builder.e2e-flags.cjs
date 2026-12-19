// electron-builder configuration of the installer test (ADR 0012, R6 and R7; windows-release.yml,
// job browser-bridge-update): the e2e-flags build from dist-e2e-flags/ under the identity of
// scripts/write-features.mjs for KRYPTRIS_BUILD_VARIANT=e2e-flags, as an x64 NSIS installer with
// the e2e-flags relay. Never published: it contains the test doubles of src/e2e-support. The job
// builds it twice, so KRYPTRIS_INSTALLER_TEST_VERSION sets the version and the output folder.
const { build } = require('./package.json');

const version = process.env.KRYPTRIS_INSTALLER_TEST_VERSION ?? '';
if (!/^\d+\.\d+\.\d+$/u.test(version)) {
  throw new Error('KRYPTRIS_INSTALLER_TEST_VERSION muss eine Version x.y.z sein.');
}

module.exports = {
  ...build,
  appId: 'de.kryptris.desktop.e2e',
  productName: 'Kryptris E2E',
  artifactName: 'Kryptris-e2e-${version}-${arch}.${ext}',
  extraMetadata: { version },
  directories: { ...build.directories, output: `release/installer-test-${version}` },
  // dist-e2e-flags/ takes the place of dist/; package.json's main stays dist/main/main/index.js.
  files: [
    { from: 'dist-e2e-flags', to: 'dist', filter: ['**/*', '!**/*.map'] },
    ...build.files.filter((pattern) => !/^!?dist\//u.test(pattern)),
  ],
  // Only the relay: the test starts the app solely to register it and never loads the module.
  extraResources: [
    {
      from: 'native/dist/browser-host/${arch}/kryptris-browser-host.exe',
      to: 'browser-host/kryptris-browser-host.exe',
    },
  ],
  win: { ...build.win, target: [{ target: 'nsis', arch: ['x64'] }] },
  nsis: {
    ...build.nsis,
    artifactName: 'Kryptris-e2e-${version}-${arch}-Setup.${ext}',
    shortcutName: 'Kryptris E2E',
    createDesktopShortcut: false,
    createStartMenuShortcut: false,
  },
};
