import type { IpcErrorObject, VaultaErrorCode } from '../shared/errors';
import { messages, type Messages } from '../shared/i18n';
import {
  createDefaultEntryLifecycleMetadata,
  type CustomField,
  type EntryInput,
  type EntryTemplate,
  type EntryType,
  type UnusableAttachmentItem,
  type VaultEntry,
  WINDOWS_HELLO_MAX_ATTEMPTS,
  WINDOWS_HELLO_VALIDITY_DAYS,
  type WindowsHelloStatus,
} from '../shared/models';
import type { Notify } from './types';

/** The avatar colour pair (0–7) of a title: the same title always gets the same pair. */
export const avatarHue = (title: string): number => {
  let hash = 0;
  for (const character of title) hash = (hash * 31 + (character.codePointAt(0) ?? 0)) >>> 0;
  return hash % 8;
};

/** The letter an avatar shows: the first character of the title. */
export const avatarLetter = (title: string): string =>
  ([...title.trim()][0] ?? '?').toLocaleUpperCase('de-DE');

/** Date and time, and sizes, in the current language (src/shared/i18n/format.ts). */
export { formatBytes, formatDateTime as formatDate } from '../shared/i18n/format';

/** What the renderer shows of a failure: a message and, where main gives one, an action. */
export interface ErrorDetail {
  message: string;
  action: string | null;
  code: VaultaErrorCode | null;
}

const isIpcErrorObject = (error: unknown): error is IpcErrorObject => {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as Partial<Record<keyof IpcErrorObject, unknown>>;
  return (
    candidate.name === 'KryptrisError' &&
    typeof candidate.code === 'string' &&
    typeof candidate.message === 'string' &&
    candidate.message.trim() !== '' &&
    (candidate.action === null || typeof candidate.action === 'string')
  );
};

type SecurityKeyFailure = keyof Messages['errors']['securityKey'];

// A security-key prompt fails with a DOMException, or with an @simplewebauthn WebAuthnError that
// keeps the DOMException's name and adds a code. Both carry English texts of the engine.
const SECURITY_KEY_ERRORS_BY_NAME: Record<string, SecurityKeyFailure> = {
  NotAllowedError: 'notAllowed',
  AbortError: 'aborted',
  InvalidStateError: 'alreadyRegistered',
  SecurityError: 'rejected',
  NotSupportedError: 'notSupported',
  ConstraintError: 'notSupported',
};

const SECURITY_KEY_ERRORS_BY_CODE: Record<string, SecurityKeyFailure> = {
  ERROR_CEREMONY_ABORTED: 'aborted',
  ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED: 'alreadyRegistered',
  ERROR_AUTHENTICATOR_GENERAL_ERROR: 'failed',
  ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT: 'notSupported',
  ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT: 'notSupported',
  ERROR_AUTO_REGISTER_USER_VERIFICATION_FAILURE: 'notSupported',
  ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG: 'notSupported',
};

const securityKeyFailure = (error: unknown): SecurityKeyFailure | undefined => {
  if (typeof error !== 'object' || error === null) return undefined;
  const { name, code } = error as { name?: unknown; code?: unknown };
  if (typeof code === 'string' && Object.hasOwn(SECURITY_KEY_ERRORS_BY_CODE, code)) {
    return SECURITY_KEY_ERRORS_BY_CODE[code];
  }
  if (typeof name === 'string' && Object.hasOwn(SECURITY_KEY_ERRORS_BY_NAME, name)) {
    return SECURITY_KEY_ERRORS_BY_NAME[name];
  }
  return undefined;
};

/**
 * The only way the renderer reads a failure for display. Main's texts are in the current language
 * and shown as they are; a security-key failure gets a catalogue text by its name; any other error
 * (a library or browser text, often English) gets `fallback`, or else a generic text.
 */
export const describeError = (error: unknown, fallback?: string): ErrorDetail => {
  if (isIpcErrorObject(error)) {
    return { message: error.message, action: error.action, code: error.code };
  }
  const securityKey = securityKeyFailure(error);
  if (securityKey !== undefined) {
    const text = messages().errors.securityKey[securityKey];
    return { message: text.message, action: 'action' in text ? text.action : null, code: null };
  }
  return { message: fallback ?? messages().errors.generic, action: null, code: null };
};

/** Starts a call nobody waits for. Its failure becomes an error toast instead of vanishing. */
export const runDetached = (
  call: () => Promise<unknown>,
  notify: Notify,
  failureTitle: string,
): void => {
  void new Promise((resolve) => resolve(call())).catch((error: unknown) =>
    notify('error', failureTitle, describeError(error)),
  );
};

/** The refresh after a write that succeeded. Its failure only warns: the write is done. */
export const refreshAfterWrite = async (
  refresh: () => Promise<unknown>,
  notify: Notify,
): Promise<void> => {
  try {
    await refresh();
  } catch (error: unknown) {
    notify('warning', messages().app.refreshFailed, describeError(error));
  }
};

export const lockNow = (notify: Notify): void =>
  runDetached(() => window.vaulta.system.lock(), notify, messages().app.lockFailed);

const customField = (order: number): CustomField => ({
  id: crypto.randomUUID(),
  label: '',
  type: 'text',
  value: '',
  secret: false,
  searchable: true,
  order,
});

export const newCustomField = customField;

export const createEmptyEntry = (type: EntryType): EntryInput => {
  const common = {
    title: '',
    folderId: null,
    tags: [] as string[],
    favorite: false,
    note: '',
    customFields: [] as CustomField[],
    lifecycle: createDefaultEntryLifecycleMetadata(),
  };

  switch (type) {
    case 'credential':
      return {
        ...common,
        data: {
          type,
          value: { username: '', password: '', websites: [], appNames: [] },
        },
      };
    case 'secure-note':
      return { ...common, data: { type, value: { markdown: '' } } };
    case 'credit-card':
      return {
        ...common,
        data: {
          type,
          value: {
            cardName: '',
            cardholder: '',
            number: '',
            expiryMonth: 1,
            expiryYear: new Date().getFullYear(),
            cvc: '',
            pin: '',
            issuer: '',
            cardType: '',
            billingAddress: '',
            servicePhone: '',
            website: '',
          },
        },
      };
    case 'identity':
      return {
        ...common,
        data: {
          type,
          value: {
            salutation: '',
            firstName: '',
            middleName: '',
            lastName: '',
            birthDate: '',
            emails: [],
            phones: [],
            addresses: [],
            idNumber: '',
            passportNumber: '',
            taxNumber: '',
          },
        },
      };
    case 'wifi':
      return {
        ...common,
        data: {
          type,
          value: {
            ssid: '',
            password: '',
            security: 'WPA3',
            hidden: false,
            routerAddress: '',
            routerUsername: '',
          },
        },
      };
    case 'software-license':
      return {
        ...common,
        data: {
          type,
          value: {
            product: '',
            manufacturer: '',
            version: '',
            licenseKey: '',
            licensedTo: '',
            purchaseDate: '',
            activationDate: '',
            expiryDate: '',
            orderNumber: '',
            downloadUrl: '',
            purchasePrice: '',
          },
        },
      };
    case 'ssh-key':
      return {
        ...common,
        data: {
          type,
          value: {
            host: '',
            port: 22,
            username: '',
            keyType: 'Ed25519',
            fingerprint: '',
            publicKey: '',
            privateKey: '',
            passphrase: '',
          },
        },
      };
    case 'file':
      return { ...common, data: { type, value: { description: '' } } };
    case 'custom':
      return { ...common, data: { type, value: { description: '' } } };
  }
};

export const createEntryFromTemplate = (template: EntryTemplate): EntryInput => {
  const entry = createEmptyEntry(template.entryType);
  entry.title = template.name;
  entry.customFields = template.fields.map((field, order) => {
    const secret = field.secret || field.type === 'secret';
    return {
      id: crypto.randomUUID(),
      label: field.label,
      type: field.type,
      value: field.defaultValue,
      secret,
      searchable: !secret,
      order,
    };
  });
  return entry;
};

export const toEntryInput = (entry: VaultEntry): EntryInput => ({
  id: entry.id,
  title: entry.title,
  folderId: entry.folderId,
  tags: [...entry.tags],
  favorite: entry.favorite,
  note: entry.note,
  customFields: entry.customFields.map((field) => ({ ...field })),
  data: structuredClone(entry.data),
  lifecycle: { ...entry.lifecycle },
});

/** An attachment a manual backup cannot read; entry title and file name only for the open vault. */
export function describeUnusableAttachment(item: UnusableAttachmentItem): string {
  const damaged = item.kind === 'damaged';
  const text = messages().unusableAttachment;
  if (item.entryTitle === null) return text.inVault(item.vaultName, damaged);
  return text.inEntry(item.fileName, item.entryTitle, item.vaultName, damaged);
}

/**
 * Why Windows Hello cannot unlock right now (ADR 0011), or null while it can. The same reasons as
 * main's refusals, so the lock screen says it before a prompt would count an attempt.
 */
export function windowsHelloUnavailable(status: WindowsHelloStatus): string | null {
  const text = messages().windowsHello;
  switch (status.paused) {
    case 'too-many-attempts':
      return text.tooManyAttempts(WINDOWS_HELLO_MAX_ATTEMPTS);
    case 'expired':
      return text.expired(WINDOWS_HELLO_VALIDITY_DAYS);
    case 'remote-session':
      return text.remoteSession;
    case 'none':
      return status.supported ? null : text.unavailable;
  }
}
