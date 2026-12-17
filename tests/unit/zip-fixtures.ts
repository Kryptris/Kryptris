import { PassThrough } from 'node:stream';
import { crc32, deflateRawSync } from 'node:zlib';

import { ZipFile } from 'yazl';

/** One entry of a hand-written archive; every header value can be set to a wrong one. */
export interface RawZipEntry {
  name: string;
  content: Buffer;
  method?: number;
  flags?: number;
  /** Compressed bytes as written; derived from `content` and `method` when omitted. */
  payload?: Buffer;
  crc?: number;
  compressedSize?: number;
  uncompressedSize?: number;
  /** Local header values; the central ones when omitted (zero with a data descriptor). */
  local?: { crc?: number; compressedSize?: number; uncompressedSize?: number; method?: number };
  /** Values of the data descriptor written after the data (bit 3 is set when present). */
  descriptor?: { crc?: number; compressedSize?: number; uncompressedSize?: number };
  centralExtra?: Buffer;
  startDisk?: number;
}

export interface RawZipOptions {
  disk?: number;
  zip64Locator?: boolean;
  comment?: Buffer;
}

/** Writes a ZIP archive byte by byte, so a test controls each field a reader checks. */
export function buildRawZip(entries: readonly RawZipEntry[], options: RawZipOptions = {}): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const method = entry.method ?? 0;
    const payload = entry.payload ?? (method === 8 ? deflateRawSync(entry.content) : entry.content);
    const crc = entry.crc ?? crc32(entry.content);
    const compressedSize = entry.compressedSize ?? payload.length;
    const uncompressedSize = entry.uncompressedSize ?? entry.content.length;
    const flags = (entry.flags ?? 0x0800) | (entry.descriptor === undefined ? 0 : 0x0008);
    const name = Buffer.from(entry.name, 'utf8');
    const withDescriptor = entry.descriptor !== undefined;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(entry.local?.method ?? method, 8);
    local.writeUInt32LE(entry.local?.crc ?? (withDescriptor ? 0 : crc), 14);
    local.writeUInt32LE(entry.local?.compressedSize ?? (withDescriptor ? 0 : compressedSize), 18);
    local.writeUInt32LE(
      entry.local?.uncompressedSize ?? (withDescriptor ? 0 : uncompressedSize),
      22,
    );
    local.writeUInt16LE(name.length, 26);
    const parts = [local, name, payload];
    if (entry.descriptor !== undefined) {
      const descriptor = Buffer.alloc(16);
      descriptor.writeUInt32LE(0x08074b50, 0);
      descriptor.writeUInt32LE(entry.descriptor.crc ?? crc, 4);
      descriptor.writeUInt32LE(entry.descriptor.compressedSize ?? compressedSize, 8);
      descriptor.writeUInt32LE(entry.descriptor.uncompressedSize ?? uncompressedSize, 12);
      parts.push(descriptor);
    }
    const localRecord = Buffer.concat(parts);

    const extra = entry.centralExtra ?? Buffer.alloc(0);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressedSize, 20);
    central.writeUInt32LE(uncompressedSize, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(extra.length, 30);
    central.writeUInt16LE(entry.startDisk ?? 0, 34);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, name, extra]));
    locals.push(localRecord);
    offset += localRecord.length;
  }
  const directory = Buffer.concat(centrals);
  const comment = options.comment ?? Buffer.alloc(0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(options.disk ?? 0, 4);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(comment.length, 20);
  const locator = Buffer.alloc(options.zip64Locator === true ? 20 : 0);
  if (options.zip64Locator === true) locator.writeUInt32LE(0x07064b50, 0);
  return Buffer.concat([...locals, directory, locator, end, comment]);
}

export interface YazlEntry {
  name: string;
  content: Buffer;
  compress?: boolean;
  /** Written as a stream, so the entry gets a data descriptor like a browser export. */
  stream?: boolean;
}

/** Builds an archive with yazl, the ZIP writer of the development dependencies. */
export async function buildYazlZip(
  entries: readonly YazlEntry[],
  options: { forceZip64Format?: boolean } = {},
): Promise<Buffer> {
  const archive = new ZipFile();
  const mtime = new Date('2026-01-01T00:00:00Z');
  for (const entry of entries) {
    const fileOptions = {
      mtime,
      compress: entry.compress ?? true,
      forceZip64Format: options.forceZip64Format ?? false,
    };
    if (entry.stream === true) {
      const stream = new PassThrough();
      stream.end(entry.content);
      archive.addReadStream(stream, entry.name, fileOptions);
    } else {
      archive.addBuffer(entry.content, entry.name, fileOptions);
    }
  }
  const chunks: Buffer[] = [];
  const done = new Promise<void>((resolve, reject) => {
    archive.outputStream.on('data', (chunk: Buffer) => chunks.push(chunk));
    archive.outputStream.on('end', () => resolve());
    archive.outputStream.on('error', reject);
  });
  archive.end({ forceZip64Format: options.forceZip64Format ?? false, comment: '' });
  await done;
  return Buffer.concat(chunks);
}
