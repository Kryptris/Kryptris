import { VaultaError } from '../../shared/errors';
import { messages } from '../../shared/i18n';

export type AuthenticationSessionState = 'locked' | 'authenticating' | 'authenticated';

/**
 * Fail-closed application gate around the lower-level profile key state.
 *
 * A profile key can exist briefly while a local TOTP value is checked. That
 * must never make normal vault IPC available before every configured factor
 * has completed successfully.
 */
export class AuthenticationSession {
  private state: AuthenticationSessionState = 'locked';
  private challengeId: string | null = null;
  private epoch = 0;

  /** `onLocked` runs on every transition to the locked state, also after a failed unlock. */
  public constructor(private readonly onLocked: () => void = () => undefined) {}

  public begin(): number {
    if (this.state !== 'locked') {
      const text = messages().errors.session;
      throw VaultaError.from(
        'CONFLICT',
        this.state === 'authenticated' ? text.alreadyUnlocked : text.unlockRunning,
      );
    }
    this.epoch += 1;
    this.state = 'authenticating';
    this.challengeId = null;
    return this.epoch;
  }

  public awaitChallenge(challengeId: string, epoch: number): void {
    this.assertEpoch(epoch);
    this.challengeId = challengeId;
  }

  public assertChallenge(challengeId: string): number {
    if (this.state !== 'authenticating' || this.challengeId !== challengeId) {
      throw VaultaError.from('AUTH_FAILED', messages().errors.session.promptInactive);
    }
    return this.epoch;
  }

  public cancelChallenge(challengeId: string): boolean {
    if (this.state !== 'authenticating' || this.challengeId !== challengeId) return false;
    this.reset();
    return true;
  }

  public complete(profileUnlocked: boolean, epoch: number): void {
    if (this.state !== 'authenticating' || this.epoch !== epoch || !profileUnlocked) {
      this.reset();
      throw VaultaError.from('LOCKED', messages().errors.session.unlockIncomplete);
    }
    this.state = 'authenticated';
    this.challengeId = null;
  }

  public reset(): void {
    this.epoch += 1;
    this.state = 'locked';
    this.challengeId = null;
    this.onLocked();
  }

  public isAuthenticated(profileUnlocked: boolean): boolean {
    return this.state === 'authenticated' && profileUnlocked;
  }

  public requireAuthenticated(profileUnlocked: boolean): number {
    if (!this.isAuthenticated(profileUnlocked)) {
      throw VaultaError.from('LOCKED', messages().errors.session.locked);
    }
    return this.epoch;
  }

  public assertAuthenticated(epoch: number, profileUnlocked: boolean): void {
    if (this.epoch !== epoch || !this.isAuthenticated(profileUnlocked)) {
      throw VaultaError.from('LOCKED', messages().errors.session.lockedDuringAction);
    }
  }

  public assertEpoch(epoch: number): void {
    if (this.state !== 'authenticating' || this.epoch !== epoch) {
      throw VaultaError.from('LOCKED', messages().errors.session.unlockCancelled);
    }
  }

  public getState(): AuthenticationSessionState {
    return this.state;
  }

  public isAuthenticating(epoch: number): boolean {
    return this.state === 'authenticating' && this.epoch === epoch;
  }
}
