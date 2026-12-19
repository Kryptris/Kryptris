// What the popup and the keyboard shortcut do (ADR 0012): look at the active tab, ask Kryptris for
// the entries of its exact https origin (find), and fill one entry (get) into the top frame. Every
// request opens its own port and closes it afterwards. All protocol logic is the shared module.
import {
  BrowserProtocolError,
  type AppMessage,
  type BrowserErrorCode,
  ExtensionPairing,
  type ExtensionSession,
  normalizeRequestOrigin,
  type SealedBodies,
  type SealedEnvelope,
  startExtensionSession,
} from '../../src/shared/browser-protocol';
import { NativeConnection, PortError, type PortFailure } from './native';
import { fillLogin, probePage } from './page';
import { loadPairing, savePairing } from './pairing-store';

/** Every reason why nothing was found or filled; each has its own text in the popup. */
export type Failure =
  | PortFailure
  | 'not-paired'
  | 'unknown-pairing'
  | 'paused'
  | 'not-https'
  | 'unsupported'
  | 'sandboxed'
  | 'origin-changed'
  | 'no-field'
  | 'expired'
  | 'busy'
  | 'rejected'
  | 'timeout'
  | 'too-many-attempts'
  | 'code-mismatch';

export class ActionError extends Error {
  public constructor(public readonly failure: Failure) {
    super(failure);
    this.name = 'ActionError';
  }
}

/** Maps anything thrown below to a Failure; unknown errors are protocol errors. */
export function failureOf(error: unknown): Failure {
  if (error instanceof ActionError || error instanceof PortError) return error.failure;
  if (error instanceof BrowserProtocolError && error.code === 'CODE_MISMATCH') {
    return 'code-mismatch';
  }
  return 'protocol';
}

/** A tab that may be filled: its exact https origin, checked in its top frame. */
export interface Target {
  tabId: number;
  /** The normalized origin Kryptris gets in find and get. */
  origin: string;
  /** The host in punycode, as the popup shows it. */
  host: string;
  /** `location.origin` of the top frame, which the fill function checks again. */
  pageOrigin: string;
  /** The top frame has exactly one visible password field. */
  fillable: boolean;
}

/** The host of a tab for the popup, even where nothing can be filled (http). */
export function hostOf(url: string | undefined): string | null {
  try {
    const parsed = new URL(url ?? '');
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.host : null;
  } catch {
    return null;
  }
}

async function probe(tabId: number) {
  try {
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      world: 'ISOLATED',
      func: probePage,
    });
    return frame?.result ?? null;
  } catch {
    // A page the browser keeps extensions away from (settings, store, PDF viewer).
    return null;
  }
}

/**
 * The origin of a tab's address, only for a plain https address. The whole address is checked
 * before its origin is taken: `new URL('blob:https://bank.example/…').origin` is
 * `https://bank.example`, and userinfo disappears from an origin too; both are refused (ADR 0012).
 */
function tabOrigin(address: string): string {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new ActionError('unsupported');
  }
  if (url.protocol === 'http:') throw new ActionError('not-https');
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') {
    throw new ActionError('unsupported');
  }
  return url.origin;
}

/** Checks the tab: an https URL and a top frame with exactly that, non-opaque origin. */
export async function inspectTab(tab: chrome.tabs.Tab): Promise<Target> {
  if (tab.id === undefined || tab.url === undefined) throw new ActionError('unsupported');
  const normalized = normalizeRequestOrigin(tabOrigin(tab.url));
  if (!normalized.ok) {
    throw new ActionError(normalized.reason === 'not-https' ? 'not-https' : 'unsupported');
  }
  const page = await probe(tab.id);
  if (page === null) throw new ActionError('unsupported');
  if (page.opaque) throw new ActionError('sandboxed');
  // The document itself, not only its origin: a blob: document has the origin of its creator.
  if (page.protocol !== 'https:') throw new ActionError('unsupported');
  const pageOrigin = normalizeRequestOrigin(page.origin);
  if (!pageOrigin.ok || pageOrigin.origin !== normalized.origin) {
    throw new ActionError('origin-changed');
  }
  return {
    tabId: tab.id,
    origin: normalized.origin,
    host: normalized.host,
    pageOrigin: page.origin,
    fillable: page.fillable,
  };
}

function failureOfCode(code: BrowserErrorCode): Failure {
  switch (code) {
    case 'UNKNOWN_PAIRING':
      return 'unknown-pairing';
    case 'PAUSED':
    case 'RATE_LIMITED':
      return 'paused';
    case 'NOT_HTTPS':
      return 'not-https';
    case 'INVALID_ORIGIN':
      return 'unsupported';
    case 'NO_RECENT_FIND':
    case 'NOT_FOUND':
      return 'expired';
    case 'BUSY':
      return 'busy';
    case 'REJECTED':
      return 'rejected';
    case 'TIMEOUT':
      return 'timeout';
    case 'PROTOCOL':
    case 'TOO_LARGE':
      return 'protocol';
  }
}

/** One port, one session, one request: hello, then `type`, then the port closes. */
async function sealedRequest<T extends 'find' | 'get'>(
  type: T,
  body: SealedBodies[T],
): Promise<SealedBodies['find-result'] | SealedBodies['get-result']> {
  const pairing = await loadPairing();
  if (pairing === null) throw new ActionError('not-paired');
  const connection = NativeConnection.open();
  let session: ExtensionSession | null = null;
  try {
    const start = startExtensionSession(pairing.pairingId, pairing.secret);
    const reply = await connection.request(start.hello);
    // An unauthenticated error is only a hint; the stored pairing stays (ADR 0012).
    if (reply.t === 'error') throw new ActionError(failureOfCode(reply.code));
    if (reply.t !== 'hello-ok') throw new ActionError('protocol');
    session = await start.accept(reply);
    const answer = await connection.request(await session.seal(type, body));
    const opened = await session.open(envelopeOf(answer));
    if (opened.t === 'refused') throw new ActionError(failureOfCode(opened.body.code));
    if (opened.t !== (type === 'find' ? 'find-result' : 'get-result')) {
      throw new ActionError('protocol');
    }
    return opened.body;
  } finally {
    session?.close();
    connection.close();
  }
}

/** After hello-ok only sealed answers count. */
function envelopeOf(message: AppMessage): SealedEnvelope {
  if (message.t === 'find-result' || message.t === 'get-result' || message.t === 'refused') {
    return message;
  }
  throw new ActionError('protocol');
}

export type Match = SealedBodies['find-result']['matches'][number];

/** The entries of the target's origin: title and username, never a password. */
export async function findEntries(target: Target): Promise<Match[]> {
  const result = await sealedRequest('find', { origin: target.origin });
  if (!('matches' in result)) throw new ActionError('protocol');
  return result.matches;
}

/**
 * Fills one entry: the tab and its top frame are checked again before Kryptris is asked (a page
 * that changed or has no single password field costs no handover), and once more inside the page.
 */
export async function fillEntry(target: Target, entryId: string): Promise<void> {
  const tab = await chrome.tabs.get(target.tabId);
  const current = await inspectTab(tab).catch((error: unknown) => {
    throw new ActionError(failureOf(error) === 'unsupported' ? 'origin-changed' : failureOf(error));
  });
  if (current.origin !== target.origin || current.pageOrigin !== target.pageOrigin) {
    throw new ActionError('origin-changed');
  }
  if (!current.fillable) throw new ActionError('no-field');
  const login = await sealedRequest('get', { entryId, origin: target.origin });
  if (!('password' in login)) throw new ActionError('protocol');
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId: target.tabId, frameIds: [0] },
    world: 'ISOLATED',
    func: fillLogin,
    args: [target.pageOrigin, login.username, login.password],
  });
  const outcome = frame?.result;
  if (outcome === 'filled') return;
  if (outcome === 'opaque') throw new ActionError('sandboxed');
  if (outcome === 'no-field') throw new ActionError('no-field');
  throw new ActionError('origin-changed');
}

/**
 * One pairing over one port (ADR 0012): `start` sends the commitment and the reveal, after which
 * Kryptris shows its code; `confirm` takes the code the user typed and waits for "Verbinden" in
 * Kryptris. The pairing is stored only after Kryptris' confirmation was verified.
 */
export class PairingFlow {
  private constructor(
    private readonly connection: NativeConnection,
    private readonly pairing: ExtensionPairing,
  ) {}

  public static async start(): Promise<PairingFlow> {
    const pairing = await ExtensionPairing.start();
    const connection = NativeConnection.open();
    try {
      const app = await connection.request(pairing.commitMessage());
      if (app.t === 'error') {
        throw new ActionError(
          app.code === 'RATE_LIMITED' ? 'too-many-attempts' : failureOfCode(app.code),
        );
      }
      if (app.t !== 'pair-app') throw new ActionError('protocol');
      const shown = await connection.request(await pairing.receiveApp(app));
      if (shown.t !== 'pair-shown') throw new ActionError('protocol');
      return new PairingFlow(connection, pairing);
    } catch (error) {
      pairing.dispose();
      connection.close();
      throw error;
    }
  }

  /**
   * A mistyped code throws code-mismatch and allows another try; every other failure ends the
   * pairing. A connection Kryptris closes now was declined, timed out or locked.
   */
  public async confirm(typedCode: string): Promise<void> {
    const confirm = await this.pairing.confirm(typedCode);
    try {
      const answer = await this.connection.request(confirm);
      if (answer.t === 'error') throw new ActionError(failureOfCode(answer.code));
      if (answer.t !== 'app-confirm') throw new ActionError('protocol');
      await savePairing(await this.pairing.finish(answer));
    } catch (error) {
      if (error instanceof PortError && error.failure === 'app-unavailable') {
        throw new ActionError('rejected');
      }
      throw error;
    } finally {
      this.cancel();
    }
  }

  public cancel(): void {
    this.pairing.dispose();
    this.connection.close();
  }
}
