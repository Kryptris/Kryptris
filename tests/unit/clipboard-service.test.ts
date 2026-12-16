import { describe, expect, it, vi } from 'vitest';

import { ClipboardService } from '../../src/main/services/clipboard-service';

/** Electron 44+ semantics: writeText/readText are asynchronous, clear is synchronous. */
class MemoryClipboard {
  public value = '';
  public writeText(value: string): Promise<void> {
    this.value = value;
    return Promise.resolve();
  }
  public readText(): Promise<string> {
    return Promise.resolve(this.value);
  }
  public clear(): void {
    this.value = '';
  }
}

describe('ClipboardService', () => {
  it('leert nur weiterhin von Vaulta gesetzte Inhalte automatisch', async () => {
    vi.useFakeTimers();
    const clipboard = new MemoryClipboard();
    const service = new ClipboardService({ clipboard });
    await service.copySecret('canary-secret', 5);
    clipboard.value = 'später kopierter Inhalt';
    await vi.advanceTimersByTimeAsync(5_000);
    expect(clipboard.value).toBe('später kopierter Inhalt');
    vi.useRealTimers();
  });

  it('leert den eigenen Inhalt nach Ablauf', async () => {
    vi.useFakeTimers();
    const clipboard = new MemoryClipboard();
    const onCleared = vi.fn();
    const service = new ClipboardService({ clipboard, onCleared });
    await service.copySecret('canary-secret', 5);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(clipboard.value).toBe('');
    expect(onCleared).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
});
