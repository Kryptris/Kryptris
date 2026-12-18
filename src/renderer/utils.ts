import type { IpcErrorObject, VaultaErrorCode } from '../shared/errors';
import {
  createDefaultEntryLifecycleMetadata,
  type CustomField,
  type CustomFieldType,
  type EntryInput,
  type EntryTemplate,
  type EntryType,
  type SecuritySeverity,
  type UnusableAttachmentItem,
  type VaultEntry,
  type WindowsHelloStatus,
} from '../shared/models';
import type { Notify } from './types';

/** Glossary labels of the four security states, for rows, filters and status badges. */
export const SECURITY_STATE_LABELS: Record<SecuritySeverity, string> = {
  good: 'Sicher',
  info: 'Hinweis',
  warning: 'Warnung',
  critical: 'Kritisch',
};

/** The avatar colour pair (0–7) of a title: the same title always gets the same pair. */
export const avatarHue = (title: string): number => {
  let hash = 0;
  for (const character of title) hash = (hash * 31 + (character.codePointAt(0) ?? 0)) >>> 0;
  return hash % 8;
};

/** The letter an avatar shows: the first character of the title. */
export const avatarLetter = (title: string): string =>
  ([...title.trim()][0] ?? '?').toLocaleUpperCase('de-DE');

/** German labels of the custom field types, in the order the type pickers offer them. */
export const CUSTOM_FIELD_TYPE_LABELS: Record<CustomFieldType, string> = {
  text: 'Text',
  secret: 'Geheimnis',
  url: 'URL',
  number: 'Zahl',
  date: 'Datum',
  boolean: 'Ein/Aus',
};

export const formatDate = (value: string): string =>
  new Intl.DateTimeFormat('de-DE', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));

export const formatBytes = (bytes: number): string =>
  new Intl.NumberFormat('de-DE', {
    style: 'unit',
    unit: bytes >= 1024 * 1024 ? 'megabyte' : 'kilobyte',
    unitDisplay: 'short',
    maximumFractionDigits: 1,
  }).format(bytes / (bytes >= 1024 * 1024 ? 1024 * 1024 : 1024));

/** What the renderer shows of a failure: a German message and, where main gives one, an action. */
export interface ErrorDetail {
  message: string;
  action: string | null;
  code: VaultaErrorCode | null;
}

const GENERIC_ERROR = 'Die Aktion konnte nicht abgeschlossen werden.';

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

type SecurityKeyFailure = Omit<ErrorDetail, 'code'>;

const SECURITY_KEY_ABORTED: SecurityKeyFailure = {
  message: 'Die Anfrage an den Sicherheitsschlüssel wurde abgebrochen.',
  action: 'Versuche es erneut.',
};

const SECURITY_KEY_ALREADY_REGISTERED: SecurityKeyFailure = {
  message: 'Dieser Sicherheitsschlüssel ist bereits registriert.',
  action: 'Verwende einen anderen Sicherheitsschlüssel.',
};

const SECURITY_KEY_NOT_SUPPORTED: SecurityKeyFailure = {
  message: 'Dieser Sicherheitsschlüssel unterstützt das nötige Verfahren nicht.',
  action: 'Verwende einen anderen Sicherheitsschlüssel.',
};

// A security-key prompt fails with a DOMException, or with an @simplewebauthn WebAuthnError that
// keeps the DOMException's name and adds a code. Both carry English texts.
const SECURITY_KEY_ERRORS_BY_NAME: Record<string, SecurityKeyFailure> = {
  NotAllowedError: {
    message: 'Die Anfrage an den Sicherheitsschlüssel wurde abgebrochen oder ist abgelaufen.',
    action: 'Versuche es erneut und bestätige die Anfrage rechtzeitig am Sicherheitsschlüssel.',
  },
  AbortError: SECURITY_KEY_ABORTED,
  InvalidStateError: SECURITY_KEY_ALREADY_REGISTERED,
  SecurityError: {
    message: 'Der Sicherheitsschlüssel wurde aus Sicherheitsgründen abgelehnt.',
    action: null,
  },
  NotSupportedError: SECURITY_KEY_NOT_SUPPORTED,
  ConstraintError: SECURITY_KEY_NOT_SUPPORTED,
};

const SECURITY_KEY_ERRORS_BY_CODE: Record<string, SecurityKeyFailure> = {
  ERROR_CEREMONY_ABORTED: SECURITY_KEY_ABORTED,
  ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED: SECURITY_KEY_ALREADY_REGISTERED,
  ERROR_AUTHENTICATOR_GENERAL_ERROR: {
    message: 'Der Sicherheitsschlüssel konnte die Anfrage nicht verarbeiten.',
    action: 'Versuche es erneut.',
  },
  ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT: SECURITY_KEY_NOT_SUPPORTED,
  ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT: SECURITY_KEY_NOT_SUPPORTED,
  ERROR_AUTO_REGISTER_USER_VERIFICATION_FAILURE: SECURITY_KEY_NOT_SUPPORTED,
  ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG: SECURITY_KEY_NOT_SUPPORTED,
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
 * The only way the renderer reads a failure for display. Main's texts are German and shown as they
 * are; a security-key failure gets a German text by its name; any other error (a library or
 * browser text, often English) gets `fallback`, or else a generic German text.
 */
export const describeError = (error: unknown, fallback = GENERIC_ERROR): ErrorDetail => {
  if (isIpcErrorObject(error)) {
    return { message: error.message, action: error.action, code: error.code };
  }
  const securityKey = securityKeyFailure(error);
  if (securityKey !== undefined) return { ...securityKey, code: null };
  return { message: fallback, action: null, code: null };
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
    notify('warning', 'Anzeige konnte nicht aktualisiert werden', describeError(error));
  }
};

export const lockNow = (notify: Notify): void =>
  runDetached(() => window.vaulta.system.lock(), notify, 'Kryptris konnte nicht gesperrt werden');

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
  const state = item.kind === 'damaged' ? 'beschädigt' : 'fehlt';
  if (item.entryTitle === null) return `Ein Anhang im Tresor „${item.vaultName}“ (${state})`;
  return `${item.fileName ?? 'Anhang'} – „${item.entryTitle}“ im Tresor „${item.vaultName}“ (${state})`;
}

/**
 * Why Windows Hello cannot unlock right now (ADR 0011), or null while it can. The same reasons as
 * main's refusals, so the lock screen says it before a prompt would count an attempt.
 */
export function windowsHelloUnavailable(status: WindowsHelloStatus): string | null {
  switch (status.paused) {
    case 'too-many-attempts':
      return 'Windows Hello pausiert nach 5 Versuchen ohne Erfolg. Entsperre Kryptris einmal mit dem Master-Passwort.';
    case 'expired':
      return 'Windows Hello pausiert, weil Kryptris seit 7 Tagen nicht mit dem Master-Passwort entsperrt wurde. Entsperre Kryptris einmal mit dem Master-Passwort.';
    case 'remote-session':
      return 'Über Remotedesktop ist die Entsperrung mit Windows Hello nicht möglich.';
    case 'none':
      return status.supported
        ? null
        : 'Windows Hello ist auf diesem PC nicht verfügbar. Prüfe in den Windows-Einstellungen unter „Konten“ > „Anmeldeoptionen“, ob es für dein Windows-Konto eingerichtet ist.';
  }
}
