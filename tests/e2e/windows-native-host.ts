/**
 * The Windows side of tests/e2e/extension-windows.spec.ts (ADR 0012, stage 7-5 step 7): the
 * registry entries Chromium reads for a Native Messaging host, the launch policy, and a look at
 * the relay processes from outside (their parent process tells how Chromium started them).
 *
 * Which keys (Chromium source, chrome/browser/extensions/api/messaging/launch_context_win.cc,
 * GetManifestPathWithFlags and FindManifest): HKCU before HKLM; a build with CHROMIUM_BRANDING
 * (Chromium and Chrome for Testing, which build/config/chrome_build.gni keeps apart from
 * is_chrome_branded) reads Software\Chromium\NativeMessagingHosts first and then
 * Software\Google\Chrome\NativeMessagingHosts; Google Chrome reads only the latter. Nothing reads a
 * key under "Google\Chrome for Testing"; the test writes it anyway, as planned, so that a change
 * of that lookup cannot make it fail.
 *
 * The policy NativeHostsExecutablesLaunchDirectly (policy_definitions/Miscellaneous, boolean, so
 * REG_DWORD 0 or 1, Windows only since 120) lives under Software\Policies\Google\Chrome, \Google\
 * Chrome for Testing or \Chromium, by branding (kRegistryChromePolicyKey from
 * components/policy/tools/generate_policy_source.py). PolicyLoaderWin reads HKLM and HKCU; on a
 * machine that is not managed it drops only policies marked `sensitive`, and this one is not, so
 * HKCU works on the CI runner. Unset, Chromium launches through cmd.exe unless the feature
 * kLaunchWindowsNativeHostsDirectly is on (off by default; native_process_launcher.cc).
 */
import { execFile, spawnSync } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

/** The product keys under HKCU\Software, as planned: Chrome, Chromium, Chrome for Testing. */
export const BROWSER_KEYS = ['Google\\Chrome', 'Chromium', 'Google\\Chrome for Testing'] as const;

export const LAUNCH_POLICY = 'NativeHostsExecutablesLaunchDirectly';

export function hostKeys(hostName: string): string[] {
  return BROWSER_KEYS.map((key) => `HKCU\\Software\\${key}\\NativeMessagingHosts\\${hostName}`);
}

export function policyKeys(): string[] {
  return BROWSER_KEYS.map((key) => `HKCU\\Software\\Policies\\${key}`);
}

export interface RegResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

export type RegRunner = (args: string[]) => RegResult;

/** %SystemRoot%\System32\reg.exe, without a shell. */
export const runReg: RegRunner = (args) => {
  const reg = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe');
  const result = spawnSync(reg, args, { encoding: 'utf8', windowsHide: true, shell: false });
  if (result.error !== undefined) throw result.error;
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};

function within(key: string, ancestor: string): boolean {
  const lower = key.toLowerCase();
  const top = ancestor.toLowerCase();
  return lower === top || lower.startsWith(`${top}\\`);
}

/**
 * Registry writes under HKCU\Software that can be undone. The test never overwrites an entry it
 * did not write (it fails instead), and `restore` removes exactly what it added: the topmost key
 * it created, or the value it added to a key that was there before.
 */
export class RegistryChanges {
  private readonly createdKeys: string[] = [];
  private readonly addedValues: Array<{ key: string; name: string }> = [];

  public constructor(private readonly reg: RegRunner = runReg) {}

  public exists(key: string): boolean {
    return this.reg(['query', key]).status === 0;
  }

  /** Sets the default value of `key`, a key that must not exist before. */
  public setDefault(key: string, data: string): void {
    if (!this.mine(key, null) && this.exists(key)) {
      throw new Error(`${key} existiert schon; der Test überschreibt keine fremden Einträge.`);
    }
    this.write(key, ['/ve', '/t', 'REG_SZ', '/d', data], null);
  }

  /** Sets the DWORD `name` of `key`; another program's value of that name is never overwritten. */
  public setDword(key: string, name: string, value: number): void {
    if (!this.mine(key, name) && this.reg(['query', key, '/v', name]).status === 0) {
      throw new Error(
        `${key}\\${name} existiert schon; der Test überschreibt keine fremden Werte.`,
      );
    }
    this.write(key, ['/v', name, '/t', 'REG_DWORD', '/d', String(value)], name);
  }

  /** Removes what this instance added; every entry is tried, failures are reported together. */
  public restore(): void {
    const failures: string[] = [];
    for (const { key, name } of this.addedValues.splice(0)) {
      const result = this.reg(['delete', key, '/v', name, '/f']);
      if (result.status !== 0) failures.push(`${key}\\${name}: ${result.stderr.trim()}`);
    }
    for (const key of this.createdKeys.splice(0).reverse()) {
      const result = this.reg(['delete', key, '/f']);
      if (result.status !== 0 && this.exists(key)) failures.push(`${key}: ${result.stderr.trim()}`);
    }
    if (failures.length > 0) {
      throw new Error(`Registry nicht aufgeräumt:\n${failures.join('\n')}`);
    }
  }

  /** `reg query /s` of each key, or that it is missing: for the log of a failed run. */
  public dump(keys: string[]): string {
    return keys
      .map((key) => {
        const result = this.reg(['query', key, '/s']);
        return result.status === 0 ? result.stdout.trim() : `${key}: (fehlt)`;
      })
      .join('\n');
  }

  private mine(key: string, name: string | null): boolean {
    return (
      this.createdKeys.some((created) => within(key, created)) ||
      (name !== null &&
        this.addedValues.some(
          (added) => added.key.toLowerCase() === key.toLowerCase() && added.name === name,
        ))
    );
  }

  private write(key: string, value: string[], name: string | null): void {
    if (!this.mine(key, name)) {
      const created = this.topmostMissing(key);
      if (created !== null) this.createdKeys.push(created);
      else if (name !== null) this.addedValues.push({ key, name });
    }
    const result = this.reg(['add', key, ...value, '/f']);
    if (result.status !== 0) {
      throw new Error(`reg add ${key} ist fehlgeschlagen: ${result.stderr.trim()}`);
    }
  }

  /** The first missing key on the way from HKCU\Software to `key`, or null. */
  private topmostMissing(key: string): string | null {
    const parts = key.split('\\');
    if (parts.length < 3 || parts[0] !== 'HKCU' || parts[1] !== 'Software') {
      throw new Error(`Nur Schlüssel unter HKCU\\Software: ${key}`);
    }
    for (let length = 3; length <= parts.length; length += 1) {
      const prefix = parts.slice(0, length).join('\\');
      if (!this.exists(prefix)) return prefix;
    }
    return null;
  }
}

/** A running relay and the two processes above it, as Win32_Process reports them. */
export interface RelayProcess {
  pid: number;
  path: string | null;
  commandLine: string | null;
  parent: string | null;
  parentCommandLine: string | null;
  grandparent: string | null;
}

/**
 * Every process with the relay's file name, with its parent and grandparent: one CIM query, so
 * the parents are seen as they were at that moment. Windows PowerShell 5.1 is part of Windows.
 */
const RELAY_PROCESSES = `
$ErrorActionPreference = 'Stop'
$all = @(Get-CimInstance -ClassName Win32_Process)
$byId = @{}
foreach ($process in $all) { $byId[[int]$process.ProcessId] = $process }
$relays = @(foreach ($process in ($all | Where-Object { $_.Name -eq 'kryptris-browser-host.exe' })) {
  $parent = $byId[[int]$process.ParentProcessId]
  $grandparent = if ($null -ne $parent) { $byId[[int]$parent.ParentProcessId] } else { $null }
  [pscustomobject]@{
    pid = [int]$process.ProcessId
    path = $process.ExecutablePath
    commandLine = $process.CommandLine
    parent = if ($null -ne $parent) { $parent.Name } else { $null }
    parentCommandLine = if ($null -ne $parent) { $parent.CommandLine } else { $null }
    grandparent = if ($null -ne $grandparent) { $grandparent.Name } else { $null }
  }
})
ConvertTo-Json -InputObject $relays -Depth 2 -Compress
`;

export async function relayProcesses(): Promise<RelayProcess[]> {
  const powershell = path.join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
  const { stdout } = await promisify(execFile)(
    powershell,
    // -EncodedCommand (UTF-16LE, Base64): the script reaches PowerShell without any quoting.
    [
      '-NoProfile',
      '-NonInteractive',
      '-EncodedCommand',
      Buffer.from(RELAY_PROCESSES, 'utf16le').toString('base64'),
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 30_000 },
  );
  return parseRelayProcesses(stdout);
}

export function parseRelayProcesses(json: string): RelayProcess[] {
  const trimmed = json.trim();
  if (trimmed === '') return [];
  const parsed = JSON.parse(trimmed) as RelayProcess | null | Array<RelayProcess | null>;
  return (Array.isArray(parsed) ? parsed : [parsed]).filter(
    (relay): relay is RelayProcess => relay !== null,
  );
}

export type LaunchMode = 'cmd' | 'direct';

/**
 * How Chromium started `relay`: through cmd.exe (cmd.exe below the browser) or directly (the
 * browser is the parent). `browserExe` is the file name of the browser, chrome.exe for Playwright.
 */
export function launchModeOf(relay: RelayProcess, browserExe: string): LaunchMode | 'unknown' {
  const browser = browserExe.toLowerCase();
  const parent = relay.parent?.toLowerCase() ?? '';
  const grandparent = relay.grandparent?.toLowerCase() ?? '';
  if (parent === 'cmd.exe' && grandparent === browser) return 'cmd';
  if (parent === browser) return 'direct';
  return 'unknown';
}
