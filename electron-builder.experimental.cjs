// electron-builder configuration of the experimental test build (docs/release.md, "Experimentelle
// Testbuilds"): the release configuration from package.json under the identity of
// scripts/write-features.mjs for KRYPTRIS_BUILD_VARIANT=experimental, ZIP only, never published.
// Used only by windows-release.yml with variant=experimental, after an experimental pnpm build.
const { build } = require('./package.json');

const config = {
  ...build,
  appId: 'de.kryptris.desktop.experimental',
  productName: 'Kryptris Experimentell',
  artifactName: 'Kryptris-experimentell-${version}-${arch}.${ext}',
  win: { ...build.win, target: [{ target: 'zip', arch: ['x64', 'arm64'] }] },
  // The browser relay (ADR 0012) only in builds that can switch the bridge on; the release
  // configuration in package.json gets it together with BROWSER_BRIDGE_AVAILABLE. Built with this
  // variant's pipe prefix by scripts/build-native.mjs --browser-host; its SHA-256 is embedded into
  // app.asar by scripts/write-features.mjs, and main checks it before registering.
  extraResources: [
    ...build.extraResources,
    {
      from: 'native/dist/browser-host/${arch}/kryptris-browser-host.exe',
      to: 'browser-host/kryptris-browser-host.exe',
    },
  ],
};
// No installer: a test build must never replace or uninstall the installed Kryptris.
delete config.nsis;

module.exports = config;
