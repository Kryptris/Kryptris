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
};
// No installer: a test build must never replace or uninstall the installed Kryptris.
delete config.nsis;

module.exports = config;
