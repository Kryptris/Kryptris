// The service worker: only the keyboard shortcut (ADR 0012). With exactly one entry for the tab's
// origin it fills that entry; in every other case (none, several, not paired, locked, an error)
// it opens the popup, which shows the list or the reason.
import './zod-setup';

import { fillEntry, findEntries, inspectTab } from './actions';

type ShortcutOutcome = 'filled' | 'popup';

async function shortcut(tab: chrome.tabs.Tab | undefined): Promise<ShortcutOutcome> {
  try {
    const active = tab ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
    if (active !== undefined) {
      const target = await inspectTab(active);
      const matches = await findEntries(target);
      const only = matches.length === 1 ? matches[0] : undefined;
      if (only !== undefined) {
        await fillEntry(target, only.entryId);
        return 'filled';
      }
    }
  } catch {
    // The popup finds the reason again and shows it.
  }
  await chrome.action.openPopup().catch(() => undefined);
  return 'popup';
}

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'fill-login') void shortcut(tab);
});

if (__KRYPTRIS_EXTENSION_TEST__) {
  // Test variant only: the marker sits in the test code itself, so that a copied sw.js is refused
  // by every check of a shipped output, not only a copied manifest.
  (globalThis as { kryptrisTestBuild?: string }).kryptrisTestBuild =
    __KRYPTRIS_EXTENSION_TEST_MARKER__;
  // Playwright cannot press a browser shortcut, so the test calls this.
  (
    globalThis as { kryptrisShortcut?: (tabId: number) => Promise<ShortcutOutcome> }
  ).kryptrisShortcut = async (tabId) => shortcut(await chrome.tabs.get(tabId));
}
