/** Longest run of synchronous work between two yields of a sliced Main-process job. */
export const TIME_SLICE_MS = 12;

/**
 * Returns a checkpoint for a long synchronous loop in the Main process. The checkpoint yields to
 * the event loop once the current slice has run for {@link TIME_SLICE_MS}, so IPC, auto-lock and
 * clipboard timers keep running. It resolves `true` when it yielded; the caller then checks
 * whether its job may still continue.
 */
export function createTimeSlicer(
  yieldControl: () => Promise<void> = () => new Promise((resolve) => setImmediate(resolve)),
): () => Promise<boolean> {
  let sliceStart = performance.now();
  return async () => {
    if (performance.now() - sliceStart < TIME_SLICE_MS) return false;
    await yieldControl();
    sliceStart = performance.now();
    return true;
  };
}
