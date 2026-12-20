import { Link2, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import {
  BROWSER_PAIRING_CONNECT_DELAY_MS,
  type BrowserPairingRequestDto,
} from '../../shared/models';
import { useMessages } from '../i18n';
import type { Notify } from '../types';
import { type ErrorDetail, describeError } from '../utils';
import { Button, Field, InlineNotice, Modal } from './ui';

/** The longest browser name main keeps (ADR 0012). */
const MAX_BROWSER_NAME_LENGTH = 60;

/**
 * The dialog „Browser-Erweiterung verbinden?“ (ADR 0012), shown while Kryptris is unlocked and
 * main has an open pairing request. Main flashes the taskbar instead of taking the focus and
 * holds one request at a time; it ends the request after two minutes and on lock. Once the
 * extension has sent the code back, main shows the same request again with `entered`; the key
 * stays, so the name and the 1.5 s keep running.
 */
export function BrowserPairingDialog({ notify }: { notify: Notify }) {
  const [request, setRequest] = useState<BrowserPairingRequestDto | null>(null);

  useEffect(() => {
    let active = true;
    // Once main has said something, its word counts over the status read below.
    let heard = false;
    const remove = window.vaulta.events.onBrowserPairingRequest((next) => {
      heard = true;
      if (active) setRequest(next);
    });
    // A request that was opened before this page loaded.
    window.vaulta.browser.status().then(
      (status) => {
        if (active && !heard) setRequest(status.pairingRequest);
      },
      () => undefined,
    );
    return () => {
      active = false;
      remove();
    };
  }, []);

  if (request === null) return null;
  return (
    <PairingRequest
      key={request.requestId}
      request={request}
      notify={notify}
      onEnded={() => setRequest(null)}
    />
  );
}

function PairingRequest({
  request,
  notify,
  onEnded,
}: {
  request: BrowserPairingRequestDto;
  notify: Notify;
  onEnded: () => void;
}) {
  const m = useMessages();
  const text = m.browserBridge.pairing;
  const waitId = useId();
  const [name, setName] = useState('');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorDetail | null>(null);
  // Set before the first await, so that a second click in the same frame sends nothing.
  const running = useRef(false);

  // "Verbinden" only after 1.5 s: a click or a key meant for another window does not connect.
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), BROWSER_PAIRING_CONNECT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);

  // Until then Enter and Space do nothing at all, whatever has the focus.
  useEffect(() => {
    if (ready) return;
    const swallow = (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    for (const type of ['keydown', 'keypress', 'keyup'] as const) {
      window.addEventListener(type, swallow, true);
    }
    return () => {
      for (const type of ['keydown', 'keypress', 'keyup'] as const) {
        window.removeEventListener(type, swallow, true);
      }
    };
  }, [ready]);

  const answer = async (accept: boolean) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await window.vaulta.browser.answerPairing({
        requestId: request.requestId,
        accept,
        ...(accept ? { browserName: name.trim() } : {}),
      });
    } catch (caught: unknown) {
      const detail = describeError(caught);
      if (detail.code === 'NOT_FOUND') {
        // The request ended meanwhile (timeout, lock, the extension went away).
        notify('info', detail.message);
        onEnded();
      } else {
        setError(detail);
      }
      return;
    } finally {
      running.current = false;
      setBusy(false);
    }
    notify(accept ? 'success' : 'info', accept ? text.connected : text.rejected);
    onEnded();
  };

  // "Verbinden" waits for the code in the extension (main checks it, too) and for the 1.5 s.
  const waiting = !request.entered ? text.enterFirst : !ready ? text.wait : null;

  return (
    <Modal
      open
      title={text.title}
      description={text.intro}
      size="small"
      // Escape, the close button and the background all decline; nothing ever connects by itself.
      onClose={() => void answer(false)}
    >
      {/* No form: Enter in the name field submits nothing, and no button is the default. */}
      <div className="stack browser-pairing">
        <div className="browser-pairing__code">
          <span>{text.codeLabel}</span>
          <strong aria-label={request.code.split('').join(' ')}>{request.code}</strong>
        </div>
        <Field label={text.nameLabel}>
          <input
            data-autofocus
            value={name}
            maxLength={MAX_BROWSER_NAME_LENGTH}
            placeholder={text.namePlaceholder}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </Field>
        <InlineNotice kind="info">{text.expires}</InlineNotice>
        {waiting !== null && (
          <p className="browser-pairing__wait" id={waitId} aria-live="polite">
            {waiting}
          </p>
        )}
        {error && <InlineNotice kind="error" detail={error} />}
        <div className="modal__inline-actions">
          <Button
            type="button"
            variant="ghost"
            icon={<X />}
            disabled={busy}
            onClick={() => void answer(false)}
          >
            {text.reject}
          </Button>
          <Button
            type="button"
            variant="secondary"
            icon={<Link2 />}
            busy={busy}
            disabled={waiting !== null}
            aria-describedby={waiting === null ? undefined : waitId}
            onClick={() => void answer(true)}
          >
            {text.connect}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
