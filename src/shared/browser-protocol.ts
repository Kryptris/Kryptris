// The protocol kryptris-browser/1 between the Kryptris extension and the main process (ADR 0012).
// Shared by main, src/e2e-support and the extension: it uses only WebCrypto (globalThis.crypto),
// TextEncoder/TextDecoder, URL and zod, never Buffer or node: modules, so the extension can
// bundle it unchanged.
import { z } from 'zod';

type Bytes = Uint8Array<ArrayBuffer>;

export const BROWSER_PROTOCOL_VERSION = 1 as const;
/** Largest frame payload in bytes, after the 4-byte length prefix. */
export const MAX_FRAME_BYTES = 65_536;
/** Largest sealed body (UTF-8 JSON) so that its envelope still fits into one frame. */
export const MAX_SEALED_PLAINTEXT_BYTES = 40 * 1_024;
export const MAX_FIND_MATCHES = 20;
export const MAX_ORIGIN_INPUT_LENGTH = 2_048;
export const PAIRING_SECRET_BYTES = 32;

const KEY_BYTES = 32;
const NONCE_VALUE_BYTES = 32;
const PAIRING_ID_BYTES = 16;
const MAC_BYTES = 32;
const GCM_TAG_BYTES = 16;
const PAIR_INFO = 'kryptris-browser/1 pair';
const SESSION_INFO = 'kryptris-browser/1 session';
const CODE_LABEL = 'kryptris-pair-v1';
const TRANSCRIPT_LABEL = 'kryptris-browser/1 transcript';
const EXT_CONFIRM_LABEL = 'ext-confirm';
const APP_CONFIRM_LABEL = 'app-confirm';
const DIRECTION_EXT_TO_APP = 0x01;
const DIRECTION_APP_TO_EXT = 0x02;

export type BrowserProtocolFailure =
  | 'FRAME_TOO_LARGE'
  | 'FRAME_INVALID'
  | 'MESSAGE_INVALID'
  | 'TOO_LARGE'
  | 'KEY_INVALID'
  | 'COMMIT_MISMATCH'
  | 'CODE_MISMATCH'
  | 'CONFIRM_MISMATCH'
  | 'REPLAY'
  | 'GAP'
  | 'BAD_TAG'
  | 'SESSION_CLOSED'
  | 'STATE';

/** A protocol failure. The message is diagnostic English and never carries protocol data. */
export class BrowserProtocolError extends Error {
  public constructor(public readonly code: BrowserProtocolFailure) {
    super(`kryptris-browser/1: ${code}`);
    this.name = 'BrowserProtocolError';
  }
}

// ---------------------------------------------------------------------------------------------
// base64url without padding

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const BASE64URL_VALUES = new Map([...BASE64URL_ALPHABET].map((char, index) => [char, index]));

/** Characters of the unpadded base64url form of `byteLength` bytes. */
export function base64UrlLength(byteLength: number): number {
  return Math.ceil((byteLength * 4) / 3);
}

export function encodeBase64Url(bytes: Uint8Array): string {
  let text = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index] ?? 0;
    const b = bytes[index + 1] ?? 0;
    const c = bytes[index + 2] ?? 0;
    const triple = (a << 16) | (b << 8) | c;
    const chars = Math.min(4, base64UrlLength(bytes.length - index));
    for (let position = 0; position < chars; position += 1) {
      text += BASE64URL_ALPHABET.charAt((triple >> (18 - position * 6)) & 0x3f);
    }
  }
  return text;
}

/**
 * Decodes canonical unpadded base64url. Throws MESSAGE_INVALID for padding, other characters,
 * an impossible length, set trailing bits or a length other than `expectedBytes`.
 */
export function decodeBase64Url(text: string, expectedBytes?: number): Bytes {
  if (text.length % 4 === 1) throw new BrowserProtocolError('MESSAGE_INVALID');
  const bytes = new Uint8Array(Math.floor((text.length * 3) / 4));
  let accumulator = 0;
  let bits = 0;
  let offset = 0;
  for (const char of text) {
    const value = BASE64URL_VALUES.get(char);
    if (value === undefined) throw new BrowserProtocolError('MESSAGE_INVALID');
    accumulator = ((accumulator << 6) | value) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[offset] = (accumulator >> bits) & 0xff;
      offset += 1;
    }
  }
  if ((accumulator & ((1 << bits) - 1)) !== 0) throw new BrowserProtocolError('MESSAGE_INVALID');
  if (expectedBytes !== undefined && bytes.length !== expectedBytes) {
    throw new BrowserProtocolError('MESSAGE_INVALID');
  }
  return bytes;
}

function isCanonicalBase64Url(text: string, expectedBytes: number): boolean {
  try {
    decodeBase64Url(text, expectedBytes);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------
// Framing: a 4-byte little-endian length, then that many bytes of UTF-8 JSON

const utf8Encoder = new TextEncoder();
const strictUtf8Decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function utf8(text: string): Bytes {
  return utf8Encoder.encode(text);
}

/** One frame for `message`; throws FRAME_TOO_LARGE above MAX_FRAME_BYTES. */
export function encodeFrame(message: unknown): Bytes {
  const payload = utf8(JSON.stringify(message));
  if (payload.length === 0 || payload.length > MAX_FRAME_BYTES) {
    throw new BrowserProtocolError('FRAME_TOO_LARGE');
  }
  const frame = new Uint8Array(4 + payload.length);
  new DataView(frame.buffer).setUint32(0, payload.length, true);
  frame.set(payload, 4);
  return frame;
}

/**
 * Splits a byte stream into frames and parses each as JSON (not yet validated). A length above
 * MAX_FRAME_BYTES is rejected as soon as its 4 bytes arrive, before any buffer for the payload
 * exists. After the first error the decoder rejects everything; the connection must close.
 */
export class FrameDecoder {
  private readonly header = new Uint8Array(4);
  private headerFilled = 0;
  private payload: Bytes | null = null;
  private payloadFilled = 0;
  private failed = false;

  /** True while a frame has started but not ended (an EOF now cuts a frame). */
  public get midFrame(): boolean {
    return this.headerFilled > 0 || this.payload !== null;
  }

  public push(chunk: Uint8Array): unknown[] {
    if (this.failed) throw new BrowserProtocolError('FRAME_INVALID');
    try {
      return this.consume(chunk);
    } catch (error) {
      this.failed = true;
      this.payload = null;
      throw error;
    }
  }

  private consume(chunk: Uint8Array): unknown[] {
    const messages: unknown[] = [];
    let offset = 0;
    while (offset < chunk.length) {
      if (this.payload === null) {
        const take = Math.min(4 - this.headerFilled, chunk.length - offset);
        this.header.set(chunk.subarray(offset, offset + take), this.headerFilled);
        this.headerFilled += take;
        offset += take;
        if (this.headerFilled < 4) break;
        this.headerFilled = 0;
        const length = new DataView(this.header.buffer).getUint32(0, true);
        if (length > MAX_FRAME_BYTES) throw new BrowserProtocolError('FRAME_TOO_LARGE');
        if (length === 0) throw new BrowserProtocolError('FRAME_INVALID');
        this.payload = new Uint8Array(length);
        this.payloadFilled = 0;
      }
      const payload = this.payload;
      const take = Math.min(payload.length - this.payloadFilled, chunk.length - offset);
      payload.set(chunk.subarray(offset, offset + take), this.payloadFilled);
      this.payloadFilled += take;
      offset += take;
      if (this.payloadFilled === payload.length) {
        this.payload = null;
        messages.push(parseJson(payload));
      }
    }
    return messages;
  }
}

function parseJson(payload: Bytes): unknown {
  let text: string;
  try {
    text = strictUtf8Decoder.decode(payload);
  } catch {
    throw new BrowserProtocolError('FRAME_INVALID');
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new BrowserProtocolError('FRAME_INVALID');
  }
}

// ---------------------------------------------------------------------------------------------
// Messages

export const BROWSER_ERROR_CODES = [
  'LOCKED',
  'UNKNOWN_PAIRING',
  'PAUSED',
  'BUSY',
  'REJECTED',
  'TIMEOUT',
  'RATE_LIMITED',
  'PROTOCOL',
  'NOT_HTTPS',
  'INVALID_ORIGIN',
  'NO_RECENT_FIND',
  'NOT_FOUND',
  'TOO_LARGE',
] as const;
export type BrowserErrorCode = (typeof BROWSER_ERROR_CODES)[number];

const versionSchema = z.literal(BROWSER_PROTOCOL_VERSION);

function bytesSchema(byteLength: number) {
  return z
    .string()
    .length(base64UrlLength(byteLength))
    .refine((value) => isCanonicalBase64Url(value, byteLength));
}

const keySchema = bytesSchema(KEY_BYTES);
const nonceSchema = bytesSchema(NONCE_VALUE_BYTES);
const pairingIdSchema = bytesSchema(PAIRING_ID_BYTES);
const macSchema = bytesSchema(MAC_BYTES);
const errorCodeSchema = z.enum(BROWSER_ERROR_CODES);
const originInputSchema = z.string().min(1).max(MAX_ORIGIN_INPUT_LENGTH);

const pairCommitSchema = z
  .object({ v: versionSchema, t: z.literal('pair-commit'), h: bytesSchema(32) })
  .strict();
const pairAppSchema = z
  .object({
    v: versionSchema,
    t: z.literal('pair-app'),
    pairingId: pairingIdSchema,
    appPub: keySchema,
    nA: nonceSchema,
  })
  .strict();
const pairRevealSchema = z
  .object({ v: versionSchema, t: z.literal('pair-reveal'), extPub: keySchema, nE: nonceSchema })
  .strict();
/** Kryptris' answer to pair-reveal: it now shows the code (plaintext, not authenticated). */
const pairShownSchema = z.object({ v: versionSchema, t: z.literal('pair-shown') }).strict();
const pairConfirmSchema = z
  .object({ v: versionSchema, t: z.literal('pair-confirm'), mac: macSchema })
  .strict();
const appConfirmSchema = z
  .object({ v: versionSchema, t: z.literal('app-confirm'), mac: macSchema })
  .strict();
const helloSchema = z
  .object({ v: versionSchema, t: z.literal('hello'), pairingId: pairingIdSchema, nE: nonceSchema })
  .strict();
const helloOkSchema = z
  .object({ v: versionSchema, t: z.literal('hello-ok'), nA: nonceSchema })
  .strict();
const errorSchema = z
  .object({ v: versionSchema, t: z.literal('error'), code: errorCodeSchema })
  .strict();

const sealedBodySchemas = {
  find: z.object({ origin: originInputSchema }).strict(),
  get: z.object({ entryId: z.string().uuid(), origin: originInputSchema }).strict(),
  'find-result': z
    .object({
      matches: z
        .array(
          z
            .object({
              entryId: z.string().uuid(),
              title: z.string().max(200),
              username: z.string().max(200),
            })
            .strict(),
        )
        .max(MAX_FIND_MATCHES),
    })
    .strict(),
  'get-result': z
    .object({ username: z.string().max(2_000), password: z.string().max(4_096) })
    .strict(),
  refused: z.object({ code: errorCodeSchema }).strict(),
};

export type SealedBodies = {
  [T in keyof typeof sealedBodySchemas]: z.infer<(typeof sealedBodySchemas)[T]>;
};
export type SealedType = keyof SealedBodies;
export type ExtensionSealedType = 'find' | 'get';
export type AppSealedType = 'find-result' | 'get-result' | 'refused';
const EXTENSION_SEALED_TYPES: readonly ExtensionSealedType[] = ['find', 'get'];
const APP_SEALED_TYPES: readonly AppSealedType[] = ['find-result', 'get-result', 'refused'];

const ciphertextSchema = z
  .string()
  .min(base64UrlLength(GCM_TAG_BYTES))
  .max(base64UrlLength(MAX_SEALED_PLAINTEXT_BYTES + GCM_TAG_BYTES))
  .regex(/^[A-Za-z0-9_-]+$/u);
const counterSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

function sealedSchema<T extends SealedType>(type: T) {
  return z
    .object({ v: versionSchema, t: z.literal(type), n: counterSchema, ct: ciphertextSchema })
    .strict();
}

const sealedSchemas = {
  find: sealedSchema('find'),
  get: sealedSchema('get'),
  'find-result': sealedSchema('find-result'),
  'get-result': sealedSchema('get-result'),
  refused: sealedSchema('refused'),
};

const extensionMessageSchema = z.discriminatedUnion('t', [
  pairCommitSchema,
  pairRevealSchema,
  pairConfirmSchema,
  helloSchema,
  sealedSchemas.find,
  sealedSchemas.get,
]);
const appMessageSchema = z.discriminatedUnion('t', [
  pairAppSchema,
  pairShownSchema,
  appConfirmSchema,
  helloOkSchema,
  errorSchema,
  sealedSchemas['find-result'],
  sealedSchemas['get-result'],
  sealedSchemas.refused,
]);

export type PairCommitMessage = z.infer<typeof pairCommitSchema>;
export type PairAppMessage = z.infer<typeof pairAppSchema>;
export type PairRevealMessage = z.infer<typeof pairRevealSchema>;
export type PairShownMessage = z.infer<typeof pairShownSchema>;
export type PairConfirmMessage = z.infer<typeof pairConfirmSchema>;
export type AppConfirmMessage = z.infer<typeof appConfirmSchema>;
export type HelloMessage = z.infer<typeof helloSchema>;
export type HelloOkMessage = z.infer<typeof helloOkSchema>;
export type ErrorMessage = z.infer<typeof errorSchema>;
export interface SealedEnvelope<T extends SealedType = SealedType> {
  v: typeof BROWSER_PROTOCOL_VERSION;
  t: T;
  n: number;
  ct: string;
}
/** Everything the extension may send (validated in main). */
export type ExtensionMessage = z.infer<typeof extensionMessageSchema>;
/** Everything main may send (validated in the extension). */
export type AppMessage = z.infer<typeof appMessageSchema>;

/** Validates a message from the extension; throws MESSAGE_INVALID. */
export function parseExtensionMessage(value: unknown): ExtensionMessage {
  const parsed = extensionMessageSchema.safeParse(value);
  if (!parsed.success) throw new BrowserProtocolError('MESSAGE_INVALID');
  return parsed.data;
}

/** Validates a message from main; throws MESSAGE_INVALID. */
export function parseAppMessage(value: unknown): AppMessage {
  const parsed = appMessageSchema.safeParse(value);
  if (!parsed.success) throw new BrowserProtocolError('MESSAGE_INVALID');
  return parsed.data;
}

export function pairShownMessage(): PairShownMessage {
  return { v: BROWSER_PROTOCOL_VERSION, t: 'pair-shown' };
}

export function errorMessage(code: BrowserErrorCode): ErrorMessage {
  return { v: BROWSER_PROTOCOL_VERSION, t: 'error', code };
}

// ---------------------------------------------------------------------------------------------
// WebCrypto helpers

function subtle(): SubtleCrypto {
  return globalThis.crypto.subtle;
}

function randomBytes(length: number): Bytes {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

function concat(...parts: Uint8Array[]): Bytes {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

async function sha256(data: Bytes): Promise<Bytes> {
  return new Uint8Array(await subtle().digest('SHA-256', data));
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

async function generateX25519(): Promise<{ privateKey: CryptoKey; publicKey: Bytes }> {
  const pair = (await subtle().generateKey({ name: 'X25519' }, false, [
    'deriveBits',
  ])) as CryptoKeyPair;
  return {
    privateKey: pair.privateKey,
    publicKey: new Uint8Array(await subtle().exportKey('raw', pair.publicKey)),
  };
}

/** X25519 with a peer's raw public key; an all-zero result (low-order point) is KEY_INVALID. */
async function x25519(privateKey: CryptoKey, peerPublicKey: Bytes): Promise<Bytes> {
  let shared: Bytes;
  try {
    const peer = await subtle().importKey('raw', peerPublicKey, { name: 'X25519' }, false, []);
    shared = new Uint8Array(
      await subtle().deriveBits({ name: 'X25519', public: peer }, privateKey, KEY_BYTES * 8),
    );
  } catch {
    throw new BrowserProtocolError('KEY_INVALID');
  }
  if (shared.every((value) => value === 0)) throw new BrowserProtocolError('KEY_INVALID');
  return shared;
}

/** The stored pairing secret S as a non-extractable HKDF key (main keeps S as bytes). */
export async function importPairingSecret(secret: Uint8Array): Promise<CryptoKey> {
  if (secret.length !== PAIRING_SECRET_BYTES) throw new BrowserProtocolError('KEY_INVALID');
  const copy = new Uint8Array(secret);
  try {
    return await subtle().importKey('raw', copy, 'HKDF', false, ['deriveBits']);
  } finally {
    copy.fill(0);
  }
}

async function hkdf(secret: CryptoKey, salt: Bytes, info: string, bytes: number): Promise<Bytes> {
  return new Uint8Array(
    await subtle().deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt, info: utf8(info) },
      secret,
      bytes * 8,
    ),
  );
}

async function importHmacKey(key: Bytes): Promise<CryptoKey> {
  try {
    return await subtle().importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, [
      'sign',
      'verify',
    ]);
  } finally {
    key.fill(0);
  }
}

async function importAesKey(key: Bytes, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  return subtle().importKey('raw', key, 'AES-GCM', false, [usage]);
}

// ---------------------------------------------------------------------------------------------
// Pairing (commit-reveal with a code typed into the extension, ADR 0012)

/** The 6-digit code: SHA-256('kryptris-pair-v1' || extPub || appPub || nE || nA), first 8 bytes. */
export async function derivePairingCode(
  extPub: Bytes,
  appPub: Bytes,
  nE: Bytes,
  nA: Bytes,
): Promise<string> {
  const digest = await sha256(concat(utf8(CODE_LABEL), extPub, appPub, nE, nA));
  const view = new DataView(digest.buffer);
  const value = (BigInt(view.getUint32(0)) << 32n) | BigInt(view.getUint32(4));
  return (value % 1_000_000n).toString().padStart(6, '0');
}

interface PairingValues {
  h: Bytes;
  pairingId: Bytes;
  appPub: Bytes;
  nA: Bytes;
  extPub: Bytes;
  nE: Bytes;
}

/** S, K_pair as an HMAC key, the transcript T and the code of one pairing. */
async function pairingKeys(
  privateKey: CryptoKey,
  peerPublicKey: Bytes,
  values: PairingValues,
): Promise<{ secret: Bytes; confirmKey: CryptoKey; transcript: Bytes; code: string }> {
  const secret = await x25519(privateKey, peerPublicKey);
  const secretKey = await importPairingSecret(secret);
  const confirmKey = await importHmacKey(
    await hkdf(secretKey, concat(values.nE, values.nA), PAIR_INFO, 32),
  );
  const transcript = concat(
    utf8(TRANSCRIPT_LABEL),
    values.h,
    values.pairingId,
    values.appPub,
    values.nA,
    values.extPub,
    values.nE,
  );
  const code = await derivePairingCode(values.extPub, values.appPub, values.nE, values.nA);
  return { secret, confirmKey, transcript, code };
}

async function confirmationMac(key: CryptoKey, label: string, transcript: Bytes): Promise<string> {
  const mac = await subtle().sign('HMAC', key, concat(utf8(label), transcript));
  return encodeBase64Url(new Uint8Array(mac));
}

async function verifyConfirmationMac(
  key: CryptoKey,
  label: string,
  transcript: Bytes,
  mac: string,
): Promise<boolean> {
  return subtle().verify(
    'HMAC',
    key,
    decodeBase64Url(mac, MAC_BYTES),
    concat(utf8(label), transcript),
  );
}

/** What the extension keeps after a pairing: the ID and S as a non-extractable HKDF key. */
export interface ExtensionPairingResult {
  pairingId: string;
  secret: CryptoKey;
}

/** What main keeps after a pairing: the ID and S (32 bytes) for the protected metadata. */
export interface AppPairingResult {
  pairingId: string;
  secret: Bytes;
}

/**
 * The extension's side of one pairing. Every step may run once and in order; a failed step
 * other than a mistyped code ends the pairing.
 */
export class ExtensionPairing {
  private state: 'committed' | 'revealed' | 'confirmed' | 'busy' | 'done' | 'failed' = 'committed';
  private keys: { secret: Bytes; confirmKey: CryptoKey; transcript: Bytes; code: string } | null =
    null;
  private pairingId: Bytes | null = null;

  private constructor(
    private readonly privateKey: CryptoKey,
    private readonly extPub: Bytes,
    private readonly nE: Bytes,
    private readonly h: Bytes,
  ) {}

  public static async start(): Promise<ExtensionPairing> {
    const { privateKey, publicKey } = await generateX25519();
    const nE = randomBytes(NONCE_VALUE_BYTES);
    return new ExtensionPairing(privateKey, publicKey, nE, await sha256(concat(publicKey, nE)));
  }

  public commitMessage(): PairCommitMessage {
    return { v: BROWSER_PROTOCOL_VERSION, t: 'pair-commit', h: encodeBase64Url(this.h) };
  }

  /** Step 2 → 3: takes Kryptris' values and reveals the committed ones. */
  public async receiveApp(message: PairAppMessage): Promise<PairRevealMessage> {
    this.begin('committed');
    try {
      const pairingId = decodeBase64Url(message.pairingId, PAIRING_ID_BYTES);
      const appPub = decodeBase64Url(message.appPub, KEY_BYTES);
      const nA = decodeBase64Url(message.nA, NONCE_VALUE_BYTES);
      this.keys = await pairingKeys(this.privateKey, appPub, {
        h: this.h,
        pairingId,
        appPub,
        nA,
        extPub: this.extPub,
        nE: this.nE,
      });
      this.pairingId = pairingId;
      this.state = 'revealed';
    } catch (error) {
      this.fail();
      throw error;
    }
    return {
      v: BROWSER_PROTOCOL_VERSION,
      t: 'pair-reveal',
      extPub: encodeBase64Url(this.extPub),
      nE: encodeBase64Url(this.nE),
    };
  }

  /**
   * Step 5: the code the user typed from the Kryptris dialog. A mismatch throws CODE_MISMATCH and
   * allows another try; the code is no secret, so retrying gives an attacker nothing.
   */
  public async confirm(typedCode: string): Promise<PairConfirmMessage> {
    this.expect('revealed');
    const keys = this.requireKeys();
    if (typedCode.replace(/\s+/gu, '') !== keys.code) {
      throw new BrowserProtocolError('CODE_MISMATCH');
    }
    this.state = 'busy';
    try {
      const mac = await confirmationMac(keys.confirmKey, EXT_CONFIRM_LABEL, keys.transcript);
      this.state = 'confirmed';
      return { v: BROWSER_PROTOCOL_VERSION, t: 'pair-confirm', mac };
    } catch (error) {
      this.fail();
      throw error;
    }
  }

  /** Step 6: Kryptris' confirmation; only then the pairing may be stored. */
  public async finish(message: AppConfirmMessage): Promise<ExtensionPairingResult> {
    this.begin('confirmed');
    const keys = this.requireKeys();
    const pairingId = this.pairingId;
    if (pairingId === null) throw new BrowserProtocolError('STATE');
    try {
      const valid = await verifyConfirmationMac(
        keys.confirmKey,
        APP_CONFIRM_LABEL,
        keys.transcript,
        message.mac,
      );
      if (!valid) throw new BrowserProtocolError('CONFIRM_MISMATCH');
      const secret = await importPairingSecret(keys.secret);
      this.state = 'done';
      return { pairingId: encodeBase64Url(pairingId), secret };
    } catch (error) {
      this.fail();
      throw error;
    } finally {
      keys.secret.fill(0);
    }
  }

  public dispose(): void {
    if (this.state !== 'done') this.fail();
  }

  private requireKeys(): { secret: Bytes; confirmKey: CryptoKey; transcript: Bytes; code: string } {
    if (this.keys === null) throw new BrowserProtocolError('STATE');
    return this.keys;
  }

  private expect(state: ExtensionPairing['state']): void {
    if (this.state !== state) throw new BrowserProtocolError('STATE');
  }

  /** Enters a step; a second call while it awaits WebCrypto (a double click) gets STATE. */
  private begin(state: ExtensionPairing['state']): void {
    this.expect(state);
    this.state = 'busy';
  }

  private fail(): void {
    this.state = 'failed';
    this.keys?.secret.fill(0);
    this.keys = null;
  }
}

/**
 * Kryptris' side of one pairing. The caller shows `code` after `receiveReveal` and calls
 * `complete` only after the user clicked "Verbinden" and `receiveConfirm` succeeded.
 */
export class AppPairing {
  private state: 'started' | 'revealed' | 'confirmed' | 'busy' | 'done' | 'failed' = 'started';
  private keys: { secret: Bytes; confirmKey: CryptoKey; transcript: Bytes; code: string } | null =
    null;

  private constructor(
    private readonly privateKey: CryptoKey,
    private readonly appPub: Bytes,
    private readonly nA: Bytes,
    private readonly pairingId: Bytes,
    private readonly h: Bytes,
  ) {}

  /** Step 1 → 2: takes the extension's commitment and creates this side's values. */
  public static async start(message: PairCommitMessage): Promise<AppPairing> {
    const h = decodeBase64Url(message.h, 32);
    const { privateKey, publicKey } = await generateX25519();
    return new AppPairing(
      privateKey,
      publicKey,
      randomBytes(NONCE_VALUE_BYTES),
      randomBytes(PAIRING_ID_BYTES),
      h,
    );
  }

  public appMessage(): PairAppMessage {
    return {
      v: BROWSER_PROTOCOL_VERSION,
      t: 'pair-app',
      pairingId: encodeBase64Url(this.pairingId),
      appPub: encodeBase64Url(this.appPub),
      nA: encodeBase64Url(this.nA),
    };
  }

  /** Step 3: checks the reveal against the commitment and returns the code to show. */
  public async receiveReveal(message: PairRevealMessage): Promise<string> {
    this.begin('started');
    try {
      const extPub = decodeBase64Url(message.extPub, KEY_BYTES);
      const nE = decodeBase64Url(message.nE, NONCE_VALUE_BYTES);
      if (!sameBytes(await sha256(concat(extPub, nE)), this.h)) {
        throw new BrowserProtocolError('COMMIT_MISMATCH');
      }
      this.keys = await pairingKeys(this.privateKey, extPub, {
        h: this.h,
        pairingId: this.pairingId,
        appPub: this.appPub,
        nA: this.nA,
        extPub,
        nE,
      });
      this.state = 'revealed';
      return this.keys.code;
    } catch (error) {
      this.fail();
      throw error;
    }
  }

  /** Step 5: the extension's key confirmation. */
  public async receiveConfirm(message: PairConfirmMessage): Promise<void> {
    this.begin('revealed');
    const keys = this.requireKeys();
    try {
      const valid = await verifyConfirmationMac(
        keys.confirmKey,
        EXT_CONFIRM_LABEL,
        keys.transcript,
        message.mac,
      );
      if (!valid) throw new BrowserProtocolError('CONFIRM_MISMATCH');
      this.state = 'confirmed';
    } catch (error) {
      this.fail();
      throw error;
    }
  }

  /** Step 6, after the user's "Verbinden": the reply and S, which the caller now owns. */
  public async complete(): Promise<{ message: AppConfirmMessage; result: AppPairingResult }> {
    this.begin('confirmed');
    const keys = this.requireKeys();
    let mac: string;
    try {
      mac = await confirmationMac(keys.confirmKey, APP_CONFIRM_LABEL, keys.transcript);
    } catch (error) {
      this.fail();
      throw error;
    }
    this.state = 'done';
    this.keys = null;
    return {
      message: { v: BROWSER_PROTOCOL_VERSION, t: 'app-confirm', mac },
      result: { pairingId: encodeBase64Url(this.pairingId), secret: keys.secret },
    };
  }

  public dispose(): void {
    if (this.state !== 'done') this.fail();
  }

  private requireKeys(): { secret: Bytes; confirmKey: CryptoKey; transcript: Bytes; code: string } {
    if (this.keys === null) throw new BrowserProtocolError('STATE');
    return this.keys;
  }

  private begin(state: AppPairing['state']): void {
    if (this.state !== state) throw new BrowserProtocolError('STATE');
    this.state = 'busy';
  }

  private fail(): void {
    this.state = 'failed';
    this.keys?.secret.fill(0);
    this.keys = null;
  }
}

// ---------------------------------------------------------------------------------------------
// Session: hello / hello-ok, then AES-256-GCM envelopes with per-direction counters

/**
 * The 12-byte nonce: byte 0 the direction (0x01 extension → Kryptris, 0x02 Kryptris →
 * extension), bytes 1–3 zero, bytes 4–11 the counter as an unsigned 64-bit big-endian integer.
 */
export function sessionNonce(direction: number, counter: number): Bytes {
  const nonce = new Uint8Array(12);
  const view = new DataView(nonce.buffer);
  nonce[0] = direction;
  view.setUint32(4, Math.floor(counter / 2 ** 32));
  view.setUint32(8, counter >>> 0);
  return nonce;
}

/**
 * One session over one connection. Envelopes leave `seal` in counter order; `open` runs one
 * envelope at a time and accepts only the next counter. Any failed `open` closes the session for
 * good, and after `close()` neither a pending `seal` nor a pending `open` returns a result.
 */
export class SessionCipher<Send extends SealedType, Receive extends SealedType> {
  private sendCounter = 0;
  private receiveCounter = 0;
  private isClosed = false;
  private sendQueue: Promise<unknown> = Promise.resolve();
  private receiveQueue: Promise<unknown> = Promise.resolve();

  public constructor(
    private readonly pairingId: Bytes,
    private readonly sendKey: CryptoKey,
    private readonly receiveKey: CryptoKey,
    private readonly sendDirection: number,
    private readonly receiveDirection: number,
    private readonly sendTypes: readonly SealedType[],
    private readonly receiveTypes: readonly SealedType[],
  ) {}

  public get closed(): boolean {
    return this.isClosed;
  }

  public close(): void {
    this.isClosed = true;
  }

  /**
   * Seals one message. A body that fails its schema or exceeds MAX_SEALED_PLAINTEXT_BYTES throws
   * without using a counter, so the caller can answer with a smaller message instead.
   */
  public seal<T extends Send>(type: T, body: SealedBodies[T]): Promise<SealedEnvelope<T>> {
    if (this.isClosed) return Promise.reject(new BrowserProtocolError('SESSION_CLOSED'));
    if (!this.sendTypes.includes(type)) {
      return Promise.reject(new BrowserProtocolError('MESSAGE_INVALID'));
    }
    const parsed = sealedBodySchemas[type].safeParse(body);
    if (!parsed.success) return Promise.reject(new BrowserProtocolError('MESSAGE_INVALID'));
    const plaintext = utf8(JSON.stringify(parsed.data));
    if (plaintext.length > MAX_SEALED_PLAINTEXT_BYTES) {
      return Promise.reject(new BrowserProtocolError('TOO_LARGE'));
    }
    if (this.sendCounter > Number.MAX_SAFE_INTEGER) {
      this.close();
      return Promise.reject(new BrowserProtocolError('SESSION_CLOSED'));
    }
    const counter = this.sendCounter;
    this.sendCounter += 1;
    const sealed = this.sendQueue.then(async () => {
      if (this.isClosed) throw new BrowserProtocolError('SESSION_CLOSED');
      const ciphertext = await subtle().encrypt(
        {
          name: 'AES-GCM',
          iv: sessionNonce(this.sendDirection, counter),
          additionalData: concat(this.pairingId, utf8(type)),
          tagLength: GCM_TAG_BYTES * 8,
        },
        this.sendKey,
        plaintext,
      );
      if (this.isClosed) throw new BrowserProtocolError('SESSION_CLOSED');
      return {
        v: BROWSER_PROTOCOL_VERSION,
        t: type,
        n: counter,
        ct: encodeBase64Url(new Uint8Array(ciphertext)),
      } satisfies SealedEnvelope<T>;
    });
    this.sendQueue = sealed.catch(() => undefined);
    return sealed;
  }

  /**
   * Opens the next envelope: REPLAY for an old counter, GAP for a skipped one, BAD_TAG. Calls are
   * queued, so an envelope is only looked at after every earlier one has opened successfully.
   */
  public open(message: SealedEnvelope): Promise<OpenedMessage<Receive>> {
    const opened = this.receiveQueue.then(() => this.openNext(message));
    this.receiveQueue = opened.catch(() => undefined);
    return opened;
  }

  private async openNext(message: SealedEnvelope): Promise<OpenedMessage<Receive>> {
    if (this.isClosed) throw new BrowserProtocolError('SESSION_CLOSED');
    try {
      if (!this.receiveTypes.includes(message.t)) {
        throw new BrowserProtocolError('MESSAGE_INVALID');
      }
      if (!sealedSchemas[message.t].safeParse(message).success) {
        throw new BrowserProtocolError('MESSAGE_INVALID');
      }
      if (message.n < this.receiveCounter) throw new BrowserProtocolError('REPLAY');
      if (message.n > this.receiveCounter) throw new BrowserProtocolError('GAP');
      this.receiveCounter += 1;
      const ciphertext = decodeBase64Url(message.ct);
      let plaintext: ArrayBuffer;
      try {
        plaintext = await subtle().decrypt(
          {
            name: 'AES-GCM',
            iv: sessionNonce(this.receiveDirection, message.n),
            additionalData: concat(this.pairingId, utf8(message.t)),
            tagLength: GCM_TAG_BYTES * 8,
          },
          this.receiveKey,
          ciphertext,
        );
      } catch {
        throw new BrowserProtocolError('BAD_TAG');
      }
      let json: unknown;
      try {
        json = JSON.parse(strictUtf8Decoder.decode(plaintext)) as unknown;
      } catch {
        throw new BrowserProtocolError('MESSAGE_INVALID');
      }
      const body = sealedBodySchemas[message.t].safeParse(json);
      if (!body.success) throw new BrowserProtocolError('MESSAGE_INVALID');
      // close() may have run while the envelope was being decrypted (lock, pause).
      if (this.isClosed) throw new BrowserProtocolError('SESSION_CLOSED');
      return { t: message.t, body: body.data } as OpenedMessage<Receive>;
    } catch (error) {
      this.close();
      throw error;
    }
  }
}

export type OpenedMessage<T extends SealedType> = {
  [K in T]: { t: K; body: SealedBodies[K] };
}[T];
export type ExtensionSession = SessionCipher<ExtensionSealedType, AppSealedType>;
export type AppSession = SessionCipher<AppSealedType, ExtensionSealedType>;

async function sessionKeys(
  secret: CryptoKey,
  nE: Bytes,
  nA: Bytes,
): Promise<{ extToApp: Bytes; appToExt: Bytes }> {
  const okm = await hkdf(secret, concat(nE, nA), SESSION_INFO, 64);
  return { extToApp: okm.slice(0, 32), appToExt: okm.slice(32, 64) };
}

/**
 * The extension opens a session: send `hello`, then pass Kryptris' `hello-ok` to `accept`.
 * `accept` works once: a second session from the same `nE` and a repeated `nA` would reuse the
 * AES-GCM keys and nonces of the first.
 */
export function startExtensionSession(
  pairingId: string,
  secret: CryptoKey,
): { hello: HelloMessage; accept(message: HelloOkMessage): Promise<ExtensionSession> } {
  const pairingIdBytes = decodeBase64Url(pairingId, PAIRING_ID_BYTES);
  const nE = randomBytes(NONCE_VALUE_BYTES);
  let accepted = false;
  return {
    hello: {
      v: BROWSER_PROTOCOL_VERSION,
      t: 'hello',
      pairingId,
      nE: encodeBase64Url(nE),
    },
    accept: async (message) => {
      if (accepted) throw new BrowserProtocolError('STATE');
      accepted = true;
      let keys: { extToApp: Bytes; appToExt: Bytes };
      try {
        keys = await sessionKeys(secret, nE, decodeBase64Url(message.nA, NONCE_VALUE_BYTES));
      } finally {
        nE.fill(0);
      }
      try {
        return new SessionCipher<ExtensionSealedType, AppSealedType>(
          pairingIdBytes,
          await importAesKey(keys.extToApp, 'encrypt'),
          await importAesKey(keys.appToExt, 'decrypt'),
          DIRECTION_EXT_TO_APP,
          DIRECTION_APP_TO_EXT,
          EXTENSION_SEALED_TYPES,
          APP_SEALED_TYPES,
        );
      } finally {
        keys.extToApp.fill(0);
        keys.appToExt.fill(0);
      }
    },
  };
}

/** Kryptris answers a `hello` for a known pairing with `hello-ok` and the new session. */
export async function acceptAppSession(
  message: HelloMessage,
  secret: CryptoKey,
): Promise<{ helloOk: HelloOkMessage; session: AppSession }> {
  const pairingIdBytes = decodeBase64Url(message.pairingId, PAIRING_ID_BYTES);
  const nA = randomBytes(NONCE_VALUE_BYTES);
  const keys = await sessionKeys(secret, decodeBase64Url(message.nE, NONCE_VALUE_BYTES), nA);
  try {
    const session = new SessionCipher<AppSealedType, ExtensionSealedType>(
      pairingIdBytes,
      await importAesKey(keys.appToExt, 'encrypt'),
      await importAesKey(keys.extToApp, 'decrypt'),
      DIRECTION_APP_TO_EXT,
      DIRECTION_EXT_TO_APP,
      APP_SEALED_TYPES,
      EXTENSION_SEALED_TYPES,
    );
    return {
      helloOk: { v: BROWSER_PROTOCOL_VERSION, t: 'hello-ok', nA: encodeBase64Url(nA) },
      session,
    };
  } finally {
    keys.extToApp.fill(0);
    keys.appToExt.fill(0);
  }
}

// ---------------------------------------------------------------------------------------------
// Exact-origin rule: https only, scheme + host + port, no subdomain or registrable-domain match

export type OriginRejection =
  'invalid' | 'not-https' | 'unsupported-scheme' | 'userinfo' | 'opaque';
export type OriginResult =
  { ok: true; origin: string; host: string } | { ok: false; reason: OriginRejection };

const SCHEME_PATTERN = /^([a-z][a-z\d+.-]*):/iu;
const HOST_WITH_PORT_PATTERN = /^[^/?#@:\\]+:\d+(?:[/?#]|$)/u;

/**
 * Normalises the website of an entry: a missing scheme means https (`example.com/login`,
 * `localhost:8443`); path, query and fragment are ignored.
 */
export function normalizeEntryOrigin(input: string): OriginResult {
  const trimmed = input.trim();
  const hasScheme = SCHEME_PATTERN.test(trimmed) && !HOST_WITH_PORT_PATTERN.test(trimmed);
  return normalizeOrigin(trimmed, hasScheme ? trimmed : `https://${trimmed}`);
}

/**
 * Normalises the origin the extension reports for the tab (`location.origin` or the origin of
 * `tab.url`): an explicit scheme and nothing after the host and port. `null` is opaque.
 */
export function normalizeRequestOrigin(input: string): OriginResult {
  const trimmed = input.trim();
  if (trimmed === 'null') return { ok: false, reason: 'opaque' };
  if (!SCHEME_PATTERN.test(trimmed)) return { ok: false, reason: 'invalid' };
  const result = normalizeOrigin(trimmed, trimmed);
  if (!result.ok) return result;
  const parsed = new URL(trimmed);
  if (parsed.pathname !== '/' || parsed.search !== '' || parsed.hash !== '') {
    return { ok: false, reason: 'invalid' };
  }
  return result;
}

/** True only for the exact same https origin; every rejection on either side is false. */
export function originsMatch(entryWebsite: string, requestOrigin: string): boolean {
  const entry = normalizeEntryOrigin(entryWebsite);
  const request = normalizeRequestOrigin(requestOrigin);
  return entry.ok && request.ok && entry.origin === request.origin;
}

function normalizeOrigin(original: string, candidate: string): OriginResult {
  if (original.length === 0 || original.length > MAX_ORIGIN_INPUT_LENGTH) {
    return { ok: false, reason: 'invalid' };
  }
  if (/\s/u.test(original)) return { ok: false, reason: 'invalid' };
  if (original === 'null') return { ok: false, reason: 'opaque' };
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (parsed.protocol === 'http:') return { ok: false, reason: 'not-https' };
  if (parsed.protocol !== 'https:') return { ok: false, reason: 'unsupported-scheme' };
  // Any "@" in the authority, even with empty user info, hides the real host from a reader.
  const scheme = SCHEME_PATTERN.exec(candidate)?.[0] ?? '';
  const authority = candidate
    .slice(scheme.length)
    .replace(/^[/\\]*/u, '')
    .split(/[/?#\\]/u)[0];
  if (parsed.username !== '' || parsed.password !== '' || (authority ?? '').includes('@')) {
    return { ok: false, reason: 'userinfo' };
  }
  let hostname = parsed.hostname;
  if (hostname.endsWith('.')) hostname = hostname.slice(0, -1);
  if (
    hostname.length === 0 ||
    hostname.startsWith('.') ||
    hostname.endsWith('.') ||
    hostname.includes('..')
  ) {
    return { ok: false, reason: 'invalid' };
  }
  const host = parsed.port === '' ? hostname : `${hostname}:${parsed.port}`;
  return { ok: true, origin: `https://${host}`, host };
}
