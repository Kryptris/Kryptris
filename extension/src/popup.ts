// The popup (ADR 0012): opened by a click on the toolbar icon, which grants activeTab for the tab.
// It shows the tab's host in punycode, pairs with Kryptris on first use (the user types the code
// Kryptris shows), lists the entries for the tab's exact https origin and fills one on "Ausfüllen".
// Texts only through textContent: titles and usernames come from the vault.
import './zod-setup';

import {
  type Failure,
  failureOf,
  fillEntry,
  findEntries,
  hostOf,
  inspectTab,
  type Match,
  PairingFlow,
  type Target,
} from './actions';
import { type MessageKey, t } from './i18n';

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function content(): HTMLElement {
  const node = document.getElementById('content');
  if (node === null) throw new Error('popup.html');
  return node;
}

/** Replaces the popup's content; `state` names the view for tests and styles. */
function show(state: string, ...nodes: Node[]): void {
  const root = content();
  root.dataset.state = state;
  root.replaceChildren(...nodes);
}

function paragraph(key: MessageKey, ...substitutions: string[]): HTMLParagraphElement {
  return element('p', t(key, ...substitutions));
}

function button(key: MessageKey, onClick: () => void): HTMLButtonElement {
  const node = element('button', t(key));
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

function retry(): HTMLButtonElement {
  return button('retry', () => void start());
}

async function activeTab(): Promise<chrome.tabs.Tab | undefined> {
  if (__KRYPTRIS_EXTENSION_TEST__) {
    // Test variant only: Playwright opens the popup as a page and names the tab to work on.
    return chrome.tabs.get(Number(new URLSearchParams(location.search).get('tab')));
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function showFailure(failure: Failure, target: Target | null): void {
  switch (failure) {
    case 'not-https': {
      const hint = paragraph('httpHint');
      hint.dataset.tone = 'warning';
      show('http', hint, paragraph('nothingFilled'));
      return;
    }
    case 'sandboxed':
      show('sandboxed', paragraph('sandboxed'), paragraph('nothingFilled'));
      return;
    case 'unsupported':
      show('unsupported', paragraph('unsupported'));
      return;
    case 'origin-changed':
      show('origin-changed', paragraph('originChanged'), retry());
      return;
    case 'no-field':
      show('no-field', paragraph('noField'), retry());
      return;
    case 'app-unavailable':
      show('locked', paragraph('locked'), retry());
      return;
    case 'host-missing':
      show('host-missing', paragraph('hostMissing'), retry());
      return;
    case 'not-paired':
      show(
        'not-paired',
        paragraph('pairIntro'),
        button('pairStart', () => void pair(target)),
      );
      return;
    case 'unknown-pairing':
      show(
        'unknown-pairing',
        paragraph('unknownPairing'),
        button('reconnect', () => void pair(target)),
      );
      return;
    case 'paused':
      show('paused', paragraph('paused'), retry());
      return;
    case 'expired':
      show('expired', paragraph('expired'), retry());
      return;
    case 'busy':
      show('busy', paragraph('pairBusy'), retry());
      return;
    case 'rejected':
      show('rejected', paragraph('pairRejected'), retry());
      return;
    case 'timeout':
      show('timeout', paragraph('pairTimeout'), retry());
      return;
    case 'too-many-attempts':
      show('too-many-attempts', paragraph('pairTooMany'));
      return;
    case 'code-mismatch':
    case 'protocol':
      show('error', paragraph('error'), retry());
      return;
  }
}

/** The pairing: Kryptris shows a code, the user types it here and clicks "Verbinden" there. */
async function pair(target: Target | null): Promise<void> {
  show('loading', paragraph('loading'));
  let flow: PairingFlow;
  try {
    flow = await PairingFlow.start();
  } catch (error) {
    showFailure(failureOf(error), target);
    return;
  }
  window.addEventListener('pagehide', () => flow.cancel(), { once: true });
  const form = element('form');
  const label = element('label', t('pairCodePrompt'));
  label.htmlFor = 'code';
  const input = element('input');
  input.id = 'code';
  input.inputMode = 'numeric';
  input.autocomplete = 'off';
  input.maxLength = 7;
  input.required = true;
  const status = element('p');
  status.setAttribute('role', 'status');
  const submit = element('button', t('pairConfirm'));
  submit.type = 'submit';
  form.append(label, input, paragraph('pairCodeHint'), status, submit);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submit.disabled = true;
    input.disabled = true;
    status.textContent = t('pairWaiting');
    flow.confirm(input.value).then(
      () => {
        show('paired', paragraph('pairDone'));
        if (target !== null) void findFor(target);
      },
      (error: unknown) => {
        const failure = failureOf(error);
        if (failure !== 'code-mismatch') {
          showFailure(failure, target);
          return;
        }
        status.textContent = t('pairCodeMismatch');
        submit.disabled = false;
        input.disabled = false;
        input.select();
      },
    );
  });
  show('pairing', form);
  input.focus();
}

function entryList(target: Target, matches: Match[]): HTMLUListElement {
  const list = element('ul');
  const buttons: HTMLButtonElement[] = [];
  for (const match of matches) {
    const item = element('li');
    const text = element('div');
    const title = element('div', match.title);
    title.className = 'title';
    const username = element('div', match.username === '' ? t('noUsername') : match.username);
    username.className = 'username';
    text.append(title, username);
    const fill = button('fill', () => {
      for (const other of buttons) other.disabled = true;
      fillEntry(target, match.entryId).then(
        () => show('filled', paragraph('filled')),
        (error: unknown) => showFailure(failureOf(error), target),
      );
    });
    fill.setAttribute('aria-label', t('fillEntry', match.title));
    buttons.push(fill);
    item.append(text, fill);
    list.append(item);
  }
  return list;
}

async function findFor(target: Target): Promise<void> {
  try {
    const matches = await findEntries(target);
    if (matches.length === 0) show('no-entries', paragraph('noEntries', target.host));
    else show('entries', entryList(target, matches));
  } catch (error) {
    showFailure(failureOf(error), target);
  }
}

async function start(): Promise<void> {
  show('loading', paragraph('loading'));
  const tab = await activeTab().catch(() => undefined);
  const host = hostOf(tab?.url);
  const hostLine = document.getElementById('host');
  if (hostLine !== null && host !== null) {
    hostLine.textContent = `${t('website')}: ${host}`;
    hostLine.hidden = false;
  }
  let target: Target;
  try {
    if (tab === undefined) throw new Error('no tab');
    target = await inspectTab(tab);
  } catch (error) {
    showFailure(failureOf(error) === 'protocol' ? 'unsupported' : failureOf(error), null);
    return;
  }
  await findFor(target);
}

document.documentElement.lang = t('htmlLang');
void start();
