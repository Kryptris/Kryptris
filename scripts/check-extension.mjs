// Checks a built browser extension (vite.extension.config.ts, ADR 0012) before anything uses it:
//
//   node scripts/check-extension.mjs [--variant=release|test] <extension folder>
//
// - manifest.json: Manifest V3 with only the reviewed keys; permissions exactly nativeMessaging,
//   activeTab and scripting (no storage); no host permissions (the test variant: only its test
//   domain), content scripts, web-accessible resources or `key`; externally_connectable with
//   empty lists; the Content-Security-Policy of ADR 0012; the shortcut Ctrl+Shift+L; exactly the
//   icons of EXTENSION_ICONS and EXTENSION_ACTION_ICONS.
// - _locales: exactly de and en with the same keys and placeholders, every __MSG_…__ defined.
// - Files: only the manifest, popup.html, sw.js, assets/*.js and *.css, the two catalogues, the
//   four icons (each a PNG with alpha of its size, which the stores and the browsers show) and
//   LICENSE.txt and THIRD_PARTY_NOTICES.txt, which must equal LICENSE and THIRD_PARTY_NOTICES.txt
//   of the repository (EXTENSION_LEGAL_FILES): the extension is published on its own, and the
//   licences of Kryptris (GPL-3.0-or-later) and of the bundled packages (zod) must travel with it.
// - Bundle scan of all code: no network API, no http(s) address (also not escaped or
//   protocol-relative), no navigation, form submission or click, no messages from outside or
//   between the extension's own parts, no chrome.storage, web storage, cookies or caches, and
//   only the chrome API calls the extension needs (CHROME_APIS). The page functions are part of
//   the bundle, so the scan covers the code that runs in the website, which the extension's CSP
//   does not.
// - Release: nothing of the test variant (EXTENSION_TEST_MARKER, the tab override, the shortcut
//   hook, the e2e host name). The test variant must carry the marker in its manifest, its sw.js and
//   its popup chunk, so that every shipped output can refuse each of them, even copied alone.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { featuresFor } from './write-features.mjs';

/** Also written out in scripts/artifact-scanner.mjs and scripts/check-build-variant.cjs. */
export const EXTENSION_TEST_MARKER = 'KRYPTRIS_EXTENSION_TEST_BUILD_DO_NOT_SHIP';
/** The Native Messaging host of the e2e-flags build, which only the test variant talks to. */
export const EXTENSION_TEST_HOST_NAME = featuresFor('e2e-flags').BROWSER_HOST_NAME;
/** The domain of the Playwright test pages (tests/e2e/extension.spec.ts). */
export const EXTENSION_TEST_HOSTS = [
  'https://kryptris.test/*',
  'https://*.kryptris.test/*',
  'http://kryptris.test/*',
];
export const EXTENSION_PERMISSIONS = ['nativeMessaging', 'activeTab', 'scripting'];
export const EXTENSION_CSP =
  "default-src 'self'; connect-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";
export const EXTENSION_LOCALES = ['de', 'en'];
/** The licence files in the extension's root, and the repository file each one copies. */
export const EXTENSION_LEGAL_FILES = {
  'LICENSE.txt': 'LICENSE',
  'THIRD_PARTY_NOTICES.txt': 'THIRD_PARTY_NOTICES.txt',
};
/**
 * The icons of the manifest: the store and the install dialog show 128 (96 px artwork with 16 px
 * of transparent padding), chrome://extensions 48, the toolbar 16 and 32 (action.default_icon).
 * The PNGs in extension/icons/ are rendered from build/icon.svg by
 * scripts/generate-extension-icons.mjs; after a change of the SVG, run it and commit them too.
 */
export const EXTENSION_ICONS = {
  16: 'icons/icon-16.png',
  32: 'icons/icon-32.png',
  48: 'icons/icon-48.png',
  128: 'icons/icon-128.png',
};
export const EXTENSION_ACTION_ICONS = { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png' };
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The packages (`{ name, version }`) without a section of their own in THIRD_PARTY_NOTICES.txt,
 * as `name@version`; the extension build fails on any.
 */
export function missingNotices(packages, notices) {
  const sections = new Set(notices.replace(/\r\n/gu, '\n').split('\n'));
  return [...new Set(packages.map((pkg) => `${pkg.name}@${pkg.version}`))]
    .filter((key) => !sections.has(key))
    .sort();
}

const ALLOWED_KEYS = new Set([
  'manifest_version',
  'name',
  'description',
  'version',
  'version_name',
  'default_locale',
  'minimum_chrome_version',
  'permissions',
  'host_permissions',
  'background',
  'action',
  'commands',
  'externally_connectable',
  'content_security_policy',
  'icons',
]);

/** Network APIs, outside messaging and stored data the extension never uses (ADR 0012). */
const FORBIDDEN_CODE = [
  ['fetch', /\bfetch\b/u],
  ['XMLHttpRequest', /\bXMLHttpRequest\b/u],
  ['WebSocket', /\bWebSocket\b/u],
  ['EventSource', /\bEventSource\b/u],
  ['sendBeacon', /\bsendBeacon\b/u],
  ['importScripts', /\bimportScripts\b/u],
  ['WebTransport', /\bWebTransport\b/u],
  ['RTCPeerConnection', /\bRTCPeerConnection\b/u],
  ['onMessageExternal', /\bonMessageExternal\b/u],
  ['onConnectExternal', /\bonConnectExternal\b/u],
  ['chrome.storage', /\bchrome\s*\.\s*storage\b/u],
  ['localStorage', /\blocalStorage\b/u],
  ['sessionStorage', /\bsessionStorage\b/u],
  ['import()', /\bimport\s*\(/u],
  ['window.open', /\bwindow\s*\.\s*open\b/u],
  ['new Image', /\bnew\s+Image\b/u],
  ['Worker', /\b(?:Shared)?Worker\b/u],
  ['serviceWorker', /\bserviceWorker\b/u],
  ['webkitRTCPeerConnection', /\bwebkitRTCPeerConnection\b/u],
  ['document.cookie', /\bdocument\s*\.\s*cookie\b/u],
  ['caches', /\bcaches\b/u],
  ['prefetch', /\b(?:prefetch|preconnect)\b/u],
  ['chrome[…]', /\bchrome\s*\[/u],
  ['globalThis[…]', /\b(?:globalThis|self|window)\s*\[/u],
  ['sendMessage', /\bsendMessage\b/u],
  ['runtime.onMessage/onConnect', /\bruntime\s*\.\s*on(?:Message|Connect)\b/u],
  ['Navigation', /\blocation\s*(?:\.\s*(?:href|assign|replace)\b|=[^=])/u],
  ['submit/click', /\.\s*(?:submit|requestSubmit|click)\s*\(/u],
  ['protokollrelative Adresse', /["'`]\/\/[A-Za-z0-9]/u],
  ['maskierte Adresse', /https?:\\\//u],
  ['maskiertes Schema', /\\(?:u0068|x68|u\{0*68\})ttp/iu],
];
/**
 * The chrome API calls the extension makes; every other `chrome.<namespace>.<member>`, a bare
 * `chrome` and `chrome[…]` are refused. tabs.create only opens the pairing tab (TABS_CREATE).
 */
export const CHROME_APIS = [
  'action.openPopup',
  'commands.onCommand',
  'i18n.getMessage',
  'runtime.connectNative',
  'runtime.getURL',
  'runtime.lastError',
  'scripting.executeScript',
  'tabs.create',
  'tabs.get',
  'tabs.query',
];
const CHROME_API_PATTERN = /\bchrome\s*\.\s*([\w$]+)(?:\s*\.\s*([\w$]+))?/gu;
/** The one call of tabs.create: the extension's own pairing tab, never a website. */
const TABS_CREATE =
  /\bchrome\.tabs\.create\(\{\s*url:\s*chrome\.runtime\.getURL\((["'`])popup\.html#pair\1\)\s*\}\)/gu;
/** Only in the test variant (popup tab override, shortcut hook). */
const TEST_ONLY_CODE = [
  ['URLSearchParams', /\bURLSearchParams\b/u],
  ['location.search', /\blocation\s*\.\s*search\b/u],
  ['kryptrisShortcut', /\bkryptrisShortcut\b/u],
];
/** An http(s) address with a host. `https://${host}` (the origin matcher) has none. */
const URL_PATTERN = /\bhttps?:\/\/[A-Za-z0-9][^\s"'`)\]}]*/gu;
/**
 * The JSON Schema dialect identifiers in zod's toJSONSchema(). They are names written into a
 * generated schema, never requested; the extension never calls toJSONSchema().
 */
const ALLOWED_URLS = new Set([
  'https://json-schema.org/draft/2020-12/schema',
  'http://json-schema.org/draft-07/schema#',
  'http://json-schema.org/draft-04/schema#',
]);
const FILE_PATTERNS = [
  /^manifest\.json$/u,
  /^popup\.html$/u,
  /^sw\.js$/u,
  /^assets\/[\w-]+\.(?:js|css)$/u,
  /^_locales\/(?:de|en)\/messages\.json$/u,
  /^icons\/icon-(?:16|32|48|128)\.png$/u,
  /^LICENSE\.txt$/u,
  /^THIRD_PARTY_NOTICES\.txt$/u,
];
/** Chrome's limits for the texts the manifest takes from the catalogues. */
const TEXT_LIMITS = { extensionName: 45, extensionDescription: 132 };

function listFiles(root) {
  const files = [];
  (function walk(dir) {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, item.name);
      if (item.isDirectory()) walk(full);
      else files.push(path.relative(root, full).split(path.sep).join('/'));
    }
  })(root);
  return files.sort();
}

function sameList(actual, expected) {
  return (
    Array.isArray(actual) &&
    actual.length === expected.length &&
    [...actual].sort().every((value, index) => value === [...expected].sort()[index])
  );
}

/** Whether `actual` is an object with exactly the keys and string values of `expected`. */
function sameMap(actual, expected) {
  return (
    actual !== null &&
    typeof actual === 'object' &&
    !Array.isArray(actual) &&
    sameList(Object.keys(actual), Object.keys(expected)) &&
    Object.entries(expected).every(([key, value]) => actual[key] === value)
  );
}

function placeholdersOf(entry) {
  return Object.keys(entry?.placeholders ?? {})
    .map((name) => name.toLowerCase())
    .sort()
    .join(',');
}

/** The problems of the catalogues; `manifestText` for its __MSG_…__ references. */
export function localeProblems(catalogues, manifestText = '') {
  const problems = [];
  const languages = Object.keys(catalogues).sort();
  if (!sameList(languages, EXTENSION_LOCALES)) {
    problems.push(`_locales enthält ${languages.join(', ')}, erwartet ${EXTENSION_LOCALES}`);
  }
  const [first, ...others] = EXTENSION_LOCALES.map((language) => catalogues[language] ?? {});
  const keys = Object.keys(first).sort();
  for (const [index, other] of others.entries()) {
    const language = EXTENSION_LOCALES[index + 1];
    const otherKeys = Object.keys(other).sort();
    if (keys.join() !== otherKeys.join()) {
      problems.push(`_locales/${language} hat andere Schlüssel als _locales/de`);
    }
    for (const key of keys) {
      if (other[key] === undefined) continue;
      if (placeholdersOf(first[key]) !== placeholdersOf(other[key])) {
        problems.push(`Platzhalter von ${key} weichen in _locales/${language} ab`);
      }
      const marked = (entry) => String(entry?.description ?? '').startsWith('Sicherheitsaussage');
      if (marked(first[key]) !== marked(other[key])) {
        problems.push(`Sicherheitsaussage ${key} ist nur in einer Sprache markiert`);
      }
    }
  }
  for (const language of EXTENSION_LOCALES) {
    for (const [key, entry] of Object.entries(catalogues[language] ?? {})) {
      if (!/^[A-Za-z0-9_]+$/u.test(key) || typeof entry?.message !== 'string') {
        problems.push(`_locales/${language}: ungültiger Eintrag ${key}`);
        continue;
      }
      // Every $NAME$ in a text must be a declared placeholder (Chrome would show it literally).
      const declared = new Set(
        Object.keys(entry.placeholders ?? {}).map((name) => name.toLowerCase()),
      );
      for (const [, name] of entry.message.matchAll(/\$([A-Za-z0-9_]+)\$/gu)) {
        if (!declared.has(name.toLowerCase())) {
          problems.push(`_locales/${language}: ${key} nutzt den unbekannten Platzhalter ${name}`);
        }
      }
      const limit = TEXT_LIMITS[key];
      if (limit !== undefined && entry.message.length > limit) {
        problems.push(`_locales/${language}: ${key} ist länger als ${limit} Zeichen`);
      }
    }
  }
  for (const [, key] of manifestText.matchAll(/__MSG_([A-Za-z0-9_]+)__/gu)) {
    for (const language of EXTENSION_LOCALES) {
      if (catalogues[language]?.[key] === undefined) {
        problems.push(`manifest.json nutzt __MSG_${key}__, das in _locales/${language} fehlt`);
      }
    }
  }
  return problems;
}

/** The problems of a manifest object for one variant. */
export function manifestProblems(manifest, variant = 'release') {
  const problems = [];
  const test = variant === 'test';
  for (const key of Object.keys(manifest)) {
    if (!ALLOWED_KEYS.has(key)) problems.push(`Nicht geprüfter Manifest-Schlüssel: ${key}`);
  }
  if (manifest.manifest_version !== 3) problems.push('manifest_version ist nicht 3');
  if (!sameList(manifest.permissions, EXTENSION_PERMISSIONS)) {
    problems.push(`permissions müssen genau ${EXTENSION_PERMISSIONS.join(', ')} sein`);
  }
  if (test) {
    if (!sameList(manifest.host_permissions, EXTENSION_TEST_HOSTS)) {
      problems.push(`host_permissions der Testvariante müssen genau ${EXTENSION_TEST_HOSTS} sein`);
    }
    if (!String(manifest.version_name ?? '').includes(EXTENSION_TEST_MARKER)) {
      problems.push(`Die Testvariante trägt die Markierung ${EXTENSION_TEST_MARKER} nicht`);
    }
  } else {
    if (manifest.host_permissions !== undefined) problems.push('host_permissions ist gesetzt');
    if (manifest.version_name !== undefined) problems.push('version_name ist gesetzt');
  }
  const connectable = manifest.externally_connectable;
  if (
    connectable === null ||
    typeof connectable !== 'object' ||
    !sameList(Object.keys(connectable), ['ids', 'matches']) ||
    !sameList(connectable.ids, []) ||
    !sameList(connectable.matches, [])
  ) {
    problems.push('externally_connectable muss { "ids": [], "matches": [] } sein');
  }
  const csp = manifest.content_security_policy;
  if (
    csp === null ||
    typeof csp !== 'object' ||
    !sameList(Object.keys(csp), ['extension_pages']) ||
    csp.extension_pages !== EXTENSION_CSP
  ) {
    problems.push(`content_security_policy muss genau extension_pages "${EXTENSION_CSP}" sein`);
  }
  const background = manifest.background;
  if (
    background === null ||
    typeof background !== 'object' ||
    background.service_worker !== 'sw.js' ||
    background.type !== 'module' ||
    Object.keys(background).length !== 2
  ) {
    problems.push('background muss genau service_worker sw.js als Modul sein');
  }
  if (manifest.action?.default_popup !== 'popup.html') {
    problems.push('action.default_popup muss popup.html sein');
  }
  if (!sameMap(manifest.icons, EXTENSION_ICONS)) {
    problems.push(`icons muss genau ${JSON.stringify(EXTENSION_ICONS)} sein`);
  }
  if (!sameMap(manifest.action?.default_icon, EXTENSION_ACTION_ICONS)) {
    problems.push(`action.default_icon muss genau ${JSON.stringify(EXTENSION_ACTION_ICONS)} sein`);
  }
  const commands = manifest.commands ?? {};
  if (
    !sameList(Object.keys(commands), ['fill-login']) ||
    commands['fill-login']?.suggested_key?.default !== 'Ctrl+Shift+L'
  ) {
    problems.push('commands muss genau fill-login mit Ctrl+Shift+L sein');
  }
  if (manifest.default_locale !== 'en') problems.push('default_locale muss en sein');
  if (!String(manifest.name ?? '').startsWith('__MSG_'))
    problems.push('name kommt nicht aus _locales');
  return problems;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The problems of an icon (`buffer`, never read as text): a PNG of `size` x `size` with alpha. */
export function pngProblems(buffer, size) {
  if (buffer.length < 29 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return ['ist kein PNG'];
  }
  if (buffer.toString('latin1', 12, 16) !== 'IHDR') return ['beginnt nicht mit IHDR'];
  const problems = [];
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width !== size || height !== size) {
    problems.push(`ist ${width}x${height} statt ${size}x${size} Pixel`);
  }
  // Colour type 6: RGB with alpha, for the transparent corners and the padding of 128.
  if (buffer[25] !== 6) problems.push('ist nicht RGBA (Farbtyp 6)');
  return problems;
}

/** The problems of the files (`files`: name → text) for one variant. */
export function codeProblems(files, variant = 'release') {
  const problems = [];
  for (const [name, text] of Object.entries(files)) {
    if (variant !== 'test' && text.includes(EXTENSION_TEST_MARKER)) {
      problems.push(`${name} enthält ${EXTENSION_TEST_MARKER}`);
    }
    if (variant !== 'test' && text.includes(EXTENSION_TEST_HOST_NAME)) {
      problems.push(`${name} enthält den Testhost ${EXTENSION_TEST_HOST_NAME}`);
    }
    if (!/\.(?:js|html)$/u.test(name)) continue;
    for (const [label, pattern] of FORBIDDEN_CODE) {
      if (pattern.test(text)) problems.push(`${name} enthält ${label}`);
    }
    for (const [url] of text.matchAll(URL_PATTERN)) {
      if (!ALLOWED_URLS.has(url)) problems.push(`${name} enthält die Adresse ${url}`);
    }
    if (/\bchrome\b(?!\s*\.)/u.test(text)) problems.push(`${name} nutzt chrome ohne Punkt`);
    for (const [, namespace, member] of text.matchAll(CHROME_API_PATTERN)) {
      const api = `${namespace}.${member ?? ''}`;
      if (!CHROME_APIS.includes(api)) problems.push(`${name} nutzt chrome.${api}`);
    }
    const creates = text.match(/\btabs\s*\.\s*create\b/gu)?.length ?? 0;
    if (creates !== (text.match(TABS_CREATE)?.length ?? 0)) {
      problems.push(`${name} nutzt tabs.create für etwas anderes als den Kopplungs-Tab`);
    }
    if (variant !== 'test') {
      for (const [label, pattern] of TEST_ONLY_CODE) {
        if (pattern.test(text)) problems.push(`${name} enthält Testcode (${label})`);
      }
    }
    if (name.endsWith('.html')) {
      if (/<script(?![^>]*\ssrc=)[^>]*>/iu.test(text)) problems.push(`${name}: Inline-Skript`);
      if (/\son[a-z]+\s*=/iu.test(text)) problems.push(`${name}: Inline-Ereignis`);
    }
  }
  return problems;
}

/** The test variant's sw.js and popup chunk (the script of popup.html) carry the marker. */
export function testMarkerProblems(files) {
  const popupScript = /<script\b[^>]*\ssrc="(?:\.\/)?([^"]+)"/u.exec(
    files['popup.html'] ?? '',
  )?.[1];
  const problems = [];
  for (const name of ['sw.js', popupScript ?? 'Skript von popup.html']) {
    if (!(files[name] ?? '').includes(EXTENSION_TEST_MARKER)) {
      problems.push(`${name} der Testvariante trägt die Markierung ${EXTENSION_TEST_MARKER} nicht`);
    }
  }
  return problems;
}

/** Every problem of a built extension folder. */
export function checkExtension(root, variant = 'release') {
  const problems = [];
  if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) {
    return [`Kein Erweiterungsordner: ${root}`];
  }
  const files = listFiles(root);
  for (const file of files) {
    if (!FILE_PATTERNS.some((pattern) => pattern.test(file))) {
      problems.push(`Unerwartete Datei: ${file}`);
    }
  }
  const read = (file) => readFileSync(path.join(root, file), 'utf8');
  let manifestText = '';
  try {
    manifestText = read('manifest.json');
    problems.push(...manifestProblems(JSON.parse(manifestText), variant));
  } catch (error) {
    problems.push(`manifest.json: ${error instanceof Error ? error.message : String(error)}`);
  }
  const catalogues = {};
  for (const language of EXTENSION_LOCALES) {
    try {
      catalogues[language] = JSON.parse(read(`_locales/${language}/messages.json`));
    } catch {
      problems.push(`_locales/${language}/messages.json fehlt oder ist kein JSON`);
    }
  }
  problems.push(...localeProblems(catalogues, manifestText));
  const code = Object.fromEntries(
    files.filter((file) => /\.(?:js|html|json)$/u.test(file)).map((file) => [file, read(file)]),
  );
  problems.push(...codeProblems(code, variant));
  if (variant === 'test') problems.push(...testMarkerProblems(code));
  if (!files.includes('sw.js') || !files.includes('popup.html')) {
    problems.push('sw.js oder popup.html fehlt');
  }
  for (const [size, file] of Object.entries(EXTENSION_ICONS)) {
    if (!files.includes(file)) {
      problems.push(`${file} fehlt`);
    } else {
      for (const problem of pngProblems(readFileSync(path.join(root, file)), Number(size))) {
        problems.push(`${file} ${problem}`);
      }
    }
  }
  for (const [file, source] of Object.entries(EXTENSION_LEGAL_FILES)) {
    if (!files.includes(file)) {
      problems.push(`${file} fehlt`);
    } else if (
      !readFileSync(path.join(root, file)).equals(readFileSync(path.join(repositoryRoot, source)))
    ) {
      problems.push(`${file} weicht von ${source} des Repositorys ab`);
    }
  }
  return problems;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const variant = args.find((arg) => arg.startsWith('--variant='))?.slice(10) ?? 'release';
  const targets = args.filter((arg) => !arg.startsWith('--'));
  if (!['release', 'test'].includes(variant) || targets.length === 0) {
    process.stderr.write(
      'Aufruf: node scripts/check-extension.mjs [--variant=release|test] <Ordner>\n',
    );
    process.exitCode = 1;
  } else {
    for (const target of targets) {
      const problems = checkExtension(path.resolve(target), variant);
      if (problems.length > 0) {
        process.stderr.write(`${target}:\n  ${problems.join('\n  ')}\n`);
        process.exitCode = 1;
      } else {
        process.stdout.write(`Erweiterung (${variant}) geprüft: ${target}\n`);
      }
    }
  }
}
