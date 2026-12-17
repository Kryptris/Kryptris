import { afterEach, describe, expect, it, vi } from 'vitest';

import { installDiagnosticSink, type DiagnosticSink } from '../../src/main/diagnostics/diagnostics';
import {
  CLIPBOARD_READ_TIMEOUT_MS,
  ClipboardService,
} from '../../src/main/services/clipboard-service';

/** Electron 44+ semantics: writeText/readText are asynchronous, clear is synchronous. */
class MemoryClipboard {
  public value = '';
  public clears = 0;
  public pendingWrite: (() => void) | null = null;
  public holdWrites = false;
  public writeText(value: string): Promise<void> {
    if (!this.holdWrites) {
      this.value = value;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.pendingWrite = () => {
        this.value = value;
        resolve();
      };
    });
  }
  public readText(): Promise<string> {
    return Promise.resolve(this.value);
  }
  public clear(): void {
    this.clears += 1;
    this.value = '';
  }
}

function recordDiagnostics(): DiagnosticSink['record'] {
  const record = vi.fn<DiagnosticSink['record']>();
  installDiagnosticSink({ appRoot: process.cwd(), record, recordSync: record });
  return record;
}

afterEach(() => {
  vi.useRealTimers();
  installDiagnosticSink(null);
});

describe('ClipboardService – Lebenszyklus', () => {
  it('begrenzt die automatische Leerung auf 5 bis 120 Sekunden', async () => {
    vi.useFakeTimers();
    const clipboard = new MemoryClipboard();
    const service = new ClipboardService({ clipboard });

    await service.copySecret('kurz', 1);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(clipboard.value).toBe('kurz');
    await vi.advanceTimersByTimeAsync(1);
    expect(clipboard.value).toBe('');

    await service.copySecret('lang', 999);
    await vi.advanceTimersByTimeAsync(119_999);
    expect(clipboard.value).toBe('lang');
    await vi.advanceTimersByTimeAsync(1);
    expect(clipboard.value).toBe('');
  });

  it('ersetzt Timer atomar und leert niemals spaeter kopierte Fremdinhalte', async () => {
    vi.useFakeTimers();
    const clipboard = new MemoryClipboard();
    const service = new ClipboardService({ clipboard });

    await service.copySecret('erstes', 5);
    await vi.advanceTimersByTimeAsync(2_000);
    await service.copySecret('zweites', 5);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(clipboard.value).toBe('zweites');
    clipboard.value = 'fremd';
    await vi.advanceTimersByTimeAsync(2_000);
    expect(clipboard.value).toBe('fremd');
  });

  it('leert manuell jeden Inhalt, dispose dagegen nur den eigenen', async () => {
    const clipboard = new MemoryClipboard();
    const onCleared = vi.fn();
    const service = new ClipboardService({ clipboard, onCleared });

    clipboard.value = 'fremd';
    await expect(service.clearManually()).resolves.toBe(true);
    expect(clipboard.value).toBe('');
    expect(onCleared).toHaveBeenCalledOnce();

    await service.copySecret('vaulta', 30);
    clipboard.value = 'neuer fremder Inhalt';
    service.dispose();
    await service.settle();
    expect(clipboard.value).toBe('neuer fremder Inhalt');
  });

  it('leert beim Sperren den eigenen Wert und gibt die Zuständigkeit sofort ab', async () => {
    const clipboard = new MemoryClipboard();
    const service = new ClipboardService({ clipboard });

    await service.copySecret('geheim', 30);
    expect(service.ownsValue()).toBe(true);
    const locking = service.clearOwnedValue();
    expect(service.ownsValue()).toBe(false);
    await expect(locking).resolves.toBe(true);
    expect(clipboard.value).toBe('');
  });

  it('leert einen Wert, dessen Schreiben erst nach einer Sperre fertig wird', async () => {
    const clipboard = new MemoryClipboard();
    clipboard.holdWrites = true;
    const service = new ClipboardService({ clipboard });

    const copying = service.copySecret('geheim', 30);
    expect(service.ownsValue()).toBe(true);
    const locking = service.clearOwnedValue();
    expect(service.ownsValue()).toBe(false);
    await locking;
    clipboard.pendingWrite?.();
    await copying;
    expect(clipboard.value).toBe('');
  });

  it('wartet vor dem Beenden auf ein noch laufendes Schreiben und leert danach', async () => {
    const clipboard = new MemoryClipboard();
    clipboard.holdWrites = true;
    const service = new ClipboardService({ clipboard });

    const copying = service.copySecret('geheim', 30);
    let settled = false;
    const quitting = service.settle().then(() => {
      settled = true;
    });
    for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
    expect(settled).toBe(false);
    clipboard.pendingWrite?.();
    await quitting;
    await copying;
    expect(clipboard.value).toBe('');
    expect(service.ownsValue()).toBe(false);
  });
});

describe('ClipboardService – scheitert sicher', () => {
  it('leert beim Sperren trotzdem, wenn das Lesen scheitert, und meldet den Fehler', async () => {
    const clipboard = new MemoryClipboard();
    const service = new ClipboardService({ clipboard });
    await service.copySecret('geheim', 30);
    clipboard.readText = () => Promise.reject(new Error('busy'));

    await expect(service.clearOwnedValue()).rejects.toThrow('busy');
    expect(clipboard.value).toBe('');
    expect(service.ownsValue()).toBe(false);
  });

  it('leert beim Sperren trotzdem, wenn das Lesen keinen Text liefert', async () => {
    const clipboard = new MemoryClipboard();
    const service = new ClipboardService({ clipboard });
    await service.copySecret('geheim', 30);
    clipboard.readText = () => Promise.resolve(undefined as unknown as string);

    await expect(service.clearOwnedValue()).resolves.toBe(true);
    expect(clipboard.value).toBe('');
  });

  it('leert nach Ablauf trotzdem und meldet den Lesefehler ohne unbehandelte Ablehnung', async () => {
    vi.useFakeTimers();
    const record = recordDiagnostics();
    const clipboard = new MemoryClipboard();
    const service = new ClipboardService({ clipboard });
    await service.copySecret('geheim', 5);
    clipboard.readText = () => Promise.reject(new Error('busy'));

    await vi.advanceTimersByTimeAsync(5_000);

    expect(clipboard.value).toBe('');
    expect(record).toHaveBeenCalledWith('main.rejection', expect.any(Error), {
      reason: 'clipboard-clear',
    });
  });

  it('leert vor dem Beenden trotzdem, wenn das Lesen scheitert', async () => {
    const clipboard = new MemoryClipboard();
    const service = new ClipboardService({ clipboard });
    await service.copySecret('geheim', 30);
    clipboard.readText = () => Promise.reject(new Error('busy'));

    await expect(service.settle()).rejects.toThrow('busy');
    expect(clipboard.value).toBe('');
  });

  it('leert beim Sperren trotzdem, wenn das Lesen nie antwortet', async () => {
    vi.useFakeTimers();
    const clipboard = new MemoryClipboard();
    const service = new ClipboardService({ clipboard });
    await service.copySecret('geheim', 30);
    clipboard.readText = () => new Promise<string>(() => undefined);

    const cleared = service.clearOwnedValue();
    const outcome = expect(cleared).rejects.toMatchObject({ code: 'ETIMEDOUT' });
    await vi.advanceTimersByTimeAsync(CLIPBOARD_READ_TIMEOUT_MS);

    await outcome;
    expect(clipboard.value).toBe('');
    expect(clipboard.clears).toBe(1);
  });

  it('leert vor dem Beenden innerhalb der Frist, wenn das Lesen nie antwortet', async () => {
    vi.useFakeTimers();
    const clipboard = new MemoryClipboard();
    const service = new ClipboardService({ clipboard });
    await service.copySecret('geheim', 30);
    clipboard.readText = () => new Promise<string>(() => undefined);

    const settled = service.settle();
    const outcome = expect(settled).rejects.toMatchObject({ code: 'ETIMEDOUT' });
    await vi.advanceTimersByTimeAsync(CLIPBOARD_READ_TIMEOUT_MS);

    await outcome;
    expect(CLIPBOARD_READ_TIMEOUT_MS).toBeLessThan(1_000); // will-quit waits at most 1 s
    expect(clipboard.value).toBe('');
    expect(service.ownsValue()).toBe(false);
  });

  it('leert, wenn das Lesen sofort wirft, und lässt keine Lesefrist offen', async () => {
    vi.useFakeTimers();
    const clipboard = new MemoryClipboard();
    const service = new ClipboardService({ clipboard });
    await service.copySecret('geheim', 30);
    clipboard.readText = () => {
      throw new Error('blockiert');
    };

    await expect(service.clearOwnedValue()).rejects.toThrow('blockiert');
    expect(clipboard.value).toBe('');
    // A read timer left behind would reject unhandled 500 ms later.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leert manuell auch dann, wenn das Lesen scheitert', async () => {
    const clipboard = new MemoryClipboard();
    clipboard.value = 'geheim';
    clipboard.readText = () => Promise.reject(new Error('busy'));
    const service = new ClipboardService({ clipboard });
    await expect(service.clearManually()).rejects.toThrow('busy');
    expect(clipboard.value).toBe('');
  });
});
