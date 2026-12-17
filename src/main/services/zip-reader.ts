import { promisify } from 'node:util';
import { crc32, inflateRaw } from 'node:zlib';

import { VaultaError } from '../../shared/errors';

const inflateRawAsync = promisify(inflateRaw);

const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;
const ZIP64_END_LOCATOR_SIGNATURE = 0x07064b50;
const DATA_DESCRIPTOR_SIGNATURE = 0x08074b50;
const LOCAL_HEADER_LENGTH = 30;
const CENTRAL_HEADER_LENGTH = 46;
const END_OF_CENTRAL_DIRECTORY_LENGTH = 22;
const ZIP64_END_LOCATOR_LENGTH = 20;
const MAX_COMMENT_LENGTH = 0xffff;
const ZIP64_EXTRA_FIELD_ID = 0x0001;
const FLAG_ENCRYPTED = 0x0001;
const FLAG_DATA_DESCRIPTOR = 0x0008;
const FLAG_STRONG_ENCRYPTION = 0x0040;
const FLAG_UTF8_NAME = 0x0800;
const FLAG_ENCRYPTED_DIRECTORY = 0x2000;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;

/** Enough for an export with many attachment files; every central header is read into memory. */
export const MAX_ZIP_ENTRIES = 10_000;

export interface ZipReaderLimits {
  /** Largest uncompressed size of a single entry, checked in the header and while inflating. */
  readonly maxEntryBytes: number;
  readonly maxEntries?: number;
}

export interface ZipEntry {
  readonly name: string;
  readonly directory: boolean;
  readonly method: typeof METHOD_STORED | typeof METHOD_DEFLATE;
  readonly flags: number;
  readonly crc32: number;
  readonly compressedSize: number;
  readonly uncompressedSize: number;
  readonly localHeaderOffset: number;
  readonly nameBytes: Buffer;
}

/**
 * A small, defensive reader for ZIP archives that are already in memory. It only reads entries,
 * never writes a file, and supports stored and deflated entries of a single-disk archive without
 * ZIP64 or encryption. Every entry is checked against the central directory: name, sizes and
 * CRC-32, and its inflated output is bounded by the declared size, which itself is bounded by
 * `maxEntryBytes`.
 */
export class ZipArchive {
  private constructor(
    private readonly buffer: Buffer,
    public readonly entries: readonly ZipEntry[],
    private readonly centralDirectoryOffset: number,
  ) {}

  public static open(buffer: Buffer, limits: ZipReaderLimits): ZipArchive {
    const maxEntries = limits.maxEntries ?? MAX_ZIP_ENTRIES;
    const end = findEndOfCentralDirectory(buffer);
    if (
      end >= ZIP64_END_LOCATOR_LENGTH &&
      buffer.readUInt32LE(end - ZIP64_END_LOCATOR_LENGTH) === ZIP64_END_LOCATOR_SIGNATURE
    ) {
      throw unsupported('ZIP64-Archive werden nicht unterstützt.');
    }
    const disk = buffer.readUInt16LE(end + 4);
    const directoryDisk = buffer.readUInt16LE(end + 6);
    const entriesOnDisk = buffer.readUInt16LE(end + 8);
    const entryCount = buffer.readUInt16LE(end + 10);
    const directorySize = buffer.readUInt32LE(end + 12);
    const directoryOffset = buffer.readUInt32LE(end + 16);
    if (entryCount === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) {
      throw unsupported('ZIP64-Archive werden nicht unterstützt.');
    }
    if (disk !== 0 || directoryDisk !== 0 || entriesOnDisk !== entryCount) {
      throw unsupported('Mehrteilige ZIP-Archive werden nicht unterstützt.');
    }
    if (entryCount > maxEntries) {
      throw new VaultaError('FILE_TOO_LARGE', 'Die ZIP-Datei enthält zu viele Dateien.');
    }
    if (directoryOffset + directorySize !== end) throw corrupt();

    const entries: ZipEntry[] = [];
    let offset = directoryOffset;
    for (let index = 0; index < entryCount; index += 1) {
      const entry = readCentralHeader(buffer, offset, end, limits.maxEntryBytes, directoryOffset);
      entries.push(entry.entry);
      offset = entry.next;
    }
    if (offset !== end) throw corrupt();
    return new ZipArchive(buffer, entries, directoryOffset);
  }

  /**
   * Returns the uncompressed content of an entry of this archive. The caller owns the buffer and
   * overwrites it once it is no longer needed.
   */
  public async read(entry: ZipEntry): Promise<Buffer> {
    if (!this.entries.includes(entry))
      throw new Error('Der Eintrag gehört nicht zu diesem Archiv.');
    const data = this.entryData(entry);
    let content: Buffer;
    if (entry.method === METHOD_STORED) {
      content = Buffer.from(data);
    } else {
      try {
        content = await inflateRawAsync(data, {
          maxOutputLength: Math.max(1, entry.uncompressedSize),
        });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') {
          throw corrupt('Eine Datei in der ZIP-Datei ist größer als angegeben.');
        }
        throw corrupt();
      }
    }
    if (content.length !== entry.uncompressedSize || crc32(content) !== entry.crc32) {
      content.fill(0);
      throw corrupt(
        'Eine Datei in der ZIP-Datei ist beschädigt (Prüfsumme oder Größe stimmt nicht).',
      );
    }
    return content;
  }

  /** Checks the local header and an optional data descriptor against the central directory. */
  private entryData(entry: ZipEntry): Buffer {
    const { buffer } = this;
    const offset = entry.localHeaderOffset;
    if (
      offset + LOCAL_HEADER_LENGTH > this.centralDirectoryOffset ||
      buffer.readUInt32LE(offset) !== LOCAL_HEADER_SIGNATURE
    ) {
      throw corrupt();
    }
    const flags = buffer.readUInt16LE(offset + 6);
    const method = buffer.readUInt16LE(offset + 8);
    const localCrc = buffer.readUInt32LE(offset + 14);
    const localCompressedSize = buffer.readUInt32LE(offset + 18);
    const localUncompressedSize = buffer.readUInt32LE(offset + 22);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    if ((flags & (FLAG_ENCRYPTED | FLAG_STRONG_ENCRYPTION)) !== 0) {
      throw unsupported('Verschlüsselte ZIP-Dateien werden nicht unterstützt.');
    }
    if (
      method !== entry.method ||
      (flags & FLAG_DATA_DESCRIPTOR) !== (entry.flags & FLAG_DATA_DESCRIPTOR)
    ) {
      throw corrupt();
    }
    const nameStart = offset + LOCAL_HEADER_LENGTH;
    const dataStart = nameStart + nameLength + extraLength;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataEnd > this.centralDirectoryOffset) throw corrupt();
    if (!buffer.subarray(nameStart, nameStart + nameLength).equals(entry.nameBytes)) {
      throw corrupt();
    }

    const expected = [entry.crc32, entry.compressedSize, entry.uncompressedSize];
    const local = [localCrc, localCompressedSize, localUncompressedSize];
    if ((flags & FLAG_DATA_DESCRIPTOR) === 0) {
      if (local.some((value, index) => value !== expected[index])) throw inconsistent();
    } else {
      // Streaming writers leave the local values at zero and write them after the data.
      if (local.some((value, index) => value !== 0 && value !== expected[index])) {
        throw inconsistent();
      }
      let descriptor = dataEnd;
      if (
        descriptor + 4 <= this.centralDirectoryOffset &&
        buffer.readUInt32LE(descriptor) === DATA_DESCRIPTOR_SIGNATURE
      ) {
        descriptor += 4;
      }
      if (descriptor + 12 > this.centralDirectoryOffset) throw corrupt();
      const described = [
        buffer.readUInt32LE(descriptor),
        buffer.readUInt32LE(descriptor + 4),
        buffer.readUInt32LE(descriptor + 8),
      ];
      if (described.some((value, index) => value !== expected[index])) throw inconsistent();
    }
    return buffer.subarray(dataStart, dataEnd);
  }
}

/** True for content that starts like a ZIP archive (a file entry or an empty archive). */
export function looksLikeZipArchive(content: Buffer): boolean {
  if (content.length < 4) return false;
  const signature = content.readUInt32LE(0);
  return signature === LOCAL_HEADER_SIGNATURE || signature === END_OF_CENTRAL_DIRECTORY_SIGNATURE;
}

/** The last path segment of an entry name, which uses '/' as its only separator. */
export function zipEntryBaseName(entry: ZipEntry): string {
  return entry.name.split('/').pop() ?? '';
}

function findEndOfCentralDirectory(buffer: Buffer): number {
  if (buffer.length < END_OF_CENTRAL_DIRECTORY_LENGTH) throw corrupt();
  const lowest = Math.max(0, buffer.length - END_OF_CENTRAL_DIRECTORY_LENGTH - MAX_COMMENT_LENGTH);
  for (
    let offset = buffer.length - END_OF_CENTRAL_DIRECTORY_LENGTH;
    offset >= lowest;
    offset -= 1
  ) {
    if (
      buffer.readUInt32LE(offset) === END_OF_CENTRAL_DIRECTORY_SIGNATURE &&
      offset + END_OF_CENTRAL_DIRECTORY_LENGTH + buffer.readUInt16LE(offset + 20) === buffer.length
    ) {
      return offset;
    }
  }
  throw corrupt();
}

function readCentralHeader(
  buffer: Buffer,
  offset: number,
  directoryEnd: number,
  maxEntryBytes: number,
  directoryOffset: number,
): { entry: ZipEntry; next: number } {
  if (
    offset + CENTRAL_HEADER_LENGTH > directoryEnd ||
    buffer.readUInt32LE(offset) !== CENTRAL_HEADER_SIGNATURE
  ) {
    throw corrupt();
  }
  const flags = buffer.readUInt16LE(offset + 8);
  const method = buffer.readUInt16LE(offset + 10);
  const crc = buffer.readUInt32LE(offset + 16);
  const compressedSize = buffer.readUInt32LE(offset + 20);
  const uncompressedSize = buffer.readUInt32LE(offset + 24);
  const nameLength = buffer.readUInt16LE(offset + 28);
  const extraLength = buffer.readUInt16LE(offset + 30);
  const commentLength = buffer.readUInt16LE(offset + 32);
  const startDisk = buffer.readUInt16LE(offset + 34);
  const localHeaderOffset = buffer.readUInt32LE(offset + 42);
  const nameStart = offset + CENTRAL_HEADER_LENGTH;
  const extraStart = nameStart + nameLength;
  const next = extraStart + extraLength + commentLength;
  if (next > directoryEnd) throw corrupt();

  if ((flags & (FLAG_ENCRYPTED | FLAG_STRONG_ENCRYPTION | FLAG_ENCRYPTED_DIRECTORY)) !== 0) {
    throw unsupported('Verschlüsselte ZIP-Dateien werden nicht unterstützt.');
  }
  if (
    compressedSize === 0xffffffff ||
    uncompressedSize === 0xffffffff ||
    localHeaderOffset === 0xffffffff ||
    hasExtraField(buffer.subarray(extraStart, extraStart + extraLength), ZIP64_EXTRA_FIELD_ID)
  ) {
    throw unsupported('ZIP64-Archive werden nicht unterstützt.');
  }
  if (startDisk !== 0) throw unsupported('Mehrteilige ZIP-Archive werden nicht unterstützt.');
  if (method !== METHOD_STORED && method !== METHOD_DEFLATE) {
    throw unsupported('Die ZIP-Datei verwendet ein nicht unterstütztes Komprimierungsverfahren.');
  }
  if (uncompressedSize > maxEntryBytes) {
    throw new VaultaError('FILE_TOO_LARGE', 'Eine Datei in der ZIP-Datei ist zu groß.');
  }
  if (
    (method === METHOD_STORED && compressedSize !== uncompressedSize) ||
    localHeaderOffset + LOCAL_HEADER_LENGTH + compressedSize > directoryOffset
  ) {
    throw corrupt();
  }

  const nameBytes = Buffer.from(buffer.subarray(nameStart, extraStart));
  const name = nameBytes.toString((flags & FLAG_UTF8_NAME) !== 0 ? 'utf8' : 'latin1');
  assertSafeEntryName(name);
  return {
    entry: {
      name,
      directory: name.endsWith('/'),
      method: method === METHOD_STORED ? METHOD_STORED : METHOD_DEFLATE,
      flags,
      crc32: crc,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      nameBytes,
    },
    next,
  };
}

function hasExtraField(extra: Buffer, id: number): boolean {
  let offset = 0;
  while (offset < extra.length) {
    if (offset + 4 > extra.length) throw corrupt();
    const fieldId = extra.readUInt16LE(offset);
    const size = extra.readUInt16LE(offset + 2);
    if (fieldId === id) return true;
    offset += 4 + size;
  }
  if (offset !== extra.length) throw corrupt();
  return false;
}

/**
 * The reader never writes an entry to disk, but a name that could climb out of a folder or name
 * another drive marks an archive that was not written by an export and is refused as a whole.
 */
function assertSafeEntryName(name: string): void {
  const segments = name.split('/');
  if (
    name.length === 0 ||
    name.includes('\0') ||
    name.includes('\\') ||
    name.startsWith('/') ||
    /^[a-z]:/iu.test(name) ||
    segments.some((segment) => segment === '..')
  ) {
    throw new VaultaError('UNSAFE_PATH', 'Die ZIP-Datei enthält einen unzulässigen Dateinamen.');
  }
}

function corrupt(message = 'Die ZIP-Datei ist beschädigt oder unvollständig.'): VaultaError {
  return new VaultaError('CORRUPT_DATA', message);
}

function inconsistent(): VaultaError {
  return corrupt('Die Größenangaben in der ZIP-Datei widersprechen sich.');
}

function unsupported(message: string): VaultaError {
  return new VaultaError('UNSUPPORTED_FORMAT', message);
}
