import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  randomUUID,
  type KeyObject,
} from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

import {
  AppPairing,
  BrowserProtocolError,
  ExtensionPairing,
  FrameDecoder,
  MAX_FRAME_BYTES,
  acceptAppSession,
  decodeBase64Url,
  encodeBase64Url,
  encodeFrame,
  importPairingSecret,
  normalizeEntryOrigin,
  normalizeRequestOrigin,
  originsMatch,
  pairShownMessage,
  parseAppMessage,
  parseExtensionMessage,
  sessionNonce,
  startExtensionSession,
  type AppConfirmMessage,
  type ExtensionSession,
  type AppSession,
  type HelloMessage,
  type HelloOkMessage,
  type PairAppMessage,
  type PairCommitMessage,
  type PairConfirmMessage,
  type PairRevealMessage,
  type SealedEnvelope,
} from '../../src/shared/browser-protocol';

// A second, independent implementation of ADR 0012 with node:crypto only. The shared module uses
// WebCrypto; agreeing with this one byte for byte pins the documented values.
const b64u = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64url');
const unb64u = (text: string): Buffer => Buffer.from(text, 'base64url');
const sha256 = (...parts: Uint8Array[]): Buffer => {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part);
  return hash.digest();
};
const label = (text: string): Buffer => Buffer.from(text, 'utf8');

function nodeKeyPair(): { privateKey: KeyObject; publicRaw: Buffer } {
  const { privateKey, publicKey } = generateKeyPairSync('x25519');
  const jwk = publicKey.export({ format: 'jwk' });
  return { privateKey, publicRaw: unb64u(jwk.x ?? '') };
}

function nodeX25519(privateKey: KeyObject, peerRaw: Buffer): Buffer {
  const publicKey = createPublicKey({
    key: { kty: 'OKP', crv: 'X25519', x: b64u(peerRaw) },
    format: 'jwk',
  });
  return diffieHellman({ privateKey, publicKey });
}

function nodeHkdf(secret: Uint8Array, salt: Buffer, info: string, length: number): Buffer {
  return Buffer.from(hkdfSync('sha256', secret, salt, label(info), length));
}

function nodeCode(extPub: Buffer, appPub: Buffer, nE: Buffer, nA: Buffer): string {
  const digest = sha256(label('kryptris-pair-v1'), extPub, appPub, nE, nA);
  return (digest.readBigUInt64BE(0) % 1_000_000n).toString().padStart(6, '0');
}

interface NodePairingValues {
  h: Buffer;
  pairingId: Buffer;
  appPub: Buffer;
  nA: Buffer;
  extPub: Buffer;
  nE: Buffer;
}

function nodeConfirmations(secret: Buffer, values: NodePairingValues) {
  const kPair = nodeHkdf(
    secret,
    Buffer.concat([values.nE, values.nA]),
    'kryptris-browser/1 pair',
    32,
  );
  const transcript = Buffer.concat([
    label('kryptris-browser/1 transcript'),
    values.h,
    values.pairingId,
    values.appPub,
    values.nA,
    values.extPub,
    values.nE,
  ]);
  const mac = (name: string) =>
    createHmac('sha256', kPair)
      .update(Buffer.concat([label(name), transcript]))
      .digest();
  return { ext: mac('ext-confirm'), app: mac('app-confirm') };
}

/** The extension role with node:crypto. */
class NodeExtension {
  private readonly keys = nodeKeyPair();
  private readonly nE = randomBytes(32);
  private readonly h = sha256(this.keys.publicRaw, this.nE);
  private values: NodePairingValues | null = null;
  public secret: Buffer | null = null;
  public code = '';
  public pairingId = '';

  public commit(): PairCommitMessage {
    return { v: 1, t: 'pair-commit', h: b64u(this.h) };
  }

  public reveal(message: PairAppMessage): PairRevealMessage {
    const appPub = unb64u(message.appPub);
    const nA = unb64u(message.nA);
    this.values = {
      h: this.h,
      pairingId: unb64u(message.pairingId),
      appPub,
      nA,
      extPub: this.keys.publicRaw,
      nE: this.nE,
    };
    this.secret = nodeX25519(this.keys.privateKey, appPub);
    this.code = nodeCode(this.keys.publicRaw, appPub, this.nE, nA);
    this.pairingId = message.pairingId;
    return { v: 1, t: 'pair-reveal', extPub: b64u(this.keys.publicRaw), nE: b64u(this.nE) };
  }

  public confirm(): PairConfirmMessage {
    return { v: 1, t: 'pair-confirm', mac: b64u(this.confirmations().ext) };
  }

  public verify(message: AppConfirmMessage): boolean {
    return unb64u(message.mac).equals(this.confirmations().app);
  }

  private confirmations() {
    if (this.secret === null || this.values === null) throw new Error('not revealed');
    return nodeConfirmations(this.secret, this.values);
  }
}

/** The Kryptris role with node:crypto. */
class NodeApp {
  private readonly keys = nodeKeyPair();
  private readonly nA = randomBytes(32);
  public readonly pairingId = randomBytes(16);
  private values: NodePairingValues | null = null;
  public secret: Buffer | null = null;
  public code = '';

  public constructor(private readonly commit: PairCommitMessage) {}

  public app(): PairAppMessage {
    return {
      v: 1,
      t: 'pair-app',
      pairingId: b64u(this.pairingId),
      appPub: b64u(this.keys.publicRaw),
      nA: b64u(this.nA),
    };
  }

  public reveal(message: PairRevealMessage): string {
    const extPub = unb64u(message.extPub);
    const nE = unb64u(message.nE);
    const h = unb64u(this.commit.h);
    if (!sha256(extPub, nE).equals(h)) throw new Error('commitment');
    this.values = {
      h,
      pairingId: this.pairingId,
      appPub: this.keys.publicRaw,
      nA: this.nA,
      extPub,
      nE,
    };
    this.secret = nodeX25519(this.keys.privateKey, extPub);
    this.code = nodeCode(extPub, this.keys.publicRaw, nE, this.nA);
    return this.code;
  }

  public verify(message: PairConfirmMessage): boolean {
    return unb64u(message.mac).equals(this.confirmations().ext);
  }

  public complete(): AppConfirmMessage {
    return { v: 1, t: 'app-confirm', mac: b64u(this.confirmations().app) };
  }

  private confirmations() {
    if (this.secret === null || this.values === null) throw new Error('not revealed');
    return nodeConfirmations(this.secret, this.values);
  }
}

/** One direction of a session with node:crypto. */
class NodeSession {
  private sendCounter = 0;
  private receiveCounter = 0;

  public constructor(
    private readonly pairingId: Buffer,
    private readonly sendKey: Buffer,
    private readonly receiveKey: Buffer,
    private readonly sendDirection: number,
    private readonly receiveDirection: number,
  ) {}

  public static derive(secret: Uint8Array, nE: Buffer, nA: Buffer) {
    const okm = nodeHkdf(secret, Buffer.concat([nE, nA]), 'kryptris-browser/1 session', 64);
    return { extToApp: okm.subarray(0, 32), appToExt: okm.subarray(32, 64) };
  }

  public seal(t: string, body: unknown): SealedEnvelope {
    const n = this.sendCounter++;
    const cipher = createCipheriv('aes-256-gcm', this.sendKey, nodeNonce(this.sendDirection, n));
    cipher.setAAD(Buffer.concat([this.pairingId, label(t)]));
    const ct = Buffer.concat([
      cipher.update(JSON.stringify(body), 'utf8'),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
    return { v: 1, t: t as SealedEnvelope['t'], n, ct: b64u(ct) };
  }

  public open(message: SealedEnvelope): unknown {
    if (message.n !== this.receiveCounter) throw new Error('counter');
    this.receiveCounter += 1;
    const data = unb64u(message.ct);
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.receiveKey,
      nodeNonce(this.receiveDirection, message.n),
    );
    decipher.setAAD(Buffer.concat([this.pairingId, label(message.t)]));
    decipher.setAuthTag(data.subarray(data.length - 16));
    const plain = Buffer.concat([
      decipher.update(data.subarray(0, data.length - 16)),
      decipher.final(),
    ]);
    return JSON.parse(plain.toString('utf8')) as unknown;
  }
}

/** The documented layout, written independently: direction, three zero bytes, counter BE. */
function nodeNonce(direction: number, counter: number): Buffer {
  const nonce = Buffer.alloc(12);
  nonce[0] = direction;
  nonce.writeBigUInt64BE(BigInt(counter), 4);
  return nonce;
}

async function expectFailure(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({ name: 'BrowserProtocolError', code });
}

function expectThrows(action: () => unknown, code: string): void {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(BrowserProtocolError);
    expect((error as BrowserProtocolError).code).toBe(code);
    return;
  }
  throw new Error(`expected ${code}`);
}

/** A complete pairing of the shared implementation with itself. */
async function pairShared() {
  const extension = await ExtensionPairing.start();
  const app = await AppPairing.start(
    parseExtensionMessage(extension.commitMessage()) as PairCommitMessage,
  );
  const reveal = await extension.receiveApp(parseAppMessage(app.appMessage()) as PairAppMessage);
  const code = await app.receiveReveal(parseExtensionMessage(reveal) as PairRevealMessage);
  await app.receiveConfirm(await extension.confirm(code));
  const { message, result } = await app.complete();
  const stored = await extension.finish(parseAppMessage(message) as AppConfirmMessage);
  return { extension: stored, app: result, code };
}

async function openSharedSessions(): Promise<{ ext: ExtensionSession; app: AppSession }> {
  const paired = await pairShared();
  const start = startExtensionSession(paired.extension.pairingId, paired.extension.secret);
  const accepted = await acceptAppSession(
    parseExtensionMessage(start.hello) as HelloMessage,
    await importPairingSecret(paired.app.secret),
  );
  const ext = await start.accept(parseAppMessage(accepted.helloOk) as HelloOkMessage);
  return { ext, app: accepted.session };
}

describe('Browser-Protokoll: base64url', () => {
  it('kodiert wie Node und lehnt nicht kanonische Formen ab', () => {
    for (let length = 0; length < 40; length += 1) {
      const bytes = randomBytes(length);
      const text = encodeBase64Url(bytes);
      expect(text).toBe(bytes.toString('base64url'));
      expect(Buffer.from(decodeBase64Url(text, length))).toEqual(bytes);
    }
    for (const bad of ['A', 'AB==', 'AB+/', 'AB c', 'AC', 'AAB', 'Zg=']) {
      expectThrows(() => decodeBase64Url(bad), 'MESSAGE_INVALID');
    }
    expectThrows(() => decodeBase64Url('AAAA', 2), 'MESSAGE_INVALID');
  });
});

describe('Browser-Protokoll: Rahmen', () => {
  it('rahmt UTF-8-JSON mit 4-Byte-Länge in Little Endian', () => {
    const frame = encodeFrame({ v: 1, text: 'Grüße' });
    const payload = Buffer.from(JSON.stringify({ v: 1, text: 'Grüße' }), 'utf8');
    expect(Buffer.from(frame.subarray(0, 4)).readUInt32LE(0)).toBe(payload.length);
    expect(Buffer.from(frame.subarray(4))).toEqual(payload);
  });

  it('setzt Rahmen aus einzelnen Bytes und aus mehreren Rahmen je Block zusammen', () => {
    const messages = [{ a: 1 }, { b: 'ä'.repeat(500) }, [1, 2, 3]];
    const stream = Buffer.concat(messages.map((message) => encodeFrame(message)));
    const byteWise = new FrameDecoder();
    const received: unknown[] = [];
    for (const byte of stream) received.push(...byteWise.push(Uint8Array.of(byte)));
    expect(received).toEqual(messages);
    expect(byteWise.midFrame).toBe(false);
    expect(new FrameDecoder().push(stream)).toEqual(messages);
    const partial = new FrameDecoder();
    partial.push(stream.subarray(0, 6));
    expect(partial.midFrame).toBe(true);
  });

  it('nimmt genau 64 KiB an und lehnt eine größere Länge schon am Kopf ab', () => {
    const exact = Buffer.alloc(4 + MAX_FRAME_BYTES, 0x20);
    exact.writeUInt32LE(MAX_FRAME_BYTES, 0);
    exact[4] = 0x31; // "1" followed by spaces is valid JSON
    expect(new FrameDecoder().push(exact)).toEqual([1]);

    for (const length of [MAX_FRAME_BYTES + 1, 0xffff_ffff]) {
      const header = Buffer.alloc(4);
      header.writeUInt32LE(length, 0);
      // Only the four length bytes arrive: the decoder must refuse before any payload exists.
      const decoder = new FrameDecoder();
      expectThrows(() => decoder.push(header), 'FRAME_TOO_LARGE');
      expectThrows(() => decoder.push(Buffer.from('{}')), 'FRAME_INVALID');
    }
    expectThrows(() => encodeFrame('x'.repeat(MAX_FRAME_BYTES)), 'FRAME_TOO_LARGE');
  });

  it('lehnt leere Rahmen, ungültiges UTF-8, ein BOM und ungültiges JSON ab', () => {
    const frame = (payload: Buffer) => {
      const header = Buffer.alloc(4);
      header.writeUInt32LE(payload.length, 0);
      return Buffer.concat([header, payload]);
    };
    expectThrows(() => new FrameDecoder().push(frame(Buffer.alloc(0))), 'FRAME_INVALID');
    expectThrows(
      () => new FrameDecoder().push(frame(Buffer.from([0x7b, 0xff, 0x7d]))),
      'FRAME_INVALID',
    );
    expectThrows(
      () => new FrameDecoder().push(frame(Buffer.from('\ufeff{}', 'utf8'))),
      'FRAME_INVALID',
    );
    expectThrows(() => new FrameDecoder().push(frame(Buffer.from('{"a":'))), 'FRAME_INVALID');
  });
});

describe('Browser-Protokoll: Nachrichten', () => {
  const key = b64u(randomBytes(32));

  it('lehnt unbekannte Typen, Felder, Versionen und falsche Längen ab', () => {
    const valid = { v: 1, t: 'pair-reveal', extPub: key, nE: key };
    expect(parseExtensionMessage(valid)).toEqual(valid);
    for (const bad of [
      { ...valid, extra: true },
      { ...valid, v: 2 },
      { ...valid, t: 'pair-app' },
      { ...valid, extPub: key.slice(1) },
      { ...valid, extPub: `${key.slice(0, -1)}=` },
      { v: 1, t: 'list' },
      { v: 1, t: 'export' },
      null,
      [],
    ]) {
      expectThrows(() => parseExtensionMessage(bad), 'MESSAGE_INVALID');
    }
    // Directions are separate: Kryptris' messages are no extension messages and vice versa.
    expectThrows(() => parseExtensionMessage({ v: 1, t: 'hello-ok', nA: key }), 'MESSAGE_INVALID');
    expectThrows(
      () => parseAppMessage({ v: 1, t: 'find', n: 0, ct: b64u(randomBytes(20)) }),
      'MESSAGE_INVALID',
    );
    expect(parseAppMessage({ v: 1, t: 'error', code: 'PAUSED' })).toEqual({
      v: 1,
      t: 'error',
      code: 'PAUSED',
    });
    // A locked Kryptris does not listen and closes connections without an answer.
    expectThrows(() => parseAppMessage({ v: 1, t: 'error', code: 'LOCKED' }), 'MESSAGE_INVALID');
    expectThrows(() => parseAppMessage({ v: 1, t: 'error', code: 'SECRET' }), 'MESSAGE_INVALID');
    // pair-shown answers pair-reveal, so that the relay can work in turns; it carries nothing.
    expect(parseAppMessage(pairShownMessage())).toEqual({ v: 1, t: 'pair-shown' });
    expectThrows(
      () => parseAppMessage({ v: 1, t: 'pair-shown', code: '123456' }),
      'MESSAGE_INVALID',
    );
    expectThrows(() => parseExtensionMessage(pairShownMessage()), 'MESSAGE_INVALID');
  });

  it('begrenzt Zähler und Chiffrat eines Umschlags', () => {
    const ct = b64u(randomBytes(20));
    expect(parseExtensionMessage({ v: 1, t: 'find', n: 0, ct })).toMatchObject({ t: 'find' });
    for (const n of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      expectThrows(() => parseExtensionMessage({ v: 1, t: 'find', n, ct }), 'MESSAGE_INVALID');
    }
    expectThrows(
      () => parseExtensionMessage({ v: 1, t: 'find', n: 0, ct: b64u(randomBytes(15)) }),
      'MESSAGE_INVALID',
    );
    expectThrows(
      () => parseExtensionMessage({ v: 1, t: 'find', n: 0, ct: 'A'.repeat(55_000) }),
      'MESSAGE_INVALID',
    );
  });
});

describe('Browser-Protokoll: Kopplung', () => {
  it('koppelt die gemeinsame Umsetzung mit sich selbst', async () => {
    const { extension, app, code } = await pairShared();
    expect(code).toMatch(/^\d{6}$/u);
    expect(extension.pairingId).toBe(app.pairingId);
    expect(decodeBase64Url(app.pairingId)).toHaveLength(16);
    expect(app.secret).toHaveLength(32);
    expect(extension.secret.extractable).toBe(false);
  });

  it('koppelt die Erweiterung (WebCrypto) mit Kryptris aus node:crypto', async () => {
    const extension = await ExtensionPairing.start();
    const nodeApp = new NodeApp(extension.commitMessage());
    const reveal = await extension.receiveApp(nodeApp.app());
    const code = nodeApp.reveal(reveal);
    const confirm = await extension.confirm(code);
    expect(nodeApp.verify(confirm)).toBe(true);
    const stored = await extension.finish(nodeApp.complete());
    expect(stored.pairingId).toBe(b64u(nodeApp.pairingId));

    // The stored key and node's S agree: a node session talks to the shared one.
    const start = startExtensionSession(stored.pairingId, stored.secret);
    const nA = randomBytes(32);
    const keys = NodeSession.derive(nodeApp.secret ?? Buffer.alloc(0), unb64u(start.hello.nE), nA);
    const nodeSession = new NodeSession(nodeApp.pairingId, keys.appToExt, keys.extToApp, 2, 1);
    const session = await start.accept({ v: 1, t: 'hello-ok', nA: b64u(nA) });
    const find = await session.seal('find', { origin: 'https://example.com' });
    expect(nodeSession.open(find)).toEqual({ origin: 'https://example.com' });
    const reply = nodeSession.seal('find-result', { matches: [] });
    await expect(session.open(reply)).resolves.toEqual({ t: 'find-result', body: { matches: [] } });
  });

  it('koppelt Kryptris (WebCrypto) mit der Erweiterung aus node:crypto', async () => {
    const nodeExtension = new NodeExtension();
    const app = await AppPairing.start(nodeExtension.commit());
    const reveal = nodeExtension.reveal(app.appMessage());
    const code = await app.receiveReveal(reveal);
    expect(code).toBe(nodeExtension.code);
    await app.receiveConfirm(nodeExtension.confirm());
    const { message, result } = await app.complete();
    expect(nodeExtension.verify(message)).toBe(true);
    expect(Buffer.from(result.secret)).toEqual(nodeExtension.secret);
    expect(result.pairingId).toBe(nodeExtension.pairingId);

    // Session the other way round: node extension, shared Kryptris.
    const nE = randomBytes(32);
    const accepted = await acceptAppSession(
      { v: 1, t: 'hello', pairingId: result.pairingId, nE: b64u(nE) },
      await importPairingSecret(result.secret),
    );
    const keys = NodeSession.derive(result.secret, nE, unb64u(accepted.helloOk.nA));
    const nodeSession = new NodeSession(
      unb64u(result.pairingId),
      keys.extToApp,
      keys.appToExt,
      1,
      2,
    );
    const entryId = randomUUID();
    await expect(
      accepted.session.open(nodeSession.seal('get', { entryId, origin: 'https://example.com' })),
    ).resolves.toEqual({ t: 'get', body: { entryId, origin: 'https://example.com' } });
    const reply = await accepted.session.seal('get-result', { username: 'anna', password: 'pw' });
    expect(nodeSession.open(reply)).toEqual({ username: 'anna', password: 'pw' });
  });

  it('nutzt die dokumentierte Nonce: Richtung, drei Nullbytes, Zähler in Big Endian', () => {
    expect(Buffer.from(sessionNonce(1, 0)).toString('hex')).toBe('010000000000000000000000');
    expect(Buffer.from(sessionNonce(2, 0x1_0000_0002)).toString('hex')).toBe(
      '020000000000000100000002',
    );
    expect(Buffer.from(sessionNonce(2, Number.MAX_SAFE_INTEGER))).toEqual(
      nodeNonce(2, Number.MAX_SAFE_INTEGER),
    );
  });

  it('bricht bei einem falsch getippten Code nicht ab, schickt aber keine Bestätigung', async () => {
    const extension = await ExtensionPairing.start();
    const app = await AppPairing.start(extension.commitMessage());
    const code = await app.receiveReveal(await extension.receiveApp(app.appMessage()));
    const wrong = code === '000000' ? '000001' : '000000';
    await expectFailure(extension.confirm(wrong), 'CODE_MISMATCH');
    await expectFailure(extension.confirm(''), 'CODE_MISMATCH');
    // The user retypes it correctly, with a space as shown in the dialog.
    const confirm = await extension.confirm(`${code.slice(0, 3)} ${code.slice(3)}`);
    await app.receiveConfirm(confirm);
  });

  it('lässt einen gefälschten Server ohne Kryptris-Dialog keine Kopplung abschließen', async () => {
    // The fake server speaks the protocol perfectly, but only the real Kryptris dialog shows the
    // code; the user can only guess. With the right code the fake would need the real secret.
    const extension = await ExtensionPairing.start();
    const fake = new NodeApp(extension.commitMessage());
    fake.reveal(await extension.receiveApp(fake.app()));
    const guess = fake.code === '123456' ? '654321' : '123456';
    await expectFailure(extension.confirm(guess), 'CODE_MISMATCH');
    // Without a valid pair-confirm, finish is not reachable, and a forged app-confirm is useless.
    await expectFailure(extension.finish(fake.complete()), 'STATE');
  });

  it('erkennt ein vertauschtes appPub (Angreifer in der Mitte)', async () => {
    const extension = await ExtensionPairing.start();
    const app = await AppPairing.start(extension.commitMessage());
    const original = app.appMessage();
    const attacker = nodeKeyPair();
    const swapped = { ...original, appPub: b64u(attacker.publicRaw) };
    const appCode = await app.receiveReveal(await extension.receiveApp(swapped));
    // The user types the code from the real dialog. Either the codes differ, or (one chance in a
    // million) the key confirmation fails because both sides hold different secrets.
    const result = extension.confirm(appCode).then((confirm) => app.receiveConfirm(confirm));
    await expect(result).rejects.toBeInstanceOf(BrowserProtocolError);
    await expect(result).rejects.toSatisfy((error: BrowserProtocolError) =>
      ['CODE_MISMATCH', 'CONFIRM_MISMATCH'].includes(error.code),
    );
  });

  it('erkennt ein vertauschtes extPub oder nE gegen die Festlegung', async () => {
    for (const field of ['extPub', 'nE'] as const) {
      const extension = await ExtensionPairing.start();
      const app = await AppPairing.start(extension.commitMessage());
      const reveal = await extension.receiveApp(app.appMessage());
      const tampered = {
        ...reveal,
        [field]: b64u(field === 'extPub' ? nodeKeyPair().publicRaw : randomBytes(32)),
      };
      await expectFailure(app.receiveReveal(tampered), 'COMMIT_MISMATCH');
      await expectFailure(app.receiveReveal(reveal), 'STATE');
    }
  });

  it('lehnt eine fremde Schlüsselbestätigung in beide Richtungen ab', async () => {
    const extension = await ExtensionPairing.start();
    const app = await AppPairing.start(extension.commitMessage());
    const code = await app.receiveReveal(await extension.receiveApp(app.appMessage()));
    const confirm = await extension.confirm(code);
    const forged = { ...confirm, mac: b64u(randomBytes(32)) };
    await expectFailure(app.receiveConfirm(forged), 'CONFIRM_MISMATCH');
    await expectFailure(app.complete(), 'STATE');

    // An app-confirm recorded from an earlier pairing does not finish a new one.
    const earlier = await pairSharedWithMessages();
    const next = await ExtensionPairing.start();
    const nextApp = await AppPairing.start(next.commitMessage());
    const nextCode = await nextApp.receiveReveal(await next.receiveApp(nextApp.appMessage()));
    await next.confirm(nextCode);
    await expectFailure(next.finish(earlier.appConfirm), 'CONFIRM_MISMATCH');
  });

  it('verlangt die Reihenfolge der Schritte', async () => {
    const extension = await ExtensionPairing.start();
    await expectFailure(extension.confirm('123456'), 'STATE');
    await expectFailure(
      extension.finish({ v: 1, t: 'app-confirm', mac: b64u(randomBytes(32)) }),
      'STATE',
    );
    const app = await AppPairing.start(extension.commitMessage());
    await expectFailure(
      app.receiveConfirm({ v: 1, t: 'pair-confirm', mac: b64u(randomBytes(32)) }),
      'STATE',
    );
    await expectFailure(app.complete(), 'STATE');
    app.dispose();
    await expectFailure(app.receiveReveal(await extension.receiveApp(app.appMessage())), 'STATE');
  });

  it('nimmt jeden Schritt nur einmal an, auch bei doppeltem Klick', async () => {
    const extension = await ExtensionPairing.start();
    const app = await AppPairing.start(extension.commitMessage());
    const appMessage = app.appMessage();
    const [reveal, second] = await Promise.allSettled([
      extension.receiveApp(appMessage),
      extension.receiveApp(appMessage),
    ]);
    expect(reveal.status).toBe('fulfilled');
    expect(second).toMatchObject({ status: 'rejected', reason: { code: 'STATE' } });
    const revealMessage = (reveal as PromiseFulfilledResult<PairRevealMessage>).value;
    const codes = await Promise.allSettled([
      app.receiveReveal(revealMessage),
      app.receiveReveal(revealMessage),
    ]);
    expect(codes.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    const code = (codes[0] as PromiseFulfilledResult<string>).value;
    const confirms = await Promise.allSettled([extension.confirm(code), extension.confirm(code)]);
    expect(confirms.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    const confirm = (confirms[0] as PromiseFulfilledResult<PairConfirmMessage>).value;
    const received = await Promise.allSettled([
      app.receiveConfirm(confirm),
      app.receiveConfirm(confirm),
    ]);
    expect(received.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    const completed = await Promise.allSettled([app.complete(), app.complete()]);
    expect(completed.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    const { message } = (
      completed[0] as PromiseFulfilledResult<Awaited<ReturnType<AppPairing['complete']>>>
    ).value;
    const finished = await Promise.allSettled([
      extension.finish(message),
      extension.finish(message),
    ]);
    expect(finished.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
  });

  it('lehnt öffentliche Schlüssel niedriger Ordnung ab', async () => {
    for (const lowOrder of [new Uint8Array(32), Uint8Array.of(1, ...new Uint8Array(31))]) {
      const extension = await ExtensionPairing.start();
      const app = await AppPairing.start(extension.commitMessage());
      await expectFailure(
        extension.receiveApp({ ...app.appMessage(), appPub: encodeBase64Url(lowOrder) }),
        'KEY_INVALID',
      );
    }
  });
});

async function pairSharedWithMessages(): Promise<{ appConfirm: AppConfirmMessage }> {
  const extension = await ExtensionPairing.start();
  const app = await AppPairing.start(extension.commitMessage());
  const code = await app.receiveReveal(await extension.receiveApp(app.appMessage()));
  await app.receiveConfirm(await extension.confirm(code));
  const { message } = await app.complete();
  await extension.finish(message);
  return { appConfirm: message };
}

describe('Browser-Protokoll: Sitzung', () => {
  it('überträgt Anfragen und Antworten in beide Richtungen', async () => {
    const { ext, app } = await openSharedSessions();
    const entryId = randomUUID();
    for (let round = 0; round < 3; round += 1) {
      const find = await ext.seal('find', { origin: 'https://example.com' });
      expect(find.n).toBe(round * 2);
      await expect(app.open(find)).resolves.toEqual({
        t: 'find',
        body: { origin: 'https://example.com' },
      });
      await expect(
        ext.open(
          await app.seal('find-result', {
            matches: [{ entryId, title: 'Bank', username: 'anna' }],
          }),
        ),
      ).resolves.toMatchObject({ t: 'find-result' });
      const get = await ext.seal('get', { entryId, origin: 'https://example.com' });
      expect(get.n).toBe(round * 2 + 1);
      await app.open(get);
      await expect(
        ext.open(await app.seal('get-result', { username: 'anna', password: 'Grüße!' })),
      ).resolves.toEqual({ t: 'get-result', body: { username: 'anna', password: 'Grüße!' } });
    }
  });

  it('gibt gleichzeitig versiegelte Umschläge in Zählerreihenfolge aus', async () => {
    const { ext, app } = await openSharedSessions();
    const envelopes = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        ext.seal('find', { origin: `https://h${index}.example` }),
      ),
    );
    expect(envelopes.map((envelope) => envelope.n)).toEqual(
      Array.from({ length: 20 }, (_, i) => i),
    );
    for (const envelope of envelopes) await app.open(envelope);
  });

  it('beendet die Sitzung bei Wiederholung', async () => {
    const { ext, app } = await openSharedSessions();
    const first = await ext.seal('find', { origin: 'https://example.com' });
    await app.open(first);
    await expectFailure(app.open(first), 'REPLAY');
    expect(app.closed).toBe(true);
    await expectFailure(
      app.open(await ext.seal('find', { origin: 'https://example.com' })),
      'SESSION_CLOSED',
    );
  });

  it('beendet die Sitzung bei einer Lücke und bei falscher Reihenfolge', async () => {
    const gap = await openSharedSessions();
    await gap.ext.seal('find', { origin: 'https://example.com' });
    await expectFailure(
      gap.app.open(await gap.ext.seal('find', { origin: 'https://example.com' })),
      'GAP',
    );
    expect(gap.app.closed).toBe(true);

    const order = await openSharedSessions();
    const zero = await order.ext.seal('find', { origin: 'https://a.example' });
    const one = await order.ext.seal('find', { origin: 'https://b.example' });
    await expectFailure(order.app.open(one), 'GAP');
    await expectFailure(order.app.open(zero), 'SESSION_CLOSED');
  });

  it('bindet Inhalt, Typ, Richtung und Kopplungs-ID an den Tag', async () => {
    const flip = await openSharedSessions();
    const envelope = await flip.ext.seal('find', { origin: 'https://example.com' });
    const bytes = unb64u(envelope.ct);
    bytes[0] = (bytes[0] ?? 0) ^ 1;
    await expectFailure(flip.app.open({ ...envelope, ct: b64u(bytes) }), 'BAD_TAG');

    // The type is part of the AAD: a find relabelled as get does not open.
    const relabel = await openSharedSessions();
    const find = await relabel.ext.seal('find', { origin: 'https://example.com' });
    await expectFailure(relabel.app.open({ ...find, t: 'get' }), 'BAD_TAG');

    // A message reflected back to its sender is no receivable type there.
    const reflect = await openSharedSessions();
    const own = await reflect.ext.seal('find', { origin: 'https://example.com' });
    await expectFailure(reflect.ext.open(own), 'MESSAGE_INVALID');
    // Relabelled for the other direction it fails the tag: other key and direction byte.
    const reflected = await openSharedSessions();
    const mine = await reflected.ext.seal('find', { origin: 'https://example.com' });
    await expectFailure(reflected.ext.open({ ...mine, t: 'refused' }), 'BAD_TAG');

    // Same secret, other pairing ID: the AAD differs.
    const paired = await pairShared();
    const start = startExtensionSession(paired.extension.pairingId, paired.extension.secret);
    const otherId = b64u(randomBytes(16));
    const accepted = await acceptAppSession(
      { ...start.hello, pairingId: otherId },
      await importPairingSecret(paired.app.secret),
    );
    const ext = await start.accept(accepted.helloOk);
    await expectFailure(
      accepted.session.open(await ext.seal('find', { origin: 'https://x.example' })),
      'BAD_TAG',
    );
  });

  it('lässt einen Server ohne Geheimnis weder lesen noch antworten', async () => {
    const paired = await pairShared();
    const start = startExtensionSession(paired.extension.pairingId, paired.extension.secret);
    // The squatter answers hello with its own nonce but holds a different secret.
    const fakeSecret = await importPairingSecret(randomBytes(32));
    const fake = await acceptAppSession(start.hello, fakeSecret);
    const session = await start.accept(fake.helloOk);
    const forged = await fake.session.seal('get-result', { username: 'x', password: 'y' });
    const find = await session.seal('find', { origin: 'https://bank.example' });
    await expectFailure(fake.session.open(find), 'BAD_TAG');
    await expectFailure(session.open(forged), 'BAD_TAG');
    expect(session.closed).toBe(true);
  });

  it('nimmt hello-ok nur einmal an, damit sich Schlüssel und Nonce nie wiederholen', async () => {
    const paired = await pairShared();
    const start = startExtensionSession(paired.extension.pairingId, paired.extension.secret);
    const accepted = await acceptAppSession(
      start.hello,
      await importPairingSecret(paired.app.secret),
    );
    // A squatter or a repeated message handler delivers the same hello-ok twice.
    const [first, second] = await Promise.allSettled([
      start.accept(accepted.helloOk),
      start.accept(accepted.helloOk),
    ]);
    expect(first.status).toBe('fulfilled');
    expect(second).toMatchObject({ status: 'rejected', reason: { code: 'STATE' } });
    await expectFailure(start.accept(accepted.helloOk), 'STATE');
    const ext = (first as PromiseFulfilledResult<ExtensionSession>).value;
    await expect(
      accepted.session.open(await ext.seal('find', { origin: 'https://example.com' })),
    ).resolves.toMatchObject({ t: 'find' });
  });

  it('öffnet nacheinander: nach einem falschen Tag gibt auch ein gleichzeitiger Umschlag nichts heraus', async () => {
    const { ext, app } = await openSharedSessions();
    const zero = await ext.seal('find', { origin: 'https://a.example' });
    const one = await ext.seal('find', { origin: 'https://b.example' });
    const bytes = unb64u(zero.ct);
    bytes[0] = (bytes[0] ?? 0) ^ 1;
    const results = await Promise.allSettled([
      app.open({ ...zero, ct: b64u(bytes) }),
      app.open(one),
    ]);
    expect(results).toMatchObject([
      { status: 'rejected', reason: { code: 'BAD_TAG' } },
      { status: 'rejected', reason: { code: 'SESSION_CLOSED' } },
    ]);
    expect(app.closed).toBe(true);
  });

  it('gibt nach close() weder einen geöffneten noch einen versiegelten Inhalt heraus', async () => {
    // close() right after the call, before the queued work has started.
    const queued = await openSharedSessions();
    const get = await queued.ext.seal('get', {
      entryId: randomUUID(),
      origin: 'https://a.example',
    });
    const opening = queued.app.open(get);
    const sealing = queued.app.seal('get-result', { username: 'anna', password: 'geheim' });
    queued.app.close();
    await expectFailure(opening, 'SESSION_CLOSED');
    await expectFailure(sealing, 'SESSION_CLOSED');

    // close() while WebCrypto is working on the envelope, as on lock during a get.
    const { ext, app } = await openSharedSessions();
    const envelope = await ext.seal('get', { entryId: randomUUID(), origin: 'https://a.example' });
    const subtle = globalThis.crypto.subtle;
    const decrypt = subtle.decrypt.bind(subtle);
    const encrypt = subtle.encrypt.bind(subtle);
    const decryptSpy = vi.spyOn(subtle, 'decrypt').mockImplementation(async (...args) => {
      const result = await decrypt(...args);
      app.close();
      return result;
    });
    try {
      await expectFailure(app.open(envelope), 'SESSION_CLOSED');
    } finally {
      decryptSpy.mockRestore();
    }
    const other = await openSharedSessions();
    const encryptSpy = vi.spyOn(subtle, 'encrypt').mockImplementation(async (...args) => {
      const result = await encrypt(...args);
      other.app.close();
      return result;
    });
    try {
      await expectFailure(
        other.app.seal('get-result', { username: 'anna', password: 'geheim' }),
        'SESSION_CLOSED',
      );
    } finally {
      encryptSpy.mockRestore();
    }
  });

  it('weist zu große oder ungültige Inhalte ab, ohne einen Zähler zu verbrauchen', async () => {
    const { ext, app } = await openSharedSessions();
    await expectFailure(
      app.seal('get-result', { username: 'a', password: 'p'.repeat(4_097) }),
      'MESSAGE_INVALID',
    );
    await expectFailure(
      ext.seal('get', { entryId: 'not-a-uuid', origin: 'https://example.com' }),
      'MESSAGE_INVALID',
    );
    // The largest valid get-result, with characters JSON escapes to six bytes, fits a frame.
    const largest = await app.seal('get-result', {
      username: '\u0001'.repeat(2_000),
      password: '\u0001'.repeat(4_096),
    });
    expect(largest.n).toBe(0);
    expect(encodeFrame(largest).length).toBeLessThanOrEqual(4 + MAX_FRAME_BYTES);
    await expect(ext.open(largest)).resolves.toMatchObject({ t: 'get-result' });
    const many = Array.from({ length: 20 }, () => ({
      entryId: randomUUID(),
      title: '\u0001'.repeat(200),
      username: '\u0001'.repeat(200),
    }));
    await expectFailure(app.seal('find-result', { matches: many }), 'TOO_LARGE');
    const next = await app.seal('refused', { code: 'TOO_LARGE' });
    expect(next.n).toBe(1);
  });
});

describe('Browser-Protokoll: Origin-Regel', () => {
  const match = (entry: string, request = 'https://example.com') => originsMatch(entry, request);

  it('normalisiert Eintragsadressen mit new URL()', () => {
    expect(normalizeEntryOrigin('https://Example.COM/login?x=1#y')).toEqual({
      ok: true,
      origin: 'https://example.com',
      host: 'example.com',
    });
    expect(normalizeEntryOrigin('example.com/login')).toMatchObject({
      origin: 'https://example.com',
    });
    expect(normalizeEntryOrigin('localhost:8443')).toMatchObject({
      origin: 'https://localhost:8443',
    });
    expect(normalizeEntryOrigin('https://example.com:443')).toMatchObject({
      origin: 'https://example.com',
    });
    expect(normalizeEntryOrigin('  https://example.com  ')).toMatchObject({
      origin: 'https://example.com',
    });
    expect(normalizeEntryOrigin('https://[::1]:8443/')).toMatchObject({
      origin: 'https://[::1]:8443',
    });
  });

  it('passt nur bei exakt gleichem Schema, Host und Port', () => {
    expect(match('https://example.com/login')).toBe(true);
    expect(match('HTTPS://EXAMPLE.COM')).toBe(true);
    // Subdomain and parent domain
    expect(match('https://login.example.com')).toBe(false);
    expect(match('https://example.com', 'https://login.example.com')).toBe(false);
    expect(match('https://example.com.evil.example')).toBe(false);
    // Port
    expect(match('https://example.com:8443')).toBe(false);
    expect(match('https://example.com:8443', 'https://example.com:8443')).toBe(true);
    expect(match('https://example.com:443', 'https://example.com')).toBe(true);
    // IP addresses only by exact value
    expect(match('https://192.168.0.1', 'https://192.168.0.1')).toBe(true);
    expect(match('https://192.168.0.1', 'https://192.168.0.2')).toBe(false);
  });

  it('wandelt IDN in Punycode und vergleicht dann exakt', () => {
    expect(normalizeEntryOrigin('https://BÜCHER.example')).toMatchObject({
      origin: 'https://xn--bcher-kva.example',
      host: 'xn--bcher-kva.example',
    });
    expect(match('https://bücher.example', 'https://xn--bcher-kva.example')).toBe(true);
    // A homograph (Cyrillic letters) never matches the Latin host.
    expect(match('https://paypal.com', 'https://раураl.com')).toBe(false);
    expect(normalizeRequestOrigin('https://раураl.com')).toMatchObject({
      host: 'xn--l-7sba6dbr.com',
    });
  });

  it('entfernt einen abschließenden Punkt auf beiden Seiten gleich und lehnt leere Teile ab', () => {
    expect(match('https://example.com.')).toBe(true);
    expect(match('https://example.com', 'https://example.com.')).toBe(true);
    expect(match('https://example.com.', 'https://example.com.')).toBe(true);
    for (const bad of ['https://example.com..', 'https://example..com', 'https://.example.com']) {
      expect(normalizeEntryOrigin(bad)).toEqual({ ok: false, reason: 'invalid' });
      expect(match(bad)).toBe(false);
    }
  });

  it('füllt nie über http', () => {
    expect(normalizeEntryOrigin('http://example.com')).toEqual({ ok: false, reason: 'not-https' });
    expect(normalizeRequestOrigin('http://example.com')).toEqual({
      ok: false,
      reason: 'not-https',
    });
    expect(match('http://example.com', 'http://example.com')).toBe(false);
    expect(match('https://example.com', 'http://example.com')).toBe(false);
    expect(match('http://example.com')).toBe(false);
  });

  it('lehnt data:, file:, blob:, about: und javascript: ab', () => {
    for (const input of [
      'data:text/html,<form><input%20type=password></form>',
      'file:///C:/Users/anna/login.html',
      'blob:https://example.com/4f2a0e0c-1f4b-4a5e-9c55-6a4d1f1e2b3c',
      'about:blank',
      'about:srcdoc',
      'javascript:alert(1)',
      'chrome-extension://abcdefghijklmnopabcdefghijklmnop/popup.html',
    ]) {
      expect(normalizeEntryOrigin(input)).toEqual({ ok: false, reason: 'unsupported-scheme' });
      expect(normalizeRequestOrigin(input)).toMatchObject({ ok: false });
      expect(match(input, input)).toBe(false);
    }
    // blob: carries an https origin inside, which must not leak through.
    expect(match('https://example.com', 'blob:https://example.com/4f2a0e0c')).toBe(false);
  });

  it('lehnt die opake Origin null ab (abgeschottetes oder srcdoc-Dokument)', () => {
    expect(normalizeRequestOrigin('null')).toEqual({ ok: false, reason: 'opaque' });
    expect(normalizeEntryOrigin('null')).toEqual({ ok: false, reason: 'opaque' });
    expect(match('null', 'null')).toBe(false);
    expect(match('https://example.com', 'null')).toBe(false);
  });

  it('lehnt Benutzerinformation in der Adresse ab', () => {
    for (const input of [
      'https://bank.example@evil.example',
      'https://bank.example:@evil.example',
      'https://user:pass@bank.example',
      'https://@bank.example',
      'bank.example@evil.example',
    ]) {
      expect(normalizeEntryOrigin(input)).toEqual({ ok: false, reason: 'userinfo' });
    }
    expect(match('https://evil.example', 'https://bank.example@evil.example')).toBe(false);
    expect(match('https://bank.example@evil.example', 'https://evil.example')).toBe(false);
    // An "@" in the path is no user info.
    expect(match('https://example.com/@anna')).toBe(true);
  });

  it('verlangt für die Anfrage eine reine Origin', () => {
    expect(normalizeRequestOrigin('https://example.com')).toMatchObject({ ok: true });
    expect(normalizeRequestOrigin('https://example.com/')).toMatchObject({ ok: true });
    for (const input of [
      'example.com',
      'https://example.com/login',
      'https://example.com/?a',
      'https://example.com/#a',
      '',
    ]) {
      expect(normalizeRequestOrigin(input)).toMatchObject({ ok: false });
    }
  });

  it('lehnt Leerzeichen in der Adresse, Überlängen und Unsinn ab', () => {
    for (const input of [
      'https://exa mple.com',
      'https://example.com/\tlogin',
      '',
      '   ',
      'https://',
      `https://${'a'.repeat(2_048)}.com`,
    ]) {
      expect(normalizeEntryOrigin(input)).toMatchObject({ ok: false });
    }
  });
});

describe('Browser-Protokoll: Abhängigkeiten', () => {
  it('nutzt nur zod und Web-APIs, damit die Erweiterung das Modul bündeln kann', () => {
    const source = readFileSync('src/shared/browser-protocol.ts', 'utf8');
    const imports = [...source.matchAll(/^import .* from '([^']+)';$/gmu)].map((m) => m[1]);
    expect(imports).toEqual(['zod']);
    const code = source.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/\/\/.*$/gmu, '');
    expect(code).not.toMatch(/\bBuffer\b|\bprocess\.|\brequire\(|node:/u);
  });
});
