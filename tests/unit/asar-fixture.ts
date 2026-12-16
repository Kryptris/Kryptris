import { writeFile } from 'node:fs/promises';

interface AsarNode {
  files: Record<string, AsarNode | { size: number; offset: string }>;
}

/** Writes an asar archive: size pickle, header pickle (JSON string), then the file contents. */
export async function writeAsar(file: string, contents: Record<string, string>): Promise<void> {
  const root: AsarNode = { files: {} };
  const data: Buffer[] = [];
  let offset = 0;
  for (const [entry, text] of Object.entries(contents)) {
    const parts = entry.split('/');
    let node = root;
    for (const part of parts.slice(0, -1)) {
      node = (node.files[part] ??= { files: {} }) as AsarNode;
    }
    const buffer = Buffer.from(text);
    node.files[parts.at(-1)!] = { size: buffer.length, offset: String(offset) };
    data.push(buffer);
    offset += buffer.length;
  }
  const json = Buffer.from(JSON.stringify(root));
  const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4);
  json.copy(padded);
  const headerPickle = Buffer.alloc(8 + padded.length);
  headerPickle.writeUInt32LE(4 + padded.length, 0);
  headerPickle.writeUInt32LE(json.length, 4);
  padded.copy(headerPickle, 8);
  const sizePickle = Buffer.alloc(8);
  sizePickle.writeUInt32LE(4, 0);
  sizePickle.writeUInt32LE(headerPickle.length, 4);
  await writeFile(file, Buffer.concat([sizePickle, headerPickle, ...data]));
}
