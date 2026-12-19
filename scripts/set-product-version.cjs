// electron-builder afterSign hook: give Kryptris.exe the product version string from package.json.
//
// electron-builder 26.18.1 edits the version resource of Kryptris.exe after afterPack and writes
// the ProductVersion string in the four-part Windows form ("2.0.0.0", winPackager.js via resedit),
// while the installers, the uninstaller and the native module carry "2.0.0". SignPath requires one
// product version in all signed files of a build (docs/release.md, "Signatur über die SignPath
// Foundation"). This hook runs after that resource edit; with "signExecutable": false
// electron-builder signs nothing, and resedit refuses a signed file, so it cannot break a signature.
// The numeric PRODUCTVERSION/FILEVERSION stay four-part (2.0.0.0), as Windows defines them; the
// FileVersion string is already the plain version and is only checked.
const path = require('node:path');
const { readFile, writeFile } = require('node:fs/promises');

/** The resedit copy electron-builder itself edits Kryptris.exe with (no own dependency). */
function loadResedit() {
  const builder = path.dirname(require.resolve('electron-builder/package.json'));
  const lib = path.dirname(require.resolve('app-builder-lib/package.json', { paths: [builder] }));
  return require(require.resolve('resedit', { paths: [lib] }));
}

/** Sets the ProductVersion string of `file` to `version` in every language of its resource. */
async function setProductVersion(file, version) {
  const resedit = loadResedit();
  const executable = resedit.NtExecutable.from(await readFile(file));
  const resource = resedit.NtExecutableResource.from(executable);
  const infos = resedit.Resource.VersionInfo.fromEntries(resource.entries);
  if (infos.length !== 1) {
    throw new Error(`${file}: ${infos.length} Versionsressourcen, erwartet ist genau eine.`);
  }
  const [info] = infos;
  const languages = info.getAllLanguagesForStringValues();
  if (languages.length === 0) throw new Error(`${file}: Die Versionsressource hat keine Texte.`);
  for (const language of languages) {
    const fileVersion = info.getStringValues(language).FileVersion;
    if (fileVersion !== version) {
      throw new Error(`${file}: FileVersion ist '${fileVersion}', erwartet ${version}.`);
    }
    info.setStringValues(language, { ProductVersion: version });
  }
  info.outputToResourceEntries(resource.entries);
  resource.outputResource(executable);
  await writeFile(file, Buffer.from(executable.generate()));
}

module.exports = async function setKryptrisProductVersion(context) {
  if (context.electronPlatformName !== 'win32') return;
  const { appInfo } = context.packager;
  await setProductVersion(
    path.join(context.appOutDir, `${appInfo.productFilename}.exe`),
    appInfo.version,
  );
};
module.exports.setProductVersion = setProductVersion;
