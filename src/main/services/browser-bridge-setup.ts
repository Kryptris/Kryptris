import { BROWSER_BRIDGE_AVAILABLE } from '../../shared/features.generated';
import type {
  BrowserHostRegistration,
  RegistrationBlocker,
  RegistrationState,
} from '../browser-registration';
import type { BrowserBridgeService } from './browser-bridge-service';

/**
 * The switch "Browser-Erweiterung" in main (ADR 0012): keeps the bridge (BrowserBridgeService)
 * and the registration of the relay (BrowserHostRegistration) in step. The controller calls
 * `afterUnlock` after every unlock and `lock` on lock, suspend and quit; the settings call
 * `status`, `setEnabled` and `confirmReregistration`.
 *
 * - The switch is protected, so nothing is known or written before the unlock; on unlock the
 *   registration is written again while the switch is on, and what points to this installation
 *   is removed while it is off.
 * - Switching on needs the master password (BrowserBridgeService) and a copy that can register;
 *   a failed registration switches the bridge off again if it was off before and removes what
 *   the failed write left behind.
 * - Keys that point to another relay are never replaced on their own: the state is `stale`, the
 *   user gets a warning, and `confirmReregistration` replaces them.
 * - With BROWSER_BRIDGE_AVAILABLE off nothing here touches the bridge, the registry or a file.
 */

export interface BrowserBridgeStatus {
  enabled: boolean;
  listening: boolean;
  registration: RegistrationState;
}

/** Switching on is not possible from this copy; the UI shows a text per reason. */
export class BrowserRegistrationBlockedError extends Error {
  public constructor(public readonly reason: RegistrationBlocker | 'stale-unconfirmed') {
    super(reason);
    this.name = 'BrowserRegistrationBlockedError';
  }
}

export interface BrowserBridgeSetupOptions {
  bridge: Pick<BrowserBridgeService, 'isEnabled' | 'isListening' | 'setEnabled' | 'stop' | 'sync'>;
  registration: Pick<
    BrowserHostRegistration,
    'blocker' | 'register' | 'state' | 'sync' | 'unregister'
  >;
  /** A key points to another relay while the switch is on (background warning). */
  onStale: () => void;
  /** A registry or file error that did not change the switch (error log, codes only). */
  report: (error: unknown) => void;
  available?: boolean;
}

export class BrowserBridgeSetup {
  private readonly available: boolean;
  /** afterUnlock, lock, setEnabled and confirmReregistration run one after another. */
  private operations: Promise<unknown> = Promise.resolve();

  public constructor(private readonly options: BrowserBridgeSetupOptions) {
    this.available = options.available ?? BROWSER_BRIDGE_AVAILABLE;
  }

  /** After every unlock: the bridge listens if switched on, the registration follows it. */
  public async afterUnlock(): Promise<void> {
    if (!this.available) return;
    await this.serialized(() => this.syncAfterUnlock());
  }

  private async syncAfterUnlock(): Promise<void> {
    await this.options.bridge.sync();
    const enabled = await this.options.bridge.isEnabled();
    let state: RegistrationState;
    try {
      state = await this.options.registration.sync(enabled);
    } catch (error) {
      this.options.report(error);
      return;
    }
    if (enabled && state.state === 'stale') this.options.onStale();
  }

  /** Lock, suspend and quit. */
  public async lock(): Promise<void> {
    if (!this.available) return;
    await this.serialized(() => this.options.bridge.stop());
  }

  public async status(): Promise<BrowserBridgeStatus> {
    this.requireAvailable();
    return {
      enabled: await this.options.bridge.isEnabled(),
      listening: this.options.bridge.isListening,
      registration: await this.options.registration.state(),
    };
  }

  /**
   * On: the registration's blockers first (before the master password is even checked), then
   * the bridge, then manifest and keys. Off: the bridge first, then only what points here.
   */
  public async setEnabled(enabled: boolean, masterPassword = ''): Promise<BrowserBridgeStatus> {
    this.requireAvailable();
    return this.serialized(() => this.switchTo(enabled, masterPassword));
  }

  private async switchTo(enabled: boolean, masterPassword: string): Promise<BrowserBridgeStatus> {
    if (!enabled) {
      await this.options.bridge.setEnabled(false);
      try {
        await this.options.registration.unregister();
      } catch (error) {
        // The switch is off; the next unlock removes what is left.
        this.options.report(error);
      }
      return this.status();
    }
    const blocker = await this.options.registration.blocker();
    if (blocker !== null) throw new BrowserRegistrationBlockedError(blocker);
    const wasEnabled = await this.options.bridge.isEnabled();
    await this.options.bridge.setEnabled(true, masterPassword);
    let state: RegistrationState;
    try {
      state = await this.options.registration.register(false);
    } catch (error) {
      if (!wasEnabled) await this.rollBack();
      throw error;
    }
    if (state.state === 'unavailable') {
      if (!wasEnabled) await this.rollBack();
      throw new BrowserRegistrationBlockedError(state.reason);
    }
    return this.status();
  }

  /**
   * Switching on failed: off again, and what the failed write left behind (the manifest, the
   * first key) goes, too. unregister removes only what points to this installation.
   */
  private async rollBack(): Promise<void> {
    await this.options.bridge.setEnabled(false);
    try {
      await this.options.registration.unregister();
    } catch (error) {
      // The switch is off; the next unlock removes what is left.
      this.options.report(error);
    }
  }

  /** The user confirmed that keys pointing to another relay may point here. */
  public async confirmReregistration(): Promise<BrowserBridgeStatus> {
    this.requireAvailable();
    return this.serialized(async () => {
      if (!(await this.options.bridge.isEnabled())) {
        throw new BrowserRegistrationBlockedError('stale-unconfirmed');
      }
      const state = await this.options.registration.register(true);
      if (state.state === 'unavailable') throw new BrowserRegistrationBlockedError(state.reason);
      return this.status();
    });
  }

  /**
   * Reading the switch and acting on the registry belong together: an unlock that read "off"
   * must not remove the keys a switch-on wrote meanwhile, nor the reverse.
   */
  private serialized<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.operations.then(operation, operation);
    this.operations = next.catch(() => undefined);
    return next;
  }

  private requireAvailable(): void {
    if (!this.available) throw new BrowserRegistrationBlockedError('feature-off');
  }
}
