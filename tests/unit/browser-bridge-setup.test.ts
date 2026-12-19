import { describe, expect, it, vi } from 'vitest';

import type { RegistrationBlocker, RegistrationState } from '../../src/main/browser-registration';
import {
  BrowserBridgeSetup,
  BrowserRegistrationBlockedError,
} from '../../src/main/services/browser-bridge-setup';

class FakeBridge {
  public enabled = false;
  public isListening = false;
  public readonly calls: string[] = [];
  public failEnable: Error | null = null;
  /** Holds the next isEnabled until the test resolves it. */
  public holdIsEnabled: Promise<void> | null = null;

  public async isEnabled(): Promise<boolean> {
    const hold = this.holdIsEnabled;
    this.holdIsEnabled = null;
    if (hold !== null) await hold;
    return this.enabled;
  }

  public sync(): Promise<void> {
    this.calls.push('sync');
    this.isListening = this.enabled;
    return Promise.resolve();
  }

  public stop(): Promise<void> {
    this.calls.push('stop');
    this.isListening = false;
    return Promise.resolve();
  }

  public setEnabled(enabled: boolean, masterPassword = ''): Promise<void> {
    this.calls.push(`setEnabled:${String(enabled)}:${masterPassword}`);
    if (enabled && this.failEnable !== null) return Promise.reject(this.failEnable);
    this.enabled = enabled;
    this.isListening = enabled;
    return Promise.resolve();
  }
}

class FakeRegistration {
  public blocked: RegistrationBlocker | null = null;
  public current: RegistrationState = { state: 'unregistered' };
  public foreignKeys = false;
  public failWrite: Error | null = null;
  /** Like reg add failing on the second key: the manifest and the first key are written. */
  public failAfterPartialWrite: Error | null = null;
  /** What a real write would have left in HKCU and %APPDATA%. */
  public written = false;
  public readonly calls: string[] = [];

  public blocker(): Promise<RegistrationBlocker | null> {
    this.calls.push('blocker');
    return Promise.resolve(this.blocked);
  }

  public state(): Promise<RegistrationState> {
    return Promise.resolve(this.current);
  }

  public sync(enabled: boolean): Promise<RegistrationState> {
    return enabled ? this.register(false) : this.unregister();
  }

  public register(replaceStale: boolean): Promise<RegistrationState> {
    this.calls.push(`register:${String(replaceStale)}`);
    if (this.failWrite !== null) return Promise.reject(this.failWrite);
    if (this.failAfterPartialWrite !== null) {
      this.written = true;
      return Promise.reject(this.failAfterPartialWrite);
    }
    if (this.blocked !== null)
      return Promise.resolve({ state: 'unavailable', reason: this.blocked });
    if (this.foreignKeys && !replaceStale) {
      this.current = { state: 'stale' };
    } else {
      this.foreignKeys = false;
      this.current = { state: 'registered' };
    }
    return Promise.resolve(this.current);
  }

  public unregister(): Promise<RegistrationState> {
    this.calls.push('unregister');
    if (this.failWrite !== null) return Promise.reject(this.failWrite);
    this.written = false;
    this.current = this.foreignKeys ? { state: 'stale' } : { state: 'unregistered' };
    return Promise.resolve(this.current);
  }
}

function setup(available = true) {
  const bridge = new FakeBridge();
  const registration = new FakeRegistration();
  const onStale = vi.fn();
  const report = vi.fn();
  const service = new BrowserBridgeSetup({ bridge, registration, onStale, report, available });
  return { bridge, registration, onStale, report, service };
}

describe('BrowserBridgeSetup', () => {
  it('writes the registration again on every unlock while switched on', async () => {
    const { bridge, registration, onStale, service } = setup();
    bridge.enabled = true;
    await service.afterUnlock();
    await service.afterUnlock();
    expect(bridge.calls).toEqual(['sync', 'sync']);
    expect(registration.calls).toEqual(['register:false', 'register:false']);
    expect(registration.current).toEqual({ state: 'registered' });
    expect(onStale).not.toHaveBeenCalled();
  });

  it('removes only its own registration on unlock while switched off', async () => {
    const { bridge, registration, onStale, service } = setup();
    await service.afterUnlock();
    expect(bridge.calls).toEqual(['sync']);
    expect(registration.calls).toEqual(['unregister']);
    // Keys of another installation stay and do not warn while the switch is off.
    registration.foreignKeys = true;
    await service.afterUnlock();
    expect(onStale).not.toHaveBeenCalled();
  });

  it('warns about keys that point elsewhere and replaces them only after confirmation', async () => {
    const { bridge, registration, onStale, service } = setup();
    bridge.enabled = true;
    registration.foreignKeys = true;
    await service.afterUnlock();
    expect(onStale).toHaveBeenCalledTimes(1);
    expect((await service.status()).registration).toEqual({ state: 'stale' });
    expect((await service.confirmReregistration()).registration).toEqual({ state: 'registered' });
    expect(registration.calls).toEqual(['register:false', 'register:true']);
  });

  it('keeps the switch when the registry fails on unlock and reports it', async () => {
    const { bridge, registration, report, service } = setup();
    bridge.enabled = true;
    registration.failWrite = new Error('reg-timeout');
    await service.afterUnlock();
    expect(report).toHaveBeenCalledWith(registration.failWrite);
    expect(bridge.enabled).toBe(true);
  });

  it('switches on with the master password, then registers', async () => {
    const { bridge, registration, service } = setup();
    const status = await service.setEnabled(true, 'Master');
    expect(bridge.calls).toEqual(['setEnabled:true:Master']);
    expect(registration.calls).toEqual(['blocker', 'register:false']);
    expect(status).toEqual({
      enabled: true,
      listening: true,
      registration: { state: 'registered' },
    });
  });

  it('refuses to switch on in a copy that cannot register, before the password is checked', async () => {
    const { bridge, registration, service } = setup();
    registration.blocked = 'not-installed';
    await expect(service.setEnabled(true, 'Master')).rejects.toMatchObject({
      name: 'BrowserRegistrationBlockedError',
      reason: 'not-installed',
    });
    expect(bridge.calls).toEqual([]);
    expect(registration.calls).toEqual(['blocker']);
  });

  it('switches off again when the registration fails after switching on', async () => {
    const { bridge, registration, report, service } = setup();
    registration.failWrite = new Error('reg-not-started');
    await expect(service.setEnabled(true, 'Master')).rejects.toBe(registration.failWrite);
    expect(bridge.calls).toEqual(['setEnabled:true:Master', 'setEnabled:false:']);
    expect(bridge.enabled).toBe(false);
    // The clean-up fails the same way; that is reported, the original error is thrown.
    expect(registration.calls).toEqual(['blocker', 'register:false', 'unregister']);
    expect(report).toHaveBeenCalledWith(registration.failWrite);
  });

  it('removes what a write that failed halfway left behind', async () => {
    const { bridge, registration, report, service } = setup();
    registration.failAfterPartialWrite = new Error('reg-add-failed');
    await expect(service.setEnabled(true, 'Master')).rejects.toBe(
      registration.failAfterPartialWrite,
    );
    expect(bridge.enabled).toBe(false);
    expect(registration.calls).toEqual(['blocker', 'register:false', 'unregister']);
    expect(registration.written).toBe(false);
    expect(report).not.toHaveBeenCalled();
  });

  it('keeps a switch that was already on when registering again fails', async () => {
    const { bridge, registration, service } = setup();
    bridge.enabled = true;
    registration.failWrite = new Error('reg-not-started');
    await expect(service.setEnabled(true, 'Master')).rejects.toBe(registration.failWrite);
    expect(bridge.calls).toEqual(['setEnabled:true:Master']);
    expect(bridge.enabled).toBe(true);
    // A switch that stays on keeps its registration for the next unlock to repair.
    expect(registration.calls).toEqual(['blocker', 'register:false']);
  });

  it('does not register when the master password is wrong', async () => {
    const { bridge, registration, service } = setup();
    bridge.failEnable = new Error('wrong password');
    await expect(service.setEnabled(true, 'Falsch')).rejects.toBe(bridge.failEnable);
    expect(registration.calls).toEqual(['blocker']);
  });

  it('switches off, then removes its registration; a registry error keeps it off', async () => {
    const { bridge, registration, report, service } = setup();
    await service.setEnabled(true, 'Master');
    const off = await service.setEnabled(false);
    expect(off).toEqual({
      enabled: false,
      listening: false,
      registration: { state: 'unregistered' },
    });
    expect(registration.calls.at(-1)).toBe('unregister');
    await service.setEnabled(true, 'Master');
    registration.failWrite = new Error('reg-timeout');
    await service.setEnabled(false);
    expect(bridge.enabled).toBe(false);
    expect(report).toHaveBeenCalledWith(registration.failWrite);
  });

  it('confirms a re-registration only while switched on', async () => {
    const { registration, service } = setup();
    await expect(service.confirmReregistration()).rejects.toBeInstanceOf(
      BrowserRegistrationBlockedError,
    );
    expect(registration.calls).toEqual([]);
  });

  it('touches nothing with the feature switched off', async () => {
    const { bridge, registration, service } = setup(false);
    bridge.enabled = true;
    await service.afterUnlock();
    await service.lock();
    for (const call of [
      () => service.status(),
      () => service.setEnabled(true, 'Master'),
      () => service.setEnabled(false),
      () => service.confirmReregistration(),
    ]) {
      await expect(call()).rejects.toMatchObject({ reason: 'feature-off' });
    }
    expect(bridge.calls).toEqual([]);
    expect(registration.calls).toEqual([]);
  });

  it('runs unlock and switch-on one after another, so no stale read removes new keys', async () => {
    const { bridge, registration, service } = setup();
    let release = (): void => undefined;
    bridge.holdIsEnabled = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The unlock reads "off" only after the switch-on that the settings started meanwhile.
    const unlock = service.afterUnlock();
    const switchOn = service.setEnabled(true, 'Master');
    await Promise.resolve();
    release();
    await Promise.all([unlock, switchOn]);
    expect(registration.calls).toEqual(['unregister', 'blocker', 'register:false']);
    expect(registration.current).toEqual({ state: 'registered' });
    expect(bridge.enabled).toBe(true);
  });

  it('stops the bridge on lock', async () => {
    const { bridge, service } = setup();
    bridge.enabled = true;
    await service.afterUnlock();
    await service.lock();
    expect(bridge.calls).toEqual(['sync', 'stop']);
    expect(bridge.isListening).toBe(false);
  });
});
