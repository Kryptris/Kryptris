// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/unbound-method -- vi.mocked(api.group.method) reads mocks, not methods. */
/**
 * RS-7: a long note costs tens of milliseconds to parse. The detail panel parses it again only
 * when the note changes, not on every render of the workspace (opening the editor, for one).
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type * as ReactMarkdownModule from 'react-markdown';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../src/renderer/App';
import { createApi, entryDetail, unlockedState } from './helpers/api';

const markdown = vi.hoisted(() => ({ renders: 0 }));

vi.mock('react-markdown', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactMarkdownModule>();
  const Original = actual.default;
  return {
    ...actual,
    default: (props: Parameters<typeof Original>[0]) => {
      markdown.renders += 1;
      return Original(props);
    },
  };
});

beforeEach(() => {
  vi.stubGlobal('crypto', { randomUUID: () => 'generated-id' });
  markdown.renders = 0;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Detailansicht: Notiz', () => {
  it('liest eine unveränderte Notiz beim Öffnen des Editors nicht neu ein', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.entries.getDetail).mockResolvedValue({
      ...entryDetail,
      note: '**Wiederherstellung** über das Büro.',
    });
    window.vaulta = api;
    render(<App />);
    const panel = await screen.findByLabelText('Details für GitHub');
    expect(await within(panel).findByText('Wiederherstellung')).toBeInTheDocument();
    const before = markdown.renders;

    fireEvent.click(screen.getAllByRole('button', { name: 'Neuer Eintrag' })[0]!);
    await screen.findByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    fireEvent.change(screen.getByLabelText('Titel'), { target: { value: 'Entwurf' } });

    expect(within(panel).getByText('Wiederherstellung')).toBeInTheDocument();
    expect(markdown.renders).toBe(before);
  });
});
