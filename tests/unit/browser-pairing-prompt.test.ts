import { describe, expect, it, vi } from 'vitest';

import {
  BrowserPairingAnswerError,
  BrowserPairingPrompt,
  type BrowserPairingRequest,
} from '../../src/main/services/browser-pairing-prompt';
import { BROWSER_PAIRING_CONNECT_DELAY_MS } from '../../src/shared/models';

function setup() {
  let clock = 1_000;
  const shown: Array<BrowserPairingRequest | null> = [];
  const flash = vi.fn<(on: boolean) => void>();
  const prompt = new BrowserPairingPrompt({
    show: (request) => shown.push(request),
    flash,
    now: () => clock,
  });
  const controller = new AbortController();
  let markEntered!: () => void;
  const entered = new Promise<void>((resolve) => {
    markEntered = resolve;
  });
  const decision = prompt.confirm({ code: '123456', signal: controller.signal, entered });
  const request = shown[0] as BrowserPairingRequest;
  return {
    prompt,
    shown,
    flash,
    controller,
    decision,
    request,
    advance: (ms: number) => {
      clock += ms;
    },
    /** The extension's pair-confirm has been verified. */
    enter: async () => {
      markEntered();
      await entered;
      await Promise.resolve();
    },
  };
}

const never = new Promise<void>(() => undefined);

describe('BrowserPairingPrompt (ADR 0012)', () => {
  it('zeigt die Anfrage mit dem Code und lässt die Taskleiste blinken', () => {
    const { prompt, request, flash } = setup();
    expect(request).toEqual({
      requestId: expect.any(String) as unknown,
      code: '123456',
      entered: false,
    });
    expect(prompt.current()).toEqual(request);
    expect(flash).toHaveBeenCalledWith(true);
  });

  it('nimmt „Verbinden“ erst an, wenn die Erweiterung den Code geschickt hat', async () => {
    const { prompt, request, decision, advance, shown, enter } = setup();
    advance(BROWSER_PAIRING_CONNECT_DELAY_MS);
    expect(() =>
      prompt.answer({ requestId: request.requestId, accept: true, browserName: 'Chrome' }),
    ).toThrow(new BrowserPairingAnswerError('not-entered'));
    // The request stays open with the code, and nothing was hidden.
    expect(prompt.current()).toEqual(request);
    expect(shown).toEqual([request]);

    await enter();
    const again = { ...request, entered: true };
    expect(shown).toEqual([request, again]);
    expect(prompt.current()).toEqual(again);
    prompt.answer({ requestId: request.requestId, accept: true, browserName: 'Chrome' });
    await expect(decision).resolves.toEqual({ browserName: 'Chrome' });
  });

  it('nimmt „Verbinden“ erst nach 1,5 Sekunden an', async () => {
    const { prompt, request, decision, advance, shown, flash, enter } = setup();
    await enter();
    advance(BROWSER_PAIRING_CONNECT_DELAY_MS - 1);
    expect(() =>
      prompt.answer({ requestId: request.requestId, accept: true, browserName: 'Chrome' }),
    ).toThrow(new BrowserPairingAnswerError('too-early'));
    expect(prompt.current()).toEqual({ ...request, entered: true });

    advance(1);
    prompt.answer({ requestId: request.requestId, accept: true, browserName: '  Chrome  ' });
    await expect(decision).resolves.toEqual({ browserName: 'Chrome' });
    expect(prompt.current()).toBeNull();
    expect(shown.at(-1)).toBeNull();
    expect(flash).toHaveBeenLastCalledWith(false);
  });

  it('kürzt den Browsernamen auf 60 Zeichen', async () => {
    const { prompt, request, decision, advance, enter } = setup();
    await enter();
    advance(BROWSER_PAIRING_CONNECT_DELAY_MS);
    prompt.answer({ requestId: request.requestId, accept: true, browserName: 'x'.repeat(80) });
    await expect(decision).resolves.toEqual({ browserName: 'x'.repeat(60) });
  });

  it('lässt „Ablehnen“ sofort zu', async () => {
    const { prompt, request, decision } = setup();
    prompt.answer({ requestId: request.requestId, accept: false });
    await expect(decision).resolves.toBeNull();
  });

  it('weist eine Antwort auf eine nicht offene Anfrage zurück', async () => {
    const { prompt, request, decision, advance, enter } = setup();
    await enter();
    advance(BROWSER_PAIRING_CONNECT_DELAY_MS);
    expect(() => prompt.answer({ requestId: 'eine-andere-anfrage', accept: true })).toThrow(
      new BrowserPairingAnswerError('not-open'),
    );
    prompt.answer({ requestId: request.requestId, accept: false });
    await expect(decision).resolves.toBeNull();
    expect(() => prompt.answer({ requestId: request.requestId, accept: true })).toThrow(
      new BrowserPairingAnswerError('not-open'),
    );
  });

  it('endet als abgelehnt bei Zeitablauf, Sperre oder einer neueren Anfrage', async () => {
    const first = setup();
    first.controller.abort();
    await expect(first.decision).resolves.toBeNull();
    expect(first.prompt.current()).toBeNull();
    expect(first.shown.at(-1)).toBeNull();

    const second = setup();
    second.prompt.cancel();
    await expect(second.decision).resolves.toBeNull();
    expect(second.flash).toHaveBeenLastCalledWith(false);

    const third = setup();
    const newer = third.prompt.confirm({
      code: '654321',
      signal: new AbortController().signal,
      entered: never,
    });
    await expect(third.decision).resolves.toBeNull();
    expect(third.prompt.current()).toMatchObject({ code: '654321' });
    third.prompt.cancel();
    await expect(newer).resolves.toBeNull();
  });

  it('zeigt nichts für ein bereits abgebrochenes Signal', async () => {
    const shown: Array<BrowserPairingRequest | null> = [];
    const prompt = new BrowserPairingPrompt({
      show: (request) => shown.push(request),
      flash: vi.fn(),
    });
    const controller = new AbortController();
    controller.abort();
    await expect(
      prompt.confirm({ code: '111111', signal: controller.signal, entered: never }),
    ).resolves.toBeNull();
    expect(shown).toEqual([]);
  });
});
