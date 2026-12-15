/**
 * One remote value that follows a target the caller derives from CURRENT view state.
 *
 * - `key` says WHAT is wanted (which query, which entry, which vault).
 * - `token` says HOW FRESH it has to be (vault revision, manual retry count).
 *
 * The resource never stores a loading flag and has no generation counter. A response is used only
 * if the key and token of its request still equal the target read at the moment it arrives;
 * otherwise it is dropped. After every response (used, dropped or failed) `ensure()` runs again,
 * so whenever the target differs from the last settled request, a request for it is in flight.
 * "Loading" is derived by the caller: target key !== settled key.
 */
export interface ResourceTarget<Args> {
  key: string;
  token: string;
  args: Args;
  /** True while the caller is still collecting input (search debounce): nothing is requested. */
  deferred?: boolean;
}

export interface SettledResource<Value> {
  key: string;
  token: string;
  /** Present after a success. A failure keeps the previous value if it was for the same key. */
  value: Value | undefined;
  error: unknown;
}

export interface LatestResource {
  /** Idempotent. Call after every commit of the owning component and after every signal. */
  ensure(): void;
  /**
   * A value for the current target arrived by another way (a pushed snapshot). It counts as
   * settled; a request that is still in flight is older than the push and will be dropped if the
   * caller changed the token before adopting.
   */
  adopt(): void;
  /** The owner dropped its value: the next ensure() asks again, even for the same key and token. */
  forget(): void;
  /** Stops deliveries and new requests (unmount, lock). */
  dispose(): void;
}

interface Request {
  key: string;
  token: string;
}

export function createLatestResource<Args, Value>(options: {
  /** Must read the current target, never a captured one. */
  target: () => ResourceTarget<Args> | null;
  fetch: (args: Args) => Promise<Value>;
  /** The only place the owner's state is written. */
  commit: (settled: SettledResource<Value>) => void;
}): LatestResource {
  let inFlight: Request | null = null;
  let settled: Request | null = null;
  let disposed = false;

  const ensure = (): void => {
    if (disposed) return;
    const target = options.target();
    if (target === null || target.deferred === true) return;
    if (settled !== null && settled.key === target.key && settled.token === target.token) return;
    // Same key already on the way: let it finish, its response is dropped as stale and the
    // trailing ensure() below asks once more. A burst of change events costs two requests.
    if (inFlight !== null && inFlight.key === target.key) return;

    const request: Request = { key: target.key, token: target.token };
    inFlight = request;
    const settle = (value: Value | undefined, error: unknown): void => {
      if (inFlight === request) inFlight = null;
      if (disposed) return;
      const current = options.target();
      if (current !== null && current.key === request.key && current.token === request.token) {
        settled = request;
        options.commit({ key: request.key, token: request.token, value, error });
      }
      ensure();
    };
    // The executor runs at once, so the request starts now; a synchronous throw becomes the
    // rejection as it is (main's error object keeps its code and action).
    const pending = new Promise<Value>((resolve) => resolve(options.fetch(target.args)));
    pending.then(
      (value) => settle(value, null),
      (error: unknown) => settle(undefined, error ?? new Error('unknown')),
    );
  };

  return {
    ensure,
    adopt: () => {
      const target = options.target();
      if (target !== null) settled = { key: target.key, token: target.token };
    },
    forget: () => {
      settled = null;
    },
    dispose: () => {
      disposed = true;
    },
  };
}
