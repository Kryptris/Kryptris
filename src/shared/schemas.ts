import { z } from 'zod';

import {
  ENTRY_TYPES,
  EXPORT_PASSWORD_MIN_LENGTH,
  GENERATED_PASSWORD_LENGTH,
  GENERATOR_RANGES,
  MASTER_PASSWORD_MIN_LENGTH,
  SMART_VIEW_KINDS,
  WIFI_SECURITY_VALUES,
  type EntryLifecycleMetadata,
  type EntryType,
} from './models';
import { LANGUAGES } from './i18n';
import { SETTINGS_RANGES } from './settings-ranges';
import { normalizeTagName, normalizeTags } from './tags';

/**
 * Limits of the pure labels of a stored entry. An import shortens these labels to fit instead of
 * rejecting the whole record, so it reads them here instead of repeating them.
 */
export const STORED_ENTRY_LABEL_LIMITS = {
  title: 200,
  tagName: 80,
  tagCount: 50,
  customFieldLabel: 100,
  totpIssuer: 200,
  totpAccount: 320,
} as const;

const idSchema = z.string().uuid();
const titleSchema = z.string().trim().min(1).max(200);
const tagNameSchema = z
  .string()
  .max(200)
  .transform(normalizeTagName)
  .pipe(z.string().min(1).max(80));
const shortTextSchema = z.string().max(2_000);
const longTextSchema = z.string().max(1_000_000);
// zod counts string length in code points since 4.6. Passwords stay bounded in UTF-16 units: the
// renderer forms and the main services measure `length`, and every earlier build accepted
// passwords in that unit, so a password with emoji that protects an existing vault package or
// profile must not become too short for the IPC layer.
function passwordLengthSchema(minimum: number, maximum: number) {
  return z.string().refine((value) => value.length >= minimum && value.length <= maximum);
}
const passwordSchema = passwordLengthSchema(MASTER_PASSWORD_MIN_LENGTH, 1_024);
export const recoveryKeySchema = z.string().min(32).max(256);
const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const fieldPathSchema = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[a-zA-Z0-9_.[\]-]+$/);
const localWindowsFolderPathSchema = z
  .string()
  .min(3)
  .max(32_767)
  .refine(
    (value) => /^[A-Za-z]:[\\/](?![\\/])/u.test(value) && !value.includes('\0'),
    'Ein lokaler absoluter Windows-Pfad ist erforderlich.',
  );

const customFieldSchema = z
  .object({
    id: idSchema,
    label: z.string().trim().min(1).max(100),
    type: z.enum(['text', 'secret', 'url', 'number', 'date', 'boolean']),
    value: z.union([longTextSchema, z.number().finite(), z.boolean()]),
    secret: z.boolean(),
    searchable: z.boolean(),
    order: z.number().int().min(0).max(1_000),
  })
  .strict();

const totpConfigurationSchema = z
  .object({
    secret: z.string().trim().min(16).max(512),
    issuer: z.string().max(STORED_ENTRY_LABEL_LIMITS.totpIssuer),
    account: z.string().max(STORED_ENTRY_LABEL_LIMITS.totpAccount),
    algorithm: z.enum(['SHA1', 'SHA256', 'SHA512']),
    digits: z.union([z.literal(6), z.literal(8)]),
    period: z.number().int().min(15).max(120),
  })
  .strict();

const credentialDataSchema = z
  .object({
    username: shortTextSchema,
    password: longTextSchema,
    websites: z.array(z.string().max(2_048)).max(50),
    appNames: z.array(z.string().max(200)).max(50),
    totp: totpConfigurationSchema.optional(),
  })
  .strict();

const identityAddressSchema = z
  .object({
    id: idSchema,
    label: z.string().max(100),
    street: shortTextSchema,
    postalCode: z.string().max(40),
    city: z.string().max(200),
    region: z.string().max(200),
    country: z.string().max(200),
  })
  .strict();

const entryDataSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('credential'), value: credentialDataSchema }).strict(),
  z
    .object({
      type: z.literal('secure-note'),
      value: z.object({ markdown: longTextSchema }).strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal('credit-card'),
      value: z
        .object({
          cardName: shortTextSchema,
          cardholder: shortTextSchema,
          number: z.string().max(40),
          expiryMonth: z.number().int().min(0).max(12),
          expiryYear: z.number().int().min(0).max(9_999),
          cvc: z.string().max(12),
          pin: z.string().max(32),
          issuer: shortTextSchema,
          cardType: z.string().max(100),
          billingAddress: longTextSchema,
          servicePhone: z.string().max(100),
          website: z.string().max(2_048),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal('identity'),
      value: z
        .object({
          salutation: z.string().max(100),
          firstName: shortTextSchema,
          middleName: shortTextSchema,
          lastName: shortTextSchema,
          birthDate: z.string().max(64),
          emails: z.array(z.string().max(320)).max(20),
          phones: z.array(z.string().max(100)).max(20),
          addresses: z.array(identityAddressSchema).max(20),
          idNumber: shortTextSchema,
          passportNumber: shortTextSchema,
          taxNumber: shortTextSchema,
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal('wifi'),
      value: z
        .object({
          ssid: shortTextSchema,
          password: longTextSchema,
          security: z.enum(WIFI_SECURITY_VALUES),
          hidden: z.boolean(),
          routerAddress: shortTextSchema,
          routerUsername: shortTextSchema,
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal('software-license'),
      value: z
        .object({
          product: shortTextSchema,
          manufacturer: shortTextSchema,
          version: z.string().max(100),
          licenseKey: longTextSchema,
          licensedTo: shortTextSchema,
          purchaseDate: z.string().max(64),
          activationDate: z.string().max(64),
          expiryDate: z.string().max(64),
          orderNumber: shortTextSchema,
          downloadUrl: z.string().max(2_048),
          purchasePrice: z.string().max(100),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal('ssh-key'),
      value: z
        .object({
          host: shortTextSchema,
          port: z.number().int().min(1).max(65_535),
          username: shortTextSchema,
          keyType: z.string().max(100),
          fingerprint: z.string().max(512),
          publicKey: longTextSchema,
          privateKey: longTextSchema,
          passphrase: longTextSchema,
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal('file'),
      value: z.object({ description: longTextSchema }).strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal('custom'),
      value: z.object({ description: longTextSchema }).strict(),
    })
    .strict(),
]);

export const entryLifecycleMetadataSchema = z
  .object({
    rotationIntervalDays: z.number().int().min(1).max(3_650).nullable(),
    nextRotationDate: z.iso.date().nullable(),
    rotationExcluded: z.boolean(),
    twoFactorStatus: z.enum(['unknown', 'active', 'inactive']),
    expiryReminderDate: z.iso.date().nullable(),
  })
  .strict();

function lifecycleSemanticIssues(
  entryType: EntryType,
  lifecycle: EntryLifecycleMetadata,
): Array<{ path: string[]; message: string }> {
  const issues: Array<{ path: string[]; message: string }> = [];
  if (
    entryType !== 'credential' &&
    (lifecycle.rotationIntervalDays !== null ||
      lifecycle.nextRotationDate !== null ||
      lifecycle.rotationExcluded ||
      lifecycle.twoFactorStatus !== 'unknown')
  ) {
    issues.push({
      path: [],
      message: 'Rotation und Zwei-Faktor-Status sind nur für Zugangsdaten zulässig.',
    });
  }
  if (
    !['credit-card', 'software-license', 'file'].includes(entryType) &&
    lifecycle.expiryReminderDate !== null
  ) {
    issues.push({
      path: ['expiryReminderDate'],
      message: 'Ein Ablaufhinweis ist für diesen Eintragstyp nicht zulässig.',
    });
  }
  if (
    lifecycle.rotationExcluded &&
    (lifecycle.rotationIntervalDays !== null || lifecycle.nextRotationDate !== null)
  ) {
    issues.push({
      path: ['rotationExcluded'],
      message: 'Ausgeschlossene Einträge dürfen kein Rotationsintervall oder Folgedatum besitzen.',
    });
  }
  if (lifecycle.rotationIntervalDays === null && lifecycle.nextRotationDate !== null) {
    issues.push({
      path: ['nextRotationDate'],
      message: 'Ein Rotationsdatum benötigt ein Rotationsintervall.',
    });
  }
  return issues;
}

function addLifecycleSemanticIssues(
  entryType: EntryType,
  lifecycle: EntryLifecycleMetadata,
  context: z.RefinementCtx,
): void {
  for (const issue of lifecycleSemanticIssues(entryType, lifecycle)) {
    context.addIssue({
      code: 'custom',
      path: ['lifecycle', ...issue.path],
      message: issue.message,
    });
  }
}

const storedIdentifierSchema = z
  .string()
  .max(128)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u);
const isoDatetimeSchema = z.iso.datetime();
// zod made the seconds mandatory in 4.6. Everything the app writes comes from Date.toISOString(),
// but earlier builds also read "2026-01-01T10:00Z", and a stored document that opened before must
// not turn into corrupt data through a library update. The accepted grammar is therefore pinned
// here: zod's UTC datetime, plus the same without seconds.
export const storedTimestampSchema = z
  .string()
  .refine(
    (value) =>
      isoDatetimeSchema.safeParse(
        value.length === 17 && value.endsWith('Z') ? `${value.slice(0, 16)}:00Z` : value,
      ).success,
  );
const isoOffsetDatetimeSchema = z.iso.datetime({ offset: true });
// Templates were always read with a UTC offset allowed; the seconds stay optional here as well.
const storedOffsetTimestampSchema = z
  .string()
  .refine(
    (value) =>
      isoOffsetDatetimeSchema.safeParse(value.replace(/^(.{16})(Z|[+-]\d{2}:\d{2})$/u, '$1:00$2'))
        .success,
  );
const storedCustomFieldSchema = z
  .object({
    id: storedIdentifierSchema,
    label: z.string().max(STORED_ENTRY_LABEL_LIMITS.customFieldLabel),
    type: z.enum(['text', 'secret', 'url', 'number', 'date', 'boolean']),
    value: z.union([longTextSchema, z.number().finite(), z.boolean()]),
    secret: z.boolean(),
    searchable: z.boolean(),
    order: z.number().int().min(0).max(1_000),
  })
  .strict();
const storedAttachmentSchema = z
  .object({
    id: storedIdentifierSchema,
    name: z.string().max(255),
    mediaType: z.string().max(255),
    size: z.number().int().nonnegative(),
    sha256: z.string().regex(/^[0-9a-f]{64}$/iu),
    createdAt: storedTimestampSchema,
    previewable: z.boolean(),
  })
  .strict();
const storedFolderSchema = z
  .object({
    id: storedIdentifierSchema,
    name: z.string().max(200),
    color: colorSchema,
    createdAt: storedTimestampSchema,
  })
  .strict();
const storedEntryFields = {
  id: storedIdentifierSchema,
  vaultId: storedIdentifierSchema,
  title: z.string().max(STORED_ENTRY_LABEL_LIMITS.title),
  folderId: storedIdentifierSchema.nullable(),
  tags: z
    .array(z.string().max(STORED_ENTRY_LABEL_LIMITS.tagName))
    .max(STORED_ENTRY_LABEL_LIMITS.tagCount),
  favorite: z.boolean(),
  note: longTextSchema,
  customFields: z.array(storedCustomFieldSchema).max(100),
  attachments: z.array(storedAttachmentSchema).max(10_000),
  data: entryDataSchema,
  createdAt: storedTimestampSchema,
  updatedAt: storedTimestampSchema,
  secretChangedAt: storedTimestampSchema,
  lastUsedAt: storedTimestampSchema.nullable(),
  deletedAt: storedTimestampSchema.nullable(),
} as const;

export const vaultEntryV1Schema = z.object(storedEntryFields).strict();
export const vaultEntryV2Schema = z
  .object({ ...storedEntryFields, lifecycle: entryLifecycleMetadataSchema })
  .strict()
  .superRefine((value, context) => {
    addLifecycleSemanticIssues(value.data.type, value.lifecycle, context);
  });
const storedVaultDocumentFields = {
  id: storedIdentifierSchema,
  name: z.string().max(100),
  color: colorSchema,
  createdAt: storedTimestampSchema,
  updatedAt: storedTimestampSchema,
  folders: z.array(storedFolderSchema),
} as const;

export const vaultDocumentV1Schema = z
  .object({
    ...storedVaultDocumentFields,
    formatVersion: z.literal(1),
    entries: z.array(vaultEntryV1Schema),
  })
  .strict();
export const vaultDocumentV2Schema = z
  .object({
    ...storedVaultDocumentFields,
    formatVersion: z.literal(2),
    entries: z.array(vaultEntryV2Schema),
  })
  .strict();

export const entryInputSchema = z
  .object({
    id: idSchema.optional(),
    title: titleSchema,
    folderId: idSchema.nullable(),
    tags: z.array(tagNameSchema).max(50).transform(normalizeTags),
    favorite: z.boolean(),
    note: longTextSchema,
    customFields: z.array(customFieldSchema).max(100),
    data: entryDataSchema,
    lifecycle: entryLifecycleMetadataSchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.lifecycle !== undefined) {
      addLifecycleSemanticIssues(value.data.type, value.lifecycle, context);
    }
  });

export const entryListQuerySchema = z
  .object({
    vaultId: idSchema,
    search: z.string().max(500),
    view: z.enum(['all', 'favorites', 'trash', 'recent']),
    types: z.array(z.enum(ENTRY_TYPES)).max(ENTRY_TYPES.length),
    tags: z.array(tagNameSchema).max(50).transform(normalizeTags),
    folderId: idSchema.nullable(),
    security: z.array(z.enum(['good', 'info', 'warning', 'critical'])).max(4),
    smartView: z.enum(SMART_VIEW_KINDS).nullable().optional(),
  })
  .strict();

const savedViewFiltersSchema = z
  .object({
    search: z.string().max(500),
    view: z.enum(['all', 'favorites', 'trash', 'recent']),
    types: z.array(z.enum(ENTRY_TYPES)).max(ENTRY_TYPES.length),
    tags: z.array(tagNameSchema).max(50).transform(normalizeTags),
    folderId: idSchema.nullable(),
    security: z.array(z.enum(['good', 'info', 'warning', 'critical'])).max(4),
    smartView: z.enum(SMART_VIEW_KINDS).nullable(),
  })
  .strict();

export const savedViewRecordSchema = z
  .object({
    id: idSchema,
    vaultId: idSchema,
    name: titleSchema,
    filters: savedViewFiltersSchema,
    order: z.number().int().min(0).max(100_000),
    createdAt: storedTimestampSchema,
    updatedAt: storedTimestampSchema,
  })
  .strict();

const batchEntryActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('favorite'), value: z.boolean() }).strict(),
  z.object({ type: z.literal('tags-add'), tags: z.array(tagNameSchema).min(1).max(50) }).strict(),
  z
    .object({ type: z.literal('tags-remove'), tags: z.array(tagNameSchema).min(1).max(50) })
    .strict(),
  z.object({ type: z.literal('folder-set'), folderId: idSchema.nullable() }).strict(),
  z.object({ type: z.literal('trash') }).strict(),
  z.object({ type: z.literal('restore') }).strict(),
  z
    .object({
      type: z.literal('purge'),
      masterPassword: z.string().min(1).max(1_024),
      confirmationCount: z.number().int().min(1).max(10_000),
    })
    .strict(),
  z.object({ type: z.literal('copy-to-vault'), targetVaultId: idSchema }).strict(),
  z.object({ type: z.literal('move-to-vault'), targetVaultId: idSchema }).strict(),
]);

const batchEntryInputSchema = z
  .object({
    vaultId: idSchema,
    entryIds: z.array(idSchema).min(1).max(10_000),
    action: batchEntryActionSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (new Set(value.entryIds).size !== value.entryIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['entryIds'],
        message: 'Eintrags-IDs sind doppelt.',
      });
    }
  });

const duplicateReferenceSchema = z
  .object({
    vaultId: idSchema,
    entryId: idSchema,
    updatedAt: storedTimestampSchema,
  })
  .strict();
const mergeFieldSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-z][a-z0-9.-]*$/u);

const generatorCharactersSchema = z
  .string()
  .min(GENERATOR_RANGES.characters.min)
  .max(GENERATOR_RANGES.characters.max);
const generatorMinimumSchema = z
  .number()
  .int()
  .min(GENERATOR_RANGES.minimum.min)
  .max(GENERATOR_RANGES.minimum.max);

export const passwordGeneratorOptionsSchema = z
  .object({
    mode: z.enum(['password', 'passphrase']),
    length: z.number().int().min(GENERATED_PASSWORD_LENGTH.min).max(GENERATED_PASSWORD_LENGTH.max),
    uppercase: z.boolean(),
    lowercase: z.boolean(),
    numbers: z.boolean(),
    symbols: z.boolean(),
    excludeSimilar: z.boolean(),
    excludedCharacters: generatorCharactersSchema,
    requiredCharacters: generatorCharactersSchema,
    minimumUppercase: generatorMinimumSchema,
    minimumLowercase: generatorMinimumSchema,
    minimumNumbers: generatorMinimumSchema,
    minimumSymbols: generatorMinimumSchema,
    wordCount: z
      .number()
      .int()
      .min(GENERATOR_RANGES.wordCount.min)
      .max(GENERATOR_RANGES.wordCount.max),
    separator: z.string().min(GENERATOR_RANGES.separator.min).max(GENERATOR_RANGES.separator.max),
    capitalizeWords: z.boolean(),
    includeNumber: z.boolean(),
  })
  .strict();

export const vaultaSettingsSchema = z
  .object({
    autoLockSeconds: z.number().int().min(0).max(86_400),
    lockOnMinimize: z.boolean(),
    lockOnSystemLock: z.boolean(),
    lockOnSuspend: z.boolean(),
    clipboardClearSeconds: z.number().int().min(5).max(120),
    requireMasterForReveal: z.boolean(),
    contentProtection: z.boolean(),
    attachmentMaxBytes: z
      .number()
      .int()
      .min(SETTINGS_RANGES.attachmentMaxBytes.min)
      .max(SETTINGS_RANGES.attachmentMaxBytes.max),
    backupFolder: localWindowsFolderPathSchema.nullable(),
    automaticBackups: z.boolean(),
    backupRotation: z
      .object({
        daily: z
          .number()
          .int()
          .min(SETTINGS_RANGES.backupRotationDaily.min)
          .max(SETTINGS_RANGES.backupRotationDaily.max),
        weekly: z
          .number()
          .int()
          .min(SETTINGS_RANGES.backupRotationWeekly.min)
          .max(SETTINGS_RANGES.backupRotationWeekly.max),
        monthly: z
          .number()
          .int()
          .min(SETTINGS_RANGES.backupRotationMonthly.min)
          .max(SETTINGS_RANGES.backupRotationMonthly.max),
      })
      .strict(),
    auditMaxEvents: z
      .number()
      .int()
      .min(SETTINGS_RANGES.auditMaxEvents.min)
      .max(SETTINGS_RANGES.auditMaxEvents.max),
    auditRetentionDays: z
      .number()
      .int()
      .min(SETTINGS_RANGES.auditRetentionDays.min)
      .max(SETTINGS_RANGES.auditRetentionDays.max),
    trashRetentionDays: z.number().int().min(1).max(3_650).nullable().default(null),
    reducedMotion: z.boolean(),
    minimizeToTray: z.boolean().default(false),
    closeToTray: z.boolean().default(false),
    startWithWindows: z.boolean().default(false),
    startMinimized: z.boolean().default(false),
    focusMode: z.boolean().default(false),
    localReminders: z
      .object({
        rotation: z.boolean(),
        expiry: z.boolean(),
        backup: z.boolean(),
      })
      .strict()
      .default({ rotation: false, expiry: false, backup: false }),
    // Existing protected settings predate the local onboarding flow. They must
    // never unexpectedly re-enter an onboarding dialog after this update.
    onboardingCompleted: z.boolean().default(true),
  })
  .strict();

const templateFieldSchema = z
  .object({
    label: z.string().trim().min(1).max(100),
    type: z.enum(['text', 'secret', 'url', 'number', 'date', 'boolean']),
    secret: z.boolean(),
    defaultValue: z.union([longTextSchema, z.number().finite(), z.boolean()]),
  })
  .strict();

export const entryTemplateSchema = z
  .object({
    id: idSchema,
    name: titleSchema,
    entryType: z.enum(ENTRY_TYPES),
    fields: z.array(templateFieldSchema).max(100),
    createdAt: storedOffsetTimestampSchema,
    updatedAt: storedOffsetTimestampSchema,
  })
  .strict();

export const importMappingSchema = z
  .object({
    title: z.string().max(200),
    username: z.string().max(200),
    password: z.string().max(200),
    url: z.string().max(200),
    note: z.string().max(200),
    folder: z.string().max(200),
    tags: z.string().max(200),
  })
  .strict();

const importFormatSchema = z.enum([
  'bitwarden-json',
  'onepassword-csv',
  'lastpass-csv',
  'keepass-csv',
  'protonpass-json',
  'protonpass-csv',
  'dashlane-csv',
  'nordpass-csv',
  'roboform-csv',
  'chrome-csv',
  'edge-csv',
  'firefox-csv',
  'generic-csv',
  'generic-json',
]);

const webauthnBase64UrlSchema = z
  .string()
  .min(1)
  .max(4_000_000)
  .regex(/^[A-Za-z0-9_-]+$/);

const webauthnRegistrationResponseSchema = z
  .object({
    clientDataJSON: webauthnBase64UrlSchema.max(64_000),
    attestationObject: webauthnBase64UrlSchema,
    transports: z.array(z.string().min(1).max(32)).max(16).optional(),
    publicKeyAlgorithm: z.number().int().optional(),
    publicKey: webauthnBase64UrlSchema.max(64_000).optional(),
    authenticatorData: webauthnBase64UrlSchema.max(64_000).optional(),
  })
  .strict();

const webauthnAuthenticationResponseSchema = z
  .object({
    clientDataJSON: webauthnBase64UrlSchema.max(64_000),
    authenticatorData: webauthnBase64UrlSchema.max(64_000),
    signature: webauthnBase64UrlSchema.max(64_000),
    userHandle: webauthnBase64UrlSchema.max(64_000).nullable().optional(),
  })
  .strict();

const webauthnResponseSchema = z
  .object({
    id: webauthnBase64UrlSchema.max(4_096),
    rawId: webauthnBase64UrlSchema.max(4_096),
    response: z.union([webauthnRegistrationResponseSchema, webauthnAuthenticationResponseSchema]),
    type: z.literal('public-key'),
    clientExtensionResults: z.object({}).strip(),
    authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional(),
  })
  .strict();

/** An assertion only (navigator.credentials.get), for the direct unlock and its enrolment. */
const webauthnAssertionSchema = webauthnResponseSchema.extend({
  response: webauthnAuthenticationResponseSchema,
});

const keyAssertionSchema = z
  .object({ response: webauthnAssertionSchema, prfResult: z.string().max(512).optional() })
  .strict();

/** A pairing ID of the browser bridge: 16 bytes in base64url (ADR 0012). */
const browserPairingIdSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/u);

export const IPC_REQUEST_SCHEMAS: Record<string, z.ZodType> = {
  'vaulta:system:state': z.undefined(),
  'vaulta:system:lock': z.undefined(),
  'vaulta:system:clear-clipboard': z.undefined(),
  'vaulta:system:open-error-log': z.undefined(),
  'vaulta:system:get-language': z.undefined(),
  'vaulta:system:set-language': z.object({ language: z.enum(LANGUAGES) }).strict(),
  'vaulta:setup:begin': z
    .object({ masterPassword: passwordSchema, vaultName: titleSchema, enableRecovery: z.boolean() })
    .strict(),
  'vaulta:setup:complete': z
    .object({
      pendingId: idSchema,
      confirmation: z.record(z.string().regex(/^\d+$/), z.string().max(16)),
    })
    .strict(),
  'vaulta:auth:unlock': z
    .object({
      masterPassword: z.string().min(1).max(1_024),
      totpCode: z
        .string()
        .regex(/^\d{6,8}$/)
        .optional(),
    })
    .strict(),
  'vaulta:auth:totp-complete': z
    .object({ pendingId: idSchema, totpCode: z.string().regex(/^\d{6,8}$/) })
    .strict(),
  'vaulta:auth:totp-cancel': z.object({ pendingId: idSchema }).strict(),
  'vaulta:auth:security-key-complete': z
    .object({
      challengeId: idSchema,
      response: webauthnResponseSchema,
      prfResult: z.string().max(512).optional(),
    })
    .strict(),
  'vaulta:auth:security-key-cancel': z.object({ challengeId: idSchema }).strict(),
  'vaulta:auth:key-unlock-begin': z.undefined(),
  'vaulta:auth:key-unlock-complete': keyAssertionSchema.extend({ challengeId: idSchema }),
  'vaulta:auth:hello-unlock': z.undefined(),
  'vaulta:auth:recover': z
    .object({ recoveryKey: recoveryKeySchema, newMasterPassword: passwordSchema })
    .strict(),
  'vaulta:auth:change-master-password': z
    .object({ currentPassword: z.string().min(1).max(1_024), newPassword: passwordSchema })
    .strict(),
  'vaulta:vault:list': z.undefined(),
  'vaulta:vault:create': z.object({ name: titleSchema, color: colorSchema }).strict(),
  'vaulta:vault:update': z.object({ id: idSchema, name: titleSchema, color: colorSchema }).strict(),
  'vaulta:vault:delete': z
    .object({ id: idSchema, masterPassword: z.string().min(1).max(1_024) })
    .strict(),
  'vaulta:vault:select': idSchema,
  'vaulta:folder:list': idSchema,
  'vaulta:folder:create': z
    .object({ vaultId: idSchema, name: titleSchema, color: colorSchema })
    .strict(),
  'vaulta:folder:update': z
    .object({ vaultId: idSchema, id: idSchema, name: titleSchema, color: colorSchema })
    .strict(),
  'vaulta:folder:delete': z.object({ vaultId: idSchema, id: idSchema }).strict(),
  'vaulta:entry:list': entryListQuerySchema,
  'vaulta:entry:detail': z.object({ vaultId: idSchema, entryId: idSchema }).strict(),
  'vaulta:entry:edit-model': z.object({ vaultId: idSchema, entryId: idSchema }).strict(),
  'vaulta:entry:create': z.object({ vaultId: idSchema, entry: entryInputSchema }).strict(),
  'vaulta:entry:update': z
    .object({ vaultId: idSchema, entryId: idSchema, entry: entryInputSchema })
    .strict(),
  'vaulta:entry:trash': z
    .object({
      vaultId: idSchema,
      entryId: idSchema,
      updatedAt: storedTimestampSchema.optional(),
    })
    .strict(),
  'vaulta:entry:restore': z.object({ vaultId: idSchema, entryId: idSchema }).strict(),
  'vaulta:entry:purge': z
    .object({ vaultId: idSchema, entryId: idSchema, masterPassword: z.string().min(1).max(1_024) })
    .strict(),
  'vaulta:entry:toggle-favorite': z.object({ vaultId: idSchema, entryId: idSchema }).strict(),
  'vaulta:entry:reveal': z
    .object({
      vaultId: idSchema,
      entryId: idSchema,
      fieldPath: fieldPathSchema,
      masterPassword: z.string().min(1).max(1_024).optional(),
    })
    .strict(),
  'vaulta:entry:copy': z
    .object({ vaultId: idSchema, entryId: idSchema, fieldPath: fieldPathSchema })
    .strict(),
  'vaulta:entry:export-private-key': z
    .object({
      vaultId: idSchema,
      entryId: idSchema,
      masterPassword: z.string().min(1).max(1_024),
      confirmation: z.string().max(64),
    })
    .strict(),
  'vaulta:entry:wifi-qr': z.object({ vaultId: idSchema, entryId: idSchema }).strict(),
  'vaulta:attachment:add': z.object({ vaultId: idSchema, entryId: idSchema }).strict(),
  'vaulta:attachment:remove': z
    .object({ vaultId: idSchema, entryId: idSchema, attachmentId: idSchema })
    .strict(),
  'vaulta:attachment:export': z
    .object({ vaultId: idSchema, entryId: idSchema, attachmentId: idSchema })
    .strict(),
  'vaulta:attachment:preview': z
    .object({ vaultId: idSchema, entryId: idSchema, attachmentId: idSchema })
    .strict(),
  'vaulta:generator:generate': passwordGeneratorOptionsSchema,
  'vaulta:totp:code': z.object({ vaultId: idSchema, entryId: idSchema }).strict(),
  'vaulta:totp:copy': z.object({ vaultId: idSchema, entryId: idSchema }).strict(),
  'vaulta:totp:import-qr': z.enum(['file', 'screen']),
  'vaulta:security:scan': idSchema.optional(),
  'vaulta:security:center-scan': z
    .object({ requestId: idSchema, refresh: z.boolean().optional() })
    .strict(),
  'vaulta:security:recovery-status': z.undefined(),
  'vaulta:security:recovery-test': z.object({ recoveryKey: recoveryKeySchema }).strict(),
  'vaulta:security:integrity-scan': z
    .object({ requestId: idSchema, refresh: z.boolean().optional() })
    .strict(),
  'vaulta:security:integrity-save-report': z.object({ reportId: idSchema }).strict(),
  'vaulta:security:breach-status': z.undefined(),
  'vaulta:security:breach-import': z
    .object({
      requestId: idSchema,
      sourceLabel: z.string().trim().min(1).max(120),
      sourceDate: z.iso.date(),
    })
    .strict(),
  'vaulta:security:breach-scan': z
    .object({ requestId: idSchema, refresh: z.boolean().optional() })
    .strict(),
  'vaulta:security:breach-remove': z.undefined(),
  'vaulta:backup:create': z.object({ automatic: z.boolean().optional() }).strict().optional(),
  'vaulta:backup:create-skipping': z.object({ token: idSchema }).strict(),
  'vaulta:backup:health': z
    .object({ requestId: idSchema, refresh: z.boolean().optional() })
    .strict(),
  'vaulta:backup:dry-run': z
    .object({
      requestId: idSchema,
      credential: z.discriminatedUnion('type', [
        z.object({ type: z.literal('master'), value: z.string().min(1).max(1_024) }).strict(),
        z.object({ type: z.literal('recovery'), value: recoveryKeySchema }).strict(),
      ]),
    })
    .strict(),
  'vaulta:backup:restore': z
    .object({
      credential: z.discriminatedUnion('type', [
        z.object({ type: z.literal('master'), value: z.string().min(1).max(1_024) }).strict(),
        z.object({ type: z.literal('recovery'), value: recoveryKeySchema }).strict(),
      ]),
      newMasterPassword: passwordSchema.optional(),
    })
    .strict(),
  'vaulta:backup:choose-folder': z.undefined(),
  'vaulta:import:preview': z
    .object({
      vaultId: idSchema,
      format: importFormatSchema.optional(),
      mapping: importMappingSchema.optional(),
    })
    .strict(),
  'vaulta:import:preview-dropped': z
    .object({
      vaultId: idSchema,
      format: importFormatSchema.optional(),
      mapping: importMappingSchema.optional(),
      // Injected only by preload via Electron webUtils.getPathForFile().
      sourcePath: localWindowsFolderPathSchema,
    })
    .strict(),
  'vaulta:import:remap': z.object({ token: idSchema, mapping: importMappingSchema }).strict(),
  'vaulta:import:execute': z
    .object({
      token: idSchema,
      vaultId: idSchema,
      selectedRows: z.array(z.number().int().min(0)).max(100_000),
    })
    .strict(),
  'vaulta:import:mapping-profiles': z.undefined(),
  'vaulta:import:mapping-profile-save': z
    .object({
      id: idSchema.optional(),
      name: z
        .string()
        .trim()
        .min(1)
        .max(80)
        .refine((value) => !/[\r\n\0]/u.test(value)),
      mapping: importMappingSchema,
    })
    .strict(),
  'vaulta:import:mapping-profile-remove': z.object({ id: idSchema }).strict(),
  'vaulta:vault-package:export': z
    .object({
      vaultId: idSchema,
      exportPassword: passwordLengthSchema(EXPORT_PASSWORD_MIN_LENGTH, 4_096),
      includeAttachments: z.boolean(),
    })
    .strict(),
  'vaulta:vault-package:preview-import': z
    .object({ exportPassword: passwordLengthSchema(EXPORT_PASSWORD_MIN_LENGTH, 4_096) })
    .strict(),
  'vaulta:vault-package:import': z
    .object({
      token: idSchema,
      exportPassword: passwordLengthSchema(EXPORT_PASSWORD_MIN_LENGTH, 4_096),
      targetVaultName: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .refine((value) => !/[\r\n\0]/u.test(value)),
      allowNameConflict: z.boolean(),
    })
    .strict(),
  'vaulta:export:execute': z
    .object({
      format: z.enum(['json', 'csv']),
      vaultIds: z.array(idSchema).min(1).max(1_000),
      masterPassword: z.string().min(1).max(1_024).optional(),
      warningAccepted: z.boolean(),
      confirmation: z.string().max(64),
      includeAttachments: z.boolean(),
    })
    .strict(),
  'vaulta:audit:list': z
    .object({
      offset: z.number().int().min(0).optional(),
      limit: z.number().int().min(1).max(1_000).optional(),
    })
    .strict()
    .optional(),
  'vaulta:settings:get': z.undefined(),
  'vaulta:settings:update': z
    .object({
      settings: vaultaSettingsSchema,
      masterPassword: z.string().min(1).max(1_024).optional(),
    })
    .strict(),
  'vaulta:factor:status': z.undefined(),
  'vaulta:factor:totp-begin': z.object({ masterPassword: z.string().min(1).max(1_024) }).strict(),
  'vaulta:factor:totp-complete': z
    .object({ setupId: idSchema, code: z.string().regex(/^\d{6,8}$/) })
    .strict(),
  'vaulta:factor:totp-remove': z.object({ masterPassword: z.string().min(1).max(1_024) }).strict(),
  'vaulta:factor:security-key-begin': z
    .object({ name: titleSchema, masterPassword: z.string().min(1).max(1_024) })
    .strict(),
  'vaulta:factor:security-key-complete': z
    .object({
      challengeId: idSchema,
      response: webauthnResponseSchema,
      prfResult: z.string().max(512).optional(),
    })
    .strict(),
  'vaulta:factor:security-key-remove': z
    .object({ id: idSchema, masterPassword: z.string().min(1).max(1_024) })
    .strict(),
  'vaulta:factor:key-unlock-begin': z
    .object({ keyId: idSchema, masterPassword: z.string().min(1).max(1_024) })
    .strict(),
  'vaulta:factor:key-unlock-complete': z
    .object({ enrolmentId: idSchema, first: keyAssertionSchema, second: keyAssertionSchema })
    .strict(),
  'vaulta:factor:key-unlock-disable': z.object({ keyId: idSchema }).strict(),
  'vaulta:factor:windows-hello-enable': z
    .object({ masterPassword: z.string().min(1).max(1_024) })
    .strict(),
  'vaulta:factor:windows-hello-disable': z.undefined(),
  'vaulta:browser:status': z.undefined(),
  'vaulta:browser:set-enabled': z
    .object({ enabled: z.boolean(), masterPassword: z.string().min(1).max(1_024).optional() })
    .strict(),
  'vaulta:browser:confirm-reregistration': z.undefined(),
  'vaulta:browser:revoke': z.object({ pairingId: browserPairingIdSchema }).strict(),
  'vaulta:browser:resume': z.object({ pairingId: browserPairingIdSchema }).strict(),
  'vaulta:browser:answer-pairing': z
    .object({
      requestId: idSchema,
      accept: z.boolean(),
      browserName: z.string().max(60).optional(),
    })
    .strict(),
  'vaulta:recovery:rotate': z.object({ masterPassword: z.string().min(1).max(1_024) }).strict(),
  'vaulta:recovery:rotate-complete': z
    .object({
      pendingId: idSchema,
      confirmation: z.record(z.string().regex(/^\d+$/), z.string().max(16)),
    })
    .strict(),
  'vaulta:template:list': z.undefined(),
  'vaulta:template:save': z
    .object({
      id: idSchema.optional(),
      name: titleSchema,
      entryType: z.enum(ENTRY_TYPES),
      fields: z.array(templateFieldSchema).max(100),
    })
    .strict(),
  'vaulta:template:delete': idSchema,
  'vaulta:report:generate': z.undefined(),
  'vaulta:productivity:batch': batchEntryInputSchema,
  'vaulta:productivity:saved-view-list': idSchema,
  'vaulta:productivity:saved-view-save': z
    .object({
      id: idSchema.optional(),
      vaultId: idSchema,
      name: titleSchema,
      filters: savedViewFiltersSchema,
    })
    .strict(),
  'vaulta:productivity:saved-view-reorder': z
    .object({ vaultId: idSchema, orderedIds: z.array(idSchema).max(1_000) })
    .strict(),
  'vaulta:productivity:saved-view-delete': z.object({ vaultId: idSchema, id: idSchema }).strict(),
  'vaulta:productivity:tag-list': idSchema,
  'vaulta:productivity:tag-rename': z
    .object({ vaultId: idSchema, tag: tagNameSchema, name: tagNameSchema })
    .strict(),
  'vaulta:productivity:tag-merge': z
    .object({
      vaultId: idSchema,
      sourceTags: z.array(tagNameSchema).min(1).max(50),
      targetName: tagNameSchema,
    })
    .strict(),
  'vaulta:productivity:tag-delete': z.object({ vaultId: idSchema, tag: tagNameSchema }).strict(),
  'vaulta:quality:duplicate-scan': z
    .object({
      requestId: idSchema,
      vaultId: idSchema.nullable().optional(),
      refresh: z.boolean().optional(),
    })
    .strict(),
  'vaulta:quality:duplicate-describe': z
    .object({
      survivor: duplicateReferenceSchema,
      duplicate: duplicateReferenceSchema,
    })
    .strict(),
  'vaulta:quality:duplicate-merge': z
    .object({
      survivor: duplicateReferenceSchema,
      duplicate: duplicateReferenceSchema,
      fieldChoices: z
        .array(
          z
            .object({
              field: mergeFieldSchema,
              source: z.enum(['survivor', 'duplicate']),
            })
            .strict(),
        )
        .max(200),
      collectionChoices: z
        .array(
          z
            .object({
              field: mergeFieldSchema,
              strategy: z.enum(['survivor', 'duplicate', 'union']),
            })
            .strict(),
        )
        .max(100),
    })
    .strict(),
  'vaulta:quality:data-scan': z
    .object({
      requestId: idSchema,
      vaultId: idSchema,
      refresh: z.boolean().optional(),
    })
    .strict(),
  'vaulta:quality:data-fix-preview': z
    .object({
      vaultId: idSchema,
      findingId: z.string().min(1).max(512),
    })
    .strict(),
  'vaulta:quality:data-fix-apply': z.object({ token: idSchema }).strict(),
  'vaulta:job:cancel': z.object({ requestId: idSchema }).strict(),
  'vaulta:window:minimize': z.undefined(),
  'vaulta:window:toggle-maximize': z.undefined(),
  'vaulta:window:close': z.undefined(),
};
