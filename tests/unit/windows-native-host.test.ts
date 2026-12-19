import { describe, expect, it } from 'vitest';

import {
  hostKeys,
  launchModeOf,
  parseRelayProcesses,
  policyKeys,
  type RegResult,
  RegistryChanges,
  type RelayProcess,
} from '../e2e/windows-native-host';

/**
 * reg.exe as far as tests/e2e/extension-windows.spec.ts uses it, over an in-memory HKCU: query,
 * add and delete of keys and values. Key names compare case-insensitively, as in Windows.
 */
class FakeReg {
  public readonly keys = new Map<string, Map<string, string>>();
  public readonly calls: string[][] = [];

  public constructor(existing: string[] = []) {
    for (const key of ['HKCU', 'HKCU\\Software', ...existing]) this.ensure(key);
  }

  public readonly run = (args: string[]): RegResult => {
    this.calls.push(args);
    const [command, key = ''] = args;
    const values = this.keys.get(key.toLowerCase());
    const name = args.includes('/ve') ? '' : args[args.indexOf('/v') + 1];
    const named = args.includes('/v') || args.includes('/ve');
    if (command === 'query') {
      if (values === undefined || (named && !values.has(name ?? ''))) return this.fail();
      return { status: 0, stdout: `${key}\n${[...values].join('\n')}`, stderr: '' };
    }
    if (command === 'add') {
      this.ensure(key).set(name ?? '', args[args.indexOf('/d') + 1] ?? '');
      return { status: 0, stdout: '', stderr: '' };
    }
    if (command === 'delete') {
      if (values === undefined) return this.fail();
      if (named) {
        if (!values.delete(name ?? '')) return this.fail();
      } else {
        for (const other of [...this.keys.keys()]) {
          if (other === key.toLowerCase() || other.startsWith(`${key.toLowerCase()}\\`)) {
            this.keys.delete(other);
          }
        }
      }
      return { status: 0, stdout: '', stderr: '' };
    }
    throw new Error(`unexpected reg ${args.join(' ')}`);
  };

  public has(key: string, name?: string): boolean {
    const values = this.keys.get(key.toLowerCase());
    return values !== undefined && (name === undefined || values.has(name));
  }

  private ensure(key: string): Map<string, string> {
    const parts = key.split('\\');
    let values = new Map<string, string>();
    for (let length = 1; length <= parts.length; length += 1) {
      const prefix = parts.slice(0, length).join('\\').toLowerCase();
      values = this.keys.get(prefix) ?? new Map<string, string>();
      this.keys.set(prefix, values);
    }
    return values;
  }

  private fail(): RegResult {
    return {
      status: 1,
      stdout: '',
      stderr: 'FEHLER: Der angegebene Registrierungsschlüssel fehlt.',
    };
  }
}

const HOST = 'org.kryptris.browser.e2e';
const POLICY = 'NativeHostsExecutablesLaunchDirectly';

describe('windows-native-host (extension-windows.spec.ts)', () => {
  it('registers under Chrome, Chromium and Chrome for Testing, with the policy beside them', () => {
    expect(hostKeys(HOST)).toEqual([
      'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\org.kryptris.browser.e2e',
      'HKCU\\Software\\Chromium\\NativeMessagingHosts\\org.kryptris.browser.e2e',
      'HKCU\\Software\\Google\\Chrome for Testing\\NativeMessagingHosts\\org.kryptris.browser.e2e',
    ]);
    expect(policyKeys()).toEqual([
      'HKCU\\Software\\Policies\\Google\\Chrome',
      'HKCU\\Software\\Policies\\Chromium',
      'HKCU\\Software\\Policies\\Google\\Chrome for Testing',
    ]);
  });

  it('writes host keys and policies and removes exactly what it created', () => {
    // Like a runner where Chrome ran once: HKCU\Software\Google\Chrome exists, nothing else.
    const reg = new FakeReg(['HKCU\\Software\\Google\\Chrome\\PreferenceMACs']);
    const registry = new RegistryChanges(reg.run);
    for (const key of policyKeys()) registry.setDword(key, POLICY, 0);
    for (const key of policyKeys()) registry.setDword(key, POLICY, 1);
    for (const key of hostKeys(HOST)) registry.setDefault(key, 'C:\\Temp\\host.json');

    expect(reg.keys.get('hkcu\\software\\policies\\chromium')?.get(POLICY)).toBe('1');
    expect(reg.keys.get(hostKeys(HOST)[1]?.toLowerCase() ?? '')?.get('')).toBe(
      'C:\\Temp\\host.json',
    );
    const adds = reg.calls.filter(([command]) => command === 'add');
    expect(adds[0]).toEqual([
      'add',
      'HKCU\\Software\\Policies\\Google\\Chrome',
      '/v',
      POLICY,
      '/t',
      'REG_DWORD',
      '/d',
      '0',
      '/f',
    ]);
    expect(adds.at(-1)).toEqual([
      'add',
      hostKeys(HOST)[2],
      '/ve',
      '/t',
      'REG_SZ',
      '/d',
      'C:\\Temp\\host.json',
      '/f',
    ]);

    registry.restore();
    expect(reg.has('HKCU\\Software\\Policies')).toBe(false);
    expect(reg.has('HKCU\\Software\\Chromium')).toBe(false);
    expect(reg.has('HKCU\\Software\\Google\\Chrome for Testing')).toBe(false);
    expect(reg.has('HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts')).toBe(false);
    // What was there before stays.
    expect(reg.has('HKCU\\Software\\Google\\Chrome\\PreferenceMACs')).toBe(true);
    // A second restore has nothing left to do.
    const calls = reg.calls.length;
    registry.restore();
    expect(reg.calls).toHaveLength(calls);
  });

  it('adds a value to an existing policy key and removes only that value', () => {
    const reg = new FakeReg(['HKCU\\Software\\Policies\\Chromium']);
    reg.run(['add', 'HKCU\\Software\\Policies\\Chromium', '/v', 'Other', '/d', '1']);
    const registry = new RegistryChanges(reg.run);
    registry.setDword('HKCU\\Software\\Policies\\Chromium', POLICY, 1);
    registry.restore();
    expect(reg.has('HKCU\\Software\\Policies\\Chromium', 'Other')).toBe(true);
    expect(reg.has('HKCU\\Software\\Policies\\Chromium', POLICY)).toBe(false);
  });

  it('never overwrites an entry it did not write', () => {
    const reg = new FakeReg([hostKeys(HOST)[0] ?? '']);
    reg.run(['add', 'HKCU\\Software\\Policies\\Chromium', '/v', POLICY, '/d', '1']);
    const registry = new RegistryChanges(reg.run);
    expect(() => registry.setDefault(hostKeys(HOST)[0] ?? '', 'x')).toThrow(/existiert schon/u);
    expect(() => registry.setDword('HKCU\\Software\\Policies\\Chromium', POLICY, 0)).toThrow(
      /existiert schon/u,
    );
    expect(() => registry.setDword('HKLM\\Software\\Policies\\Chromium', POLICY, 0)).toThrow(
      /Nur Schlüssel unter HKCU/u,
    );
    expect(reg.calls.filter(([command]) => command === 'add')).toHaveLength(1);
  });

  it('dumps the keys for the log of a failed run', () => {
    const reg = new FakeReg(['HKCU\\Software\\Chromium']);
    const dump = new RegistryChanges(reg.run).dump([
      'HKCU\\Software\\Chromium',
      'HKCU\\Software\\Policies\\Chromium',
    ]);
    expect(dump).toContain('HKCU\\Software\\Chromium\n');
    expect(dump).toContain('HKCU\\Software\\Policies\\Chromium: (fehlt)');
  });

  it('tells the launch mode from the relay parent and grandparent', () => {
    const relay = (parent: string | null, grandparent: string | null): RelayProcess => ({
      pid: 7,
      path: 'D:\\a\\relay.exe',
      commandLine: '"D:\\a\\relay.exe" chrome-extension://abc/ --parent-window=0',
      parent,
      parentCommandLine: null,
      grandparent,
    });
    expect(launchModeOf(relay('cmd.exe', 'chrome.exe'), 'chrome.exe')).toBe('cmd');
    expect(launchModeOf(relay('CMD.EXE', 'Chrome.exe'), 'chrome.exe')).toBe('cmd');
    expect(launchModeOf(relay('chrome.exe', 'explorer.exe'), 'chrome.exe')).toBe('direct');
    expect(launchModeOf(relay('cmd.exe', 'node.exe'), 'chrome.exe')).toBe('unknown');
    expect(launchModeOf(relay(null, null), 'chrome.exe')).toBe('unknown');
  });

  it('reads the snapshot of PowerShell 5.1, which prints a single object without brackets', () => {
    expect(parseRelayProcesses('')).toEqual([]);
    expect(parseRelayProcesses('[]\r\n')).toEqual([]);
    expect(parseRelayProcesses('[null]')).toEqual([]);
    const one = { pid: 1, path: null, commandLine: null, parent: 'cmd.exe' };
    expect(parseRelayProcesses(JSON.stringify(one))).toEqual([one]);
    expect(parseRelayProcesses(JSON.stringify([one, { ...one, pid: 2 }]))).toHaveLength(2);
  });
});
