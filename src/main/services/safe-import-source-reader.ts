import { constants, type Stats } from 'node:fs';
import { lstat, open, type FileHandle } from 'node:fs/promises';
import path from 'node:path';

import { type ErrorText, VaultaError } from '../../shared/errors';
import { messages } from '../../shared/i18n';

/** Matches the import parser limit while keeping the descriptor read bounded. */
export const MAX_IMPORT_SOURCE_BYTES = 50 * 1024 * 1024;

/** C0 controls other than tab, line breaks, form feed and escape do not occur in text exports. */
// eslint-disable-next-line no-control-regex -- the pattern is meant to find control characters
const BINARY_CONTROL_CHARACTER = /[\u0000-\u0008\u000E-\u001A\u001C-\u001F]/u;

export interface SafeImportSourceReaderOptions {
  readonly maxBytes?: number;
  /**
   * Test-only seam for deterministically exercising the lstat/open race. It is
   * not exposed through IPC and production callers never provide it.
   */
  readonly onInitialPathValidated?: (sourcePath: string) => Promise<void> | void;
  /** Test-only seam for deterministically exercising a swap after open. */
  readonly onHandleOpened?: (sourcePath: string) => Promise<void> | void;
}

/**
 * Reads a user-selected import source only through a descriptor bound to the
 * checked regular file. The renderer never receives, supplies, or observes
 * this primitive; native dialog and preload-owned drag-and-drop paths meet
 * here in the Main process.
 */
export class SafeImportSourceReader {
  private readonly maxBytes: number;
  private readonly onInitialPathValidated: ((sourcePath: string) => Promise<void> | void) | null;
  private readonly onHandleOpened: ((sourcePath: string) => Promise<void> | void) | null;

  public constructor(options: SafeImportSourceReaderOptions = {}) {
    this.maxBytes = options.maxBytes ?? MAX_IMPORT_SOURCE_BYTES;
    if (!Number.isSafeInteger(this.maxBytes) || this.maxBytes < 1) {
      throw new Error('maxBytes muss eine positive, sichere Ganzzahl sein.');
    }
    this.onInitialPathValidated = options.onInitialPathValidated ?? null;
    this.onHandleOpened = options.onHandleOpened ?? null;
  }

  public async readUtf8(
    sourcePath: string,
    assertAuthorized?: () => Promise<void> | void,
  ): Promise<string> {
    const content = await this.readBytes(sourcePath, assertAuthorized);
    try {
      return decodeImportText(content);
    } finally {
      content.fill(0);
    }
  }

  /**
   * Reads the exact bytes of the checked file, at most `maxBytes`, for an archive that is not
   * text. The caller owns the returned buffer and overwrites it once it is no longer needed.
   */
  public async readBytes(
    sourcePath: string,
    assertAuthorized?: () => Promise<void> | void,
  ): Promise<Buffer> {
    if (
      typeof sourcePath !== 'string' ||
      !path.isAbsolute(sourcePath) ||
      sourcePath.includes('\0')
    ) {
      throw VaultaError.from('INVALID_INPUT', messages().errors.importSource.invalid);
    }

    const initialPathState = await this.readPathState(sourcePath, 'NOT_FOUND');
    this.assertRegularFile(initialPathState);
    this.assertSize(initialPathState);
    await assertAuthorized?.();
    await this.onInitialPathValidated?.(sourcePath);
    await assertAuthorized?.();

    let handle: FileHandle | null = null;
    let content: Buffer | null = null;
    try {
      handle = await this.openReadOnly(sourcePath);
      const initialHandleState = await handle.stat();
      this.assertRegularFile(initialHandleState);
      this.assertSize(initialHandleState);
      if (!sameFileIdentity(initialPathState, initialHandleState)) {
        throw this.sourceChanged(messages().errors.importSource.swapped);
      }

      const openedPathState = await this.readPathState(sourcePath, 'CONFLICT');
      if (
        openedPathState.isSymbolicLink() ||
        !openedPathState.isFile() ||
        !sameFileIdentity(initialPathState, openedPathState)
      ) {
        throw this.sourceChanged(messages().errors.importSource.swapped);
      }

      await assertAuthorized?.();
      await this.onHandleOpened?.(sourcePath);
      await assertAuthorized?.();
      content = await this.readExactlyBounded(handle, initialHandleState.size, assertAuthorized);

      const finalHandleState = await handle.stat();
      const finalPathState = await this.readPathState(sourcePath, 'CONFLICT');
      if (
        !finalHandleState.isFile() ||
        finalPathState.isSymbolicLink() ||
        !finalPathState.isFile() ||
        !sameFileIdentity(initialPathState, finalHandleState) ||
        !sameFileIdentity(initialHandleState, finalHandleState) ||
        !sameFileIdentity(initialPathState, finalPathState) ||
        !sameFileIdentity(finalHandleState, finalPathState)
      ) {
        throw this.sourceChanged(messages().errors.importSource.changed);
      }
      await assertAuthorized?.();
      return content;
    } catch (error) {
      content?.fill(0);
      throw error;
    } finally {
      await handle?.close().catch(() => undefined);
    }
  }

  private async openReadOnly(sourcePath: string): Promise<FileHandle> {
    const noFollow = typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0;
    try {
      return await open(sourcePath, constants.O_RDONLY | noFollow);
    } catch (error) {
      throw this.sourceChanged(messages().errors.importSource.openFailed, error);
    }
  }

  private async readExactlyBounded(
    handle: FileHandle,
    expectedSize: number,
    assertAuthorized: (() => Promise<void> | void) | undefined,
  ): Promise<Buffer> {
    const content = Buffer.allocUnsafe(expectedSize);
    const probe = Buffer.allocUnsafe(1);
    try {
      let offset = 0;
      while (offset < content.length) {
        await assertAuthorized?.();
        const { bytesRead } = await handle.read(content, offset, content.length - offset, offset);
        if (bytesRead === 0) {
          throw this.sourceChanged(messages().errors.importSource.changed);
        }
        offset += bytesRead;
      }
      await assertAuthorized?.();
      const { bytesRead } = await handle.read(probe, 0, probe.length, expectedSize);
      if (bytesRead !== 0) {
        throw this.sourceChanged(messages().errors.importSource.changed);
      }
      return content;
    } catch (error) {
      content.fill(0);
      throw error;
    } finally {
      probe.fill(0);
    }
  }

  private async readPathState(
    sourcePath: string,
    missingCode: 'NOT_FOUND' | 'CONFLICT',
  ): Promise<Stats> {
    try {
      return await lstat(sourcePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        if (missingCode === 'NOT_FOUND') {
          throw VaultaError.from('NOT_FOUND', messages().errors.importSource.notFound);
        }
        throw this.sourceChanged(messages().errors.importSource.changed);
      }
      throw this.sourceChanged(messages().errors.importSource.statusUnreadable, error);
    }
  }

  private assertRegularFile(info: Stats): void {
    if (info.isSymbolicLink() || !info.isFile()) {
      throw VaultaError.from('INVALID_INPUT', messages().errors.importSource.notRegularFile);
    }
  }

  private assertSize(info: Stats): void {
    if (!Number.isSafeInteger(info.size) || info.size < 0) {
      throw this.sourceChanged(messages().errors.importSource.sizeInvalid);
    }
    if (info.size > this.maxBytes) {
      throw VaultaError.from('FILE_TOO_LARGE', messages().errors.importSource.tooLarge);
    }
  }

  private sourceChanged(text: ErrorText, cause?: unknown): VaultaError {
    return VaultaError.from('CONFLICT', text, cause === undefined ? undefined : { cause });
  }
}

/**
 * Decodes UTF-8, or UTF-16 with a byte order mark (Excel saves "Unicode-Text" that way). A file
 * with NUL or other binary control characters is no export and is refused instead of being
 * previewed as rows of garbage.
 */
export function decodeImportText(content: Buffer): string {
  let text: string;
  if (content.length >= 2 && content[0] === 0xff && content[1] === 0xfe) {
    text = content.toString('utf16le', 2);
  } else if (content.length >= 2 && content[0] === 0xfe && content[1] === 0xff) {
    const swapped = Buffer.from(content.subarray(2, content.length - (content.length % 2)));
    try {
      text = swapped.swap16().toString('utf16le');
    } finally {
      swapped.fill(0);
    }
  } else {
    text = content.toString('utf8');
  }
  if (BINARY_CONTROL_CHARACTER.test(text)) {
    throw VaultaError.from('UNSUPPORTED_FORMAT', messages().errors.importSource.notText);
  }
  return text;
}

function sameFileIdentity(left: Stats, right: Stats): boolean {
  return (
    left.dev === right.dev &&
    left.ino === right.ino &&
    left.size === right.size &&
    left.mtimeMs === right.mtimeMs &&
    left.ctimeMs === right.ctimeMs
  );
}
