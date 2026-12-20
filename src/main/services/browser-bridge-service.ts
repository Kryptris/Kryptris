import { z } from 'zod';

import {
  acceptAppSession,
  AppPairing,
  type AppSession,
  BrowserProtocolError,
  type BrowserErrorCode,
  decodeBase64Url,
  encodeBase64Url,
  errorMessage,
  type ExtensionMessage,
  importPairingSecret,
  MAX_FIND_MATCHES,
  normalizeRequestOrigin,
  originsMatch,
  PAIRING_SECRET_BYTES,
  pairShownMessage,
  parseExtensionMessage,
  type SealedBodies,
  type SealedEnvelope,
} from '../../shared/browser-protocol';
import { messages } from '../../shared/i18n';
import { reportDiagnostic } from '../diagnostics/diagnostics';
import type { PipeHandler, PipeTransport } from '../native/browser-pipe';

/**
 * The browser bridge in main (ADR 0012): pairing, sessions and the requests find and get of the
 * protocol kryptris-browser/1, over a PipeTransport (the native pipe on Windows, the node:net
 * fake in tests). It listens only while the bridge is switched on and Kryptris is unlocked; the
 * caller says when (`sync` after unlocking, `stop` on lock, suspend and quit).
 *
 * - The switch and the pairings live together in the protected metadata browser-pairings, so
 *   switching off and deleting every pairing is one write.
 * - Every frame of a connection is handled after the previous one, and before every answer the
 *   service checks again that Kryptris is unlocked and the pairing still valid.
 * - Malformed input, a bad tag, a replay or a gap closes the connection without an answer.
 * - The error log gets codes only; the audit log gets entry ID and pairing ID of a handover.
 */

export const BROWSER_PAIRINGS_NAMESPACE = 'browser-pairings';

const PAIRING_TIMEOUT_MS = 2 * 60_000;
const PAIRING_ATTEMPTS = 5;
const PAIRING_WINDOW_MS = 10 * 60_000;
const FIND_WINDOW_MS = 60_000;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const FIND_PER_MINUTE = 30;
const GET_PER_MINUTE = 3;
const GET_PER_HOUR = 30;
const MAX_HANDOVERS = 50;
const MAX_BROWSER_NAME_LENGTH = 60;
const MAX_LISTED_TEXT = 200;
const MAX_HANDED_USERNAME = 2_000;
const MAX_HANDED_PASSWORD = 4_096;

const pairingIdSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/u);
const storedPairingSchema = z
  .object({
    pairingId: pairingIdSchema,
    browserName: z.string().min(1).max(MAX_BROWSER_NAME_LENGTH),
    secret: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
    createdAt: z.string().datetime(),
    paused: z.boolean(),
    lastUsedAt: z.string().datetime().nullable(),
    /** The handovers of the last hour, so that the get limits hold across a restart. */
    handedOverAt: z.array(z.string().datetime()).max(GET_PER_HOUR).default([]),
  })
  .strict();
const storedBridgeSchema = z
  .object({
    version: z.literal(1),
    enabled: z.boolean(),
    pairings: z.array(storedPairingSchema).max(100),
  })
  .strict();

type StoredPairing = z.infer<typeof storedPairingSchema>;
type StoredBridge = z.infer<typeof storedBridgeSchema>;

/** A pairing as the settings show it: never the secret. */
export interface BrowserPairingInfo {
  pairingId: string;
  browserName: string;
  createdAt: string;
  paused: boolean;
  lastUsedAt: string | null;
}

/** One handover in "Verbundene Browser", in memory only (host included, ADR 0012). */
export interface BrowserHandover {
  at: string;
  pairingId: string;
  browserName: string;
  host: string;
}

/** The protected metadata of the unlocked profile (ProfileService). */
export interface BrowserBridgeStore {
  getProtectedMetadata<T>(namespace: string): Promise<T | null>;
  setProtectedMetadata(namespace: string, value: unknown): Promise<void>;
}

/** A login entry outside the trash; `find` never reads passwords. */
export interface BrowserLoginCandidate {
  entryId: string;
  title: string;
  username: string;
  /** Every website of the entry; it matches when one of them has the requested origin. */
  websites: readonly string[];
}

export interface BrowserBridgeLogins {
  candidates(): Promise<BrowserLoginCandidate[]>;
  /** The login for `get`, or null if it is no longer a login outside the trash. */
  get(
    entryId: string,
  ): Promise<{ websites: readonly string[]; username: string; password: string } | null>;
}

/**
 * The dialog "Browser-Erweiterung verbinden?": shows `code` and resolves with the browser name
 * after "Verbinden", or null after "Ablehnen". `entered` resolves once the extension has sent the
 * code back in a valid pair-confirm; "Verbinden" counts only from then. `signal` aborts when the
 * pairing ends otherwise (timeout, lock, disconnect); the dialog then closes.
 */
export type ConfirmPairing = (request: {
  code: string;
  signal: AbortSignal;
  entered: Promise<void>;
}) => Promise<{ browserName: string } | null>;

export interface BrowserBridgeOptions {
  store: BrowserBridgeStore;
  logins: BrowserBridgeLogins;
  /** The transport; only called when the bridge is about to listen. */
  loadTransport: () => PipeTransport | null;
  /** The pipe name (browserPipeName), asked when listening starts. */
  pipeName: () => string | null;
  isUnlocked: () => boolean;
  /** Checks the master password again before the bridge is switched on; throws if wrong. */
  verifyMasterPassword: (password: string) => Promise<void>;
  confirmPairing: ConfirmPairing;
  /** The Windows notification of a handover (text without the host). */
  notify: (text: string) => void;
  /** The audit event of a handover: entry ID and pairing ID, nothing else. */
  recordHandover: (event: { entryId: string; pairingId: string }) => Promise<void>;
  /**
   * The bridge is switched on but does not listen: listening failed after unlocking
   * (`squatted`, `start-failed`, `unavailable`) or the server stopped accepting connections
   * (`squatted` or a Windows error code).
   */
  onUnavailable?: (code: string) => void;
  /** The switch, a pairing or the handovers changed; "Verbundene Browser" reads them again. */
  onChanged?: () => void;
  now?: () => number;
  pairingTimeoutMs?: number;
}

/** Why switching the bridge on failed. The message is the code only. */
export class BrowserBridgeError extends Error {
  public constructor(
    public readonly code: 'locked' | 'unavailable' | 'squatted' | 'start-failed' | 'not-found',
  ) {
    super(code);
    this.name = 'BrowserBridgeError';
  }
}

interface PendingPairing {
  connId: number;
  pairing: AppPairing;
  stage: 'app-sent' | 'revealed' | 'confirming';
  abort: AbortController;
  decision: Promise<{ browserName: string } | null> | null;
  /** Tells the dialog that the extension's pair-confirm has been verified. */
  markEntered: () => void;
  timer: ReturnType<typeof setTimeout>;
}

interface Connection {
  id: number;
  /** Frames are handled one after another. */
  queue: Promise<void>;
  closed: boolean;
  session: AppSession | null;
  pairingId: string | null;
}

interface Limits {
  /** Finds of the last minute. */
  finds: number[];
  /** Gets of the last hour. */
  gets: number[];
}

/** Keeps the timestamps within `window` and says whether one more stays within `max`. */
function admit(times: number[], now: number, window: number, max: number): boolean {
  while (times.length > 0 && (times[0] ?? 0) <= now - window) times.shift();
  if (times.length >= max) return false;
  times.push(now);
  return true;
}

function decodeFrame(payload: Buffer): ExtensionMessage {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload)) as unknown;
  } catch {
    throw new BrowserProtocolError('FRAME_INVALID');
  }
  return parseExtensionMessage(value);
}

function encodeMessage(message: unknown): Buffer {
  return Buffer.from(JSON.stringify(message), 'utf8');
}

export class BrowserBridgeService {
  private readonly now: () => number;
  private readonly pairingTimeoutMs: number;
  private transport: PipeTransport | null = null;
  /** Bumped by every start and stop; work of an older generation answers nothing. */
  private generation = 0;
  private listening = false;
  private bridge: StoredBridge | null = null;
  private readonly connections = new Map<number, Connection>();
  private pending: PendingPairing | null = null;
  private readonly pairingAttempts: number[] = [];
  private readonly limits = new Map<string, Limits>();
  /** pairingId → normalized origin → time of the last find. */
  private readonly recentFinds = new Map<string, Map<string, number>>();
  private handoverList: BrowserHandover[] = [];
  private operations: Promise<unknown> = Promise.resolve();

  public constructor(private readonly options: BrowserBridgeOptions) {
    this.now = options.now ?? Date.now;
    this.pairingTimeoutMs = options.pairingTimeoutMs ?? PAIRING_TIMEOUT_MS;
  }

  public get isListening(): boolean {
    return this.listening;
  }

  /** Whether the bridge is switched on; false while locked (the switch is protected). */
  public async isEnabled(): Promise<boolean> {
    if (!this.options.isUnlocked()) return false;
    return (await this.load()).enabled;
  }

  /** The pairings without secrets. */
  public async pairings(): Promise<BrowserPairingInfo[]> {
    if (!this.options.isUnlocked()) return [];
    return (await this.load()).pairings.map(
      ({ pairingId, browserName, createdAt, paused, lastUsedAt }) => ({
        pairingId,
        browserName,
        createdAt,
        paused,
        lastUsedAt,
      }),
    );
  }

  /** The handovers since unlocking, newest first. */
  public handovers(): BrowserHandover[] {
    return [...this.handoverList];
  }

  /** After unlocking (and whenever the profile changed): listens if switched on, else not. */
  public sync(): Promise<void> {
    return this.serialized(async () => {
      if (!this.options.isUnlocked()) {
        await this.stopListening();
        return;
      }
      this.bridge = null;
      const bridge = await this.load();
      if (!bridge.enabled) {
        await this.stopListening();
        return;
      }
      try {
        await this.startListening();
      } catch (error) {
        // The switch stays on; the user learns why the bridge does not work (ADR 0012).
        if (!(error instanceof BrowserBridgeError)) throw error;
        this.options.onUnavailable?.(error.code);
      }
    });
  }

  /**
   * Lock, auto-lock, suspend and quit: closes everything and forgets the session state. Call it
   * while the profile can still be written: a pairing being saved finishes or is undone first.
   */
  public stop(): Promise<void> {
    return this.serialized(async () => {
      await this.stopListening();
      this.bridge = null;
      this.handoverList = [];
    });
  }

  /**
   * Switches the bridge on after the master password was checked again, or off. On is written
   * first and listening starts after it; if listening fails, the switch goes back to what it
   * was. Off stops listening and writes the switch and an empty pairing list in one write.
   */
  public setEnabled(enabled: boolean, masterPassword = ''): Promise<void> {
    return this.serialized(async () => {
      if (!this.options.isUnlocked()) throw new BrowserBridgeError('locked');
      if (!enabled) {
        await this.stopListening();
        const current = await this.load();
        if (current.enabled || current.pairings.length > 0) await this.save(this.empty());
        this.limits.clear();
        this.recentFinds.clear();
        return;
      }
      await this.options.verifyMasterPassword(masterPassword);
      if (!this.options.isUnlocked()) throw new BrowserBridgeError('locked');
      // Without a transport (feature off, not Windows, module missing) nothing is written.
      if (this.options.loadTransport() === null) throw new BrowserBridgeError('unavailable');
      const current = await this.load();
      if (current.enabled && this.listening) return;
      if (!current.enabled) await this.save({ ...current, enabled: true });
      try {
        await this.startListening();
      } catch (error) {
        if (!current.enabled) await this.save(current);
        throw error;
      }
    });
  }

  /** "Trennen": the pairing ends at once, its open sessions included. */
  public revoke(pairingId: string): Promise<void> {
    return this.serialized(async () => {
      if (!this.options.isUnlocked()) throw new BrowserBridgeError('locked');
      const current = await this.load();
      if (!current.pairings.some((pairing) => pairing.pairingId === pairingId)) {
        throw new BrowserBridgeError('not-found');
      }
      this.closePairingConnections(pairingId);
      await this.save({
        ...current,
        pairings: current.pairings.filter((pairing) => pairing.pairingId !== pairingId),
      });
      this.limits.delete(pairingId);
      this.recentFinds.delete(pairingId);
    });
  }

  /** "Wieder aktivieren" after a pause: the limits start afresh. */
  public resume(pairingId: string): Promise<void> {
    return this.serialized(async () => {
      if (!this.options.isUnlocked()) throw new BrowserBridgeError('locked');
      const current = await this.load();
      if (!current.pairings.some((pairing) => pairing.pairingId === pairingId)) {
        throw new BrowserBridgeError('not-found');
      }
      await this.save({
        ...current,
        pairings: current.pairings.map((pairing) =>
          pairing.pairingId === pairingId
            ? { ...pairing, paused: false, handedOverAt: [] }
            : pairing,
        ),
      });
      this.limits.delete(pairingId);
    });
  }

  /**
   * Recovery and backup restore: every pairing ends, also those a restored profile brought
   * back; the switch stays as it is. Writes nothing when there is nothing to delete.
   */
  public forgetPairings(): Promise<void> {
    return this.serialized(async () => {
      if (!this.options.isUnlocked()) return;
      this.bridge = null;
      const current = await this.load();
      for (const connection of [...this.connections.values()]) this.closeConnection(connection);
      this.limits.clear();
      this.recentFinds.clear();
      if (current.pairings.length === 0) return;
      await this.save({ ...current, pairings: [] });
    });
  }

  // -------------------------------------------------------------------------------------------
  // Listening

  private async startListening(): Promise<void> {
    if (this.listening) return;
    const transport = this.options.loadTransport();
    const name = this.options.pipeName();
    if (transport === null || name === null) throw new BrowserBridgeError('unavailable');
    this.generation += 1;
    const generation = this.generation;
    const handler: PipeHandler = {
      onOpen: (connId) => {
        if (generation !== this.generation) return;
        this.connections.set(connId, {
          id: connId,
          queue: Promise.resolve(),
          closed: false,
          session: null,
          pairingId: null,
        });
      },
      onFrame: (connId, payload) => {
        const connection = this.connections.get(connId);
        if (generation !== this.generation || connection === undefined) return;
        connection.queue = connection.queue.then(() =>
          this.handleFrame(connection, payload, generation).catch((error: unknown) => {
            this.reportFailure(error);
            this.closeConnection(connection);
          }),
        );
      },
      onClose: (connId) => {
        const connection = this.connections.get(connId);
        if (connection === undefined) return;
        connection.closed = true;
        connection.session?.close();
        this.connections.delete(connId);
        if (this.pending?.connId === connId) this.endPending();
      },
      onError: (reason) => {
        if (generation !== this.generation) return;
        reportDiagnostic('browser-bridge.failed', undefined, { reason: `listen:${reason}` });
        this.options.onUnavailable?.(reason);
      },
    };
    try {
      await transport.start(name, handler);
    } catch (error) {
      this.generation += 1;
      const code = (error as { code?: unknown }).code;
      reportDiagnostic('browser-bridge.failed', undefined, {
        reason: `start:${typeof code === 'string' ? code : 'unknown'}`,
      });
      throw new BrowserBridgeError(code === 'squatted' ? 'squatted' : 'start-failed');
    }
    this.transport = transport;
    this.listening = true;
  }

  private async stopListening(): Promise<void> {
    this.generation += 1;
    this.endPending();
    for (const connection of this.connections.values()) {
      connection.closed = true;
      connection.session?.close();
    }
    this.connections.clear();
    const transport = this.transport;
    this.transport = null;
    this.listening = false;
    this.recentFinds.clear();
    if (transport !== null) await transport.stop();
  }

  // -------------------------------------------------------------------------------------------
  // Frames

  private async handleFrame(
    connection: Connection,
    payload: Buffer,
    generation: number,
  ): Promise<void> {
    if (connection.closed) return;
    const message = decodeFrame(payload);
    switch (message.t) {
      case 'pair-commit':
        return this.pairCommit(connection, message, generation);
      case 'pair-reveal':
        return this.pairReveal(connection, message, generation);
      case 'pair-confirm':
        return this.pairConfirm(connection, message, generation);
      case 'hello':
        return this.hello(connection, message, generation);
      case 'find':
      case 'get':
        return this.request(connection, message, generation);
    }
  }

  /** Sends the one answer of a frame, if the connection, the generation and the lock allow it. */
  private answer(connection: Connection, generation: number, message: unknown): void {
    if (connection.closed || generation !== this.generation) return;
    if (!this.options.isUnlocked()) {
      this.closeConnection(connection);
      return;
    }
    this.deliver(connection, message);
  }

  /** Writes one answer; a connection that ended meanwhile is closed instead (false). */
  private deliver(connection: Connection, message: unknown): boolean {
    try {
      this.transport?.send(connection.id, encodeMessage(message));
      return this.transport !== null;
    } catch (error) {
      this.reportFailure(error);
      this.closeConnection(connection);
      return false;
    }
  }

  /** A plaintext error as the answer, then the connection ends. */
  private refuse(connection: Connection, generation: number, code: BrowserErrorCode): void {
    this.answer(connection, generation, errorMessage(code));
    this.closeConnection(connection);
  }

  private closeConnection(connection: Connection): void {
    if (connection.closed) return;
    connection.closed = true;
    connection.session?.close();
    this.transport?.close(connection.id);
    if (this.pending?.connId === connection.id) this.endPending();
  }

  private closePairingConnections(pairingId: string): void {
    for (const connection of this.connections.values()) {
      if (connection.pairingId === pairingId) this.closeConnection(connection);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Pairing

  private async pairCommit(
    connection: Connection,
    message: Extract<ExtensionMessage, { t: 'pair-commit' }>,
    generation: number,
  ): Promise<void> {
    if (connection.session !== null || connection.pairingId !== null) {
      throw new BrowserProtocolError('STATE');
    }
    if (this.pending !== null) {
      this.refuse(connection, generation, 'BUSY');
      return;
    }
    if (!admit(this.pairingAttempts, this.now(), PAIRING_WINDOW_MS, PAIRING_ATTEMPTS)) {
      this.refuse(connection, generation, 'RATE_LIMITED');
      return;
    }
    const pairing = await AppPairing.start(message);
    if (connection.closed || generation !== this.generation || this.pending !== null) {
      pairing.dispose();
      if (!connection.closed) this.refuse(connection, generation, 'BUSY');
      return;
    }
    const abort = new AbortController();
    const timer = setTimeout(
      () => this.pairingTimedOut(connection, generation),
      this.pairingTimeoutMs,
    );
    this.pending = {
      connId: connection.id,
      pairing,
      stage: 'app-sent',
      abort,
      decision: null,
      markEntered: () => undefined,
      timer,
    };
    this.answer(connection, generation, pairing.appMessage());
  }

  private async pairReveal(
    connection: Connection,
    message: Extract<ExtensionMessage, { t: 'pair-reveal' }>,
    generation: number,
  ): Promise<void> {
    const pending = this.pendingOf(connection, 'app-sent');
    const code = await pending.pairing.receiveReveal(message);
    if (this.pending !== pending || connection.closed) return;
    pending.stage = 'revealed';
    const { signal } = pending.abort;
    const entered = new Promise<void>((resolve) => {
      pending.markEntered = resolve;
    });
    // Resolves null on "Ablehnen", on a failing dialog and when the pairing ends otherwise.
    pending.decision = new Promise((resolve) => {
      signal.addEventListener('abort', () => resolve(null), { once: true });
      this.options.confirmPairing({ code, signal, entered }).then(resolve, () => resolve(null));
    });
    void pending.decision.then((decision) => {
      // "Ablehnen" while the extension still waits for the code: nothing to answer, the
      // connection ends. During pair-confirm, pairConfirm answers REJECTED itself.
      if (decision === null && this.pending === pending && pending.stage === 'revealed') {
        this.endPending();
        this.closeConnection(connection);
      }
    });
    this.answer(connection, generation, pairShownMessage());
  }

  private async pairConfirm(
    connection: Connection,
    message: Extract<ExtensionMessage, { t: 'pair-confirm' }>,
    generation: number,
  ): Promise<void> {
    const pending = this.pendingOf(connection, 'revealed');
    pending.stage = 'confirming';
    await pending.pairing.receiveConfirm(message);
    // The extension has the code: only now may "Verbinden" count.
    pending.markEntered();
    const decision = await (pending.decision ?? Promise.resolve(null));
    if (this.pending !== pending || connection.closed || generation !== this.generation) return;
    if (decision === null) {
      this.endPending();
      this.refuse(connection, generation, 'REJECTED');
      return;
    }
    const browserName = decision.browserName.trim().slice(0, MAX_BROWSER_NAME_LENGTH);
    const { message: confirm, result } = await pending.pairing.complete();
    this.endPending();
    const stillOpen = () =>
      !connection.closed && generation === this.generation && this.options.isUnlocked();
    try {
      await this.serialized(async () => {
        if (!stillOpen()) {
          this.closeConnection(connection);
          return;
        }
        const current = await this.load();
        if (!current.enabled) throw new BrowserProtocolError('STATE');
        await this.save({
          ...current,
          pairings: [
            ...current.pairings,
            {
              pairingId: result.pairingId,
              browserName: browserName === '' ? 'Browser' : browserName,
              secret: encodeBase64Url(result.secret),
              createdAt: new Date(this.now()).toISOString(),
              paused: false,
              lastUsedAt: null,
              handedOverAt: [],
            },
          ],
        });
        // Still in the same step as the write: locking (stop) waits for it. Without app-confirm
        // the extension stores nothing, so a pairing that cannot be confirmed is removed again.
        if (stillOpen() && this.deliver(connection, confirm)) return;
        this.closeConnection(connection);
        const stored = await this.load();
        await this.save({
          ...stored,
          pairings: stored.pairings.filter((pairing) => pairing.pairingId !== result.pairingId),
        });
      });
    } finally {
      result.secret.fill(0);
    }
  }

  private pendingOf(connection: Connection, stage: PendingPairing['stage']): PendingPairing {
    const pending = this.pending;
    if (pending === null || pending.connId !== connection.id || pending.stage !== stage) {
      throw new BrowserProtocolError('STATE');
    }
    return pending;
  }

  private pairingTimedOut(connection: Connection, generation: number): void {
    const pending = this.pending;
    if (pending?.connId !== connection.id) return;
    const awaitingAnswer = pending.stage === 'confirming';
    this.endPending();
    // Only a pair-confirm still waits for its answer; otherwise the connection just ends.
    if (awaitingAnswer) this.refuse(connection, generation, 'TIMEOUT');
    else this.closeConnection(connection);
  }

  /** Ends the open pairing: the dialog closes, all values are forgotten. */
  private endPending(): void {
    const pending = this.pending;
    if (pending === null) return;
    this.pending = null;
    clearTimeout(pending.timer);
    pending.abort.abort();
    pending.pairing.dispose();
  }

  // -------------------------------------------------------------------------------------------
  // Sessions and requests

  private async hello(
    connection: Connection,
    message: Extract<ExtensionMessage, { t: 'hello' }>,
    generation: number,
  ): Promise<void> {
    if (connection.session !== null || this.pending?.connId === connection.id) {
      throw new BrowserProtocolError('STATE');
    }
    const pairing = (await this.load()).pairings.find(
      (candidate) => candidate.pairingId === message.pairingId,
    );
    if (pairing === undefined) {
      this.refuse(connection, generation, 'UNKNOWN_PAIRING');
      return;
    }
    if (pairing.paused) {
      this.refuse(connection, generation, 'PAUSED');
      return;
    }
    const secretBytes = decodeBase64Url(pairing.secret, PAIRING_SECRET_BYTES);
    let accepted: Awaited<ReturnType<typeof acceptAppSession>>;
    try {
      accepted = await acceptAppSession(message, await importPairingSecret(secretBytes));
    } finally {
      secretBytes.fill(0);
    }
    // "Trennen" or a pause may have happened while the keys were derived.
    const still = (await this.load()).pairings.find(
      (candidate) => candidate.pairingId === pairing.pairingId,
    );
    if (connection.closed || generation !== this.generation || still?.paused !== false) {
      accepted.session.close();
      this.closeConnection(connection);
      return;
    }
    connection.session = accepted.session;
    connection.pairingId = pairing.pairingId;
    this.answer(connection, generation, accepted.helloOk);
  }

  private async request(
    connection: Connection,
    message: SealedEnvelope<'find' | 'get'>,
    generation: number,
  ): Promise<void> {
    const session = connection.session;
    const pairingId = connection.pairingId;
    if (session === null || pairingId === null) throw new BrowserProtocolError('STATE');
    const opened = await session.open(message);
    const pairing = await this.validPairing(connection, pairingId);
    if (pairing === null) return;
    const now = this.now();
    const limits = this.limitsOf(pairing, now);
    if (opened.t === 'find') {
      if (!admit(limits.finds, now, MINUTE_MS, FIND_PER_MINUTE)) {
        await this.pauseFor(connection, pairingId, generation);
        return;
      }
      await this.find(connection, pairingId, opened.body, generation);
      return;
    }
    if (!this.admitGet(limits, now)) {
      await this.pauseFor(connection, pairingId, generation);
      return;
    }
    await this.get(connection, pairing, opened.body, generation);
  }

  /** At most GET_PER_MINUTE gets in any minute and GET_PER_HOUR in any hour. */
  private admitGet(limits: Limits, now: number): boolean {
    while (limits.gets.length > 0 && (limits.gets[0] ?? 0) <= now - HOUR_MS) limits.gets.shift();
    const lastMinute = limits.gets.filter((time) => time > now - MINUTE_MS).length;
    if (lastMinute >= GET_PER_MINUTE || limits.gets.length >= GET_PER_HOUR) return false;
    limits.gets.push(now);
    return true;
  }

  /**
   * The counters of a pairing. They live in memory and survive locking; after a restart the
   * gets start from the stored handovers of the last hour.
   */
  private limitsOf(pairing: StoredPairing, now: number): Limits {
    let limits = this.limits.get(pairing.pairingId);
    if (limits === undefined) {
      const gets = pairing.handedOverAt
        .map((time) => Date.parse(time))
        .filter((time) => time > now - HOUR_MS && time <= now)
        .sort((a, b) => a - b);
      limits = { finds: [], gets };
      this.limits.set(pairing.pairingId, limits);
    }
    return limits;
  }

  /** The stored pairing of a session, re-read: a revoked one closes the connection. */
  private async validPairing(
    connection: Connection,
    pairingId: string,
  ): Promise<StoredPairing | null> {
    if (!this.options.isUnlocked()) {
      this.closeConnection(connection);
      return null;
    }
    const pairing = (await this.load()).pairings.find(
      (candidate) => candidate.pairingId === pairingId,
    );
    if (pairing === undefined || connection.closed) {
      this.closeConnection(connection);
      return null;
    }
    if (pairing.paused) {
      await this.sealed(connection, 'refused', { code: 'PAUSED' });
      return null;
    }
    return pairing;
  }

  /** Over a limit: the pairing pauses (stored) and the request gets RATE_LIMITED. */
  private async pauseFor(connection: Connection, pairingId: string, generation: number) {
    await this.serialized(async () => {
      const current = await this.load();
      await this.save({
        ...current,
        pairings: current.pairings.map((pairing) =>
          pairing.pairingId === pairingId ? { ...pairing, paused: true } : pairing,
        ),
      });
    });
    reportDiagnostic('browser-bridge.failed', undefined, { reason: 'paused' });
    if (generation !== this.generation) return;
    await this.sealed(connection, 'refused', { code: 'RATE_LIMITED' });
  }

  private originOf(input: string): { origin: string; host: string } | BrowserErrorCode {
    const normalized = normalizeRequestOrigin(input);
    if (normalized.ok) return { origin: normalized.origin, host: normalized.host };
    return normalized.reason === 'not-https' ? 'NOT_HTTPS' : 'INVALID_ORIGIN';
  }

  private async find(
    connection: Connection,
    pairingId: string,
    body: SealedBodies['find'],
    generation: number,
  ): Promise<void> {
    const origin = this.originOf(body.origin);
    if (typeof origin === 'string') {
      await this.sealed(connection, 'refused', { code: origin });
      return;
    }
    const matches = (await this.options.logins.candidates())
      .filter(
        (candidate) =>
          candidate.username.length <= MAX_LISTED_TEXT &&
          candidate.websites.some((website) => originsMatch(website, origin.origin)),
      )
      .slice(0, MAX_FIND_MATCHES)
      .map(({ entryId, title, username }) => ({
        entryId,
        title: title.slice(0, MAX_LISTED_TEXT),
        username,
      }));
    if (generation !== this.generation) return;
    if ((await this.validPairing(connection, pairingId)) === null) return;
    let finds = this.recentFinds.get(pairingId);
    if (finds === undefined) {
      finds = new Map();
      this.recentFinds.set(pairingId, finds);
    }
    finds.set(origin.origin, this.now());
    await this.sealed(connection, 'find-result', { matches });
  }

  private async get(
    connection: Connection,
    pairing: StoredPairing,
    body: SealedBodies['get'],
    generation: number,
  ): Promise<void> {
    const origin = this.originOf(body.origin);
    if (typeof origin === 'string') {
      await this.sealed(connection, 'refused', { code: origin });
      return;
    }
    const foundAt = this.recentFinds.get(pairing.pairingId)?.get(origin.origin);
    if (foundAt === undefined || this.now() - foundAt > FIND_WINDOW_MS) {
      await this.sealed(connection, 'refused', { code: 'NO_RECENT_FIND' });
      return;
    }
    const login = await this.options.logins.get(body.entryId);
    // The origin is checked at the entry again; a mismatch looks like a missing entry.
    if (login === null || !login.websites.some((website) => originsMatch(website, origin.origin))) {
      await this.sealed(connection, 'refused', { code: 'NOT_FOUND' });
      return;
    }
    if (
      login.username.length > MAX_HANDED_USERNAME ||
      login.password.length > MAX_HANDED_PASSWORD
    ) {
      await this.sealed(connection, 'refused', { code: 'TOO_LARGE' });
      return;
    }
    if (generation !== this.generation) return;
    const current = await this.validPairing(connection, pairing.pairingId);
    if (current === null) return;
    // No handover without its audit event, and none that a restart could forget: the stored
    // handovers of the last hour keep the get limits across a restart (ADR 0012). Both are
    // written before the answer; if one fails, the connection ends without it.
    await this.options.recordHandover({ entryId: body.entryId, pairingId: pairing.pairingId });
    await this.serialized(async () => {
      const stored = await this.load();
      const now = this.now();
      await this.save({
        ...stored,
        pairings: stored.pairings.map((candidate) =>
          candidate.pairingId === pairing.pairingId
            ? {
                ...candidate,
                lastUsedAt: new Date(now).toISOString(),
                handedOverAt: [
                  ...candidate.handedOverAt.filter((time) => Date.parse(time) > now - HOUR_MS),
                  new Date(now).toISOString(),
                ].slice(-GET_PER_HOUR),
              }
            : candidate,
        ),
      });
    });
    if ((await this.validPairing(connection, pairing.pairingId)) === null) return;
    const sent = await this.sealed(connection, 'get-result', {
      username: login.username,
      password: login.password,
    });
    if (!sent) return;
    this.handoverList = [
      {
        at: new Date(this.now()).toISOString(),
        pairingId: pairing.pairingId,
        browserName: current.browserName,
        host: origin.host,
      },
      ...this.handoverList,
    ].slice(0, MAX_HANDOVERS);
    this.changed();
    try {
      this.options.notify(
        messages().desktop.notifications.credentialsHandedOver(current.browserName),
      );
    } catch {
      // A missing notification must not undo the handover; the list and the audit log keep it.
    }
  }

  /** Seals and sends one answer; false if the session or the connection ended meanwhile. */
  private async sealed<T extends 'find-result' | 'get-result' | 'refused'>(
    connection: Connection,
    type: T,
    body: SealedBodies[T],
  ): Promise<boolean> {
    const session = connection.session;
    if (session === null || connection.closed) return false;
    const envelope = await session.seal(type, body);
    if (connection.closed || session.closed || !this.options.isUnlocked()) {
      this.closeConnection(connection);
      return false;
    }
    return this.deliver(connection, envelope);
  }

  // -------------------------------------------------------------------------------------------
  // Store

  private empty(): StoredBridge {
    return { version: 1, enabled: false, pairings: [] };
  }

  private async load(): Promise<StoredBridge> {
    if (this.bridge !== null) return this.bridge;
    const stored = await this.options.store.getProtectedMetadata<unknown>(
      BROWSER_PAIRINGS_NAMESPACE,
    );
    let bridge = this.empty();
    if (stored !== null) {
      const parsed = storedBridgeSchema.safeParse(stored);
      if (parsed.success) bridge = parsed.data;
      else reportDiagnostic('browser-bridge.failed', undefined, { reason: 'stored-invalid' });
    }
    this.bridge = bridge;
    return bridge;
  }

  private async save(next: StoredBridge): Promise<void> {
    const parsed = storedBridgeSchema.parse(next);
    await this.options.store.setProtectedMetadata(BROWSER_PAIRINGS_NAMESPACE, parsed);
    this.bridge = parsed;
    this.changed();
  }

  private changed(): void {
    try {
      this.options.onChanged?.();
    } catch {
      // Telling the settings must not undo a write or a handover.
    }
  }

  /** Changes of the switch and the pairings run one after another. */
  private serialized<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.operations.then(operation);
    this.operations = result.catch(() => undefined);
    return result;
  }

  private reportFailure(error: unknown): void {
    const code =
      error instanceof BrowserProtocolError
        ? error.code
        : ((error as { code?: unknown } | null)?.code ?? 'unknown');
    reportDiagnostic('browser-bridge.failed', undefined, {
      reason: typeof code === 'string' ? code : 'unknown',
    });
  }
}
