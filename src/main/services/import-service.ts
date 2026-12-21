import { randomUUID } from 'node:crypto';

import Papa from 'papaparse';

import { type ErrorText, VaultaError } from '../../shared/errors';
import { type ImportLimitedField, type Messages, messages } from '../../shared/i18n';
import type {
  CustomField,
  EntryInput,
  EntryType,
  ImportFormat,
  ImportMapping,
  ImportPreview,
  TotpConfiguration,
  VaultEntry,
} from '../../shared/models';
import { createDefaultEntryLifecycleMetadata } from '../../shared/models';
import { STORED_ENTRY_LABEL_LIMITS, vaultEntryV2Schema } from '../../shared/schemas';
import { normalizeTagName, normalizeTags } from '../../shared/tags';
import { DuplicateService, type DuplicateCandidate } from './duplicate-service';
import { emptyEntryInput } from './entry-utils';
import { IMPORT_MAPPING_FIELDS, validateImportMapping } from './import-mapping-utils';
import { summarizeImportPreview, type ImportSummary } from './import-summary';
import { createTimeSlicer } from './time-slice';
import { TotpService } from './totp-service';

const BYTES_PER_MEGABYTE = 1024 * 1024;
const MAX_IMPORT_BYTES = 50 * BYTES_PER_MEGABYTE;
const MAX_IMPORT_ROWS = 100_000;
const CSV_DELIMITERS = [',', ';', '\t'] as const;
const IMPORT_SESSION_TTL_MS = 15 * 60 * 1_000;
const IMPORT_MATCHER_VAULT_ID = '00000000-0000-4000-8000-000000000008';
const IMPORT_MATCHER_TIMESTAMP = '1970-01-01T00:00:00.000Z';
const IMPORT_VALIDATION_ENTRY_ID = '00000000-0000-4000-8000-000000000009';

/**
 * Names the data fields a stored entry limits. A value that is too long is never cut, because the
 * user needs it exactly; the record is reported instead, naming the field but never its value.
 */
const LIMITED_FIELDS: Readonly<Record<string, ImportLimitedField>> = {
  note: 'note',
  'customFields.value': 'customFieldValue',
  'data.value.username': 'username',
  'data.value.password': 'password',
  'data.value.websites': 'website',
  'data.value.markdown': 'note',
  'data.value.cardName': 'cardName',
  'data.value.cardholder': 'cardholder',
  'data.value.number': 'cardNumber',
  'data.value.cvc': 'cvc',
  'data.value.pin': 'pin',
  'data.value.issuer': 'issuer',
  'data.value.cardType': 'cardType',
  'data.value.salutation': 'salutation',
  'data.value.firstName': 'firstName',
  'data.value.middleName': 'middleName',
  'data.value.lastName': 'lastName',
  'data.value.emails': 'email',
  'data.value.phones': 'phone',
  'data.value.passportNumber': 'passportNumber',
  'data.value.taxNumber': 'taxNumber',
};

type RawRecord = Record<string, unknown>;
type StoredEntryIssue = NonNullable<
  ReturnType<typeof vaultEntryV2Schema.safeParse>['error']
>['issues'][number];

/** A record that was read but cannot be stored. Its message never contains an imported value. */
class ImportRowError extends Error {}

/** The columns Proton Pass itself requires of its CSV export; type and vault follow in exports. */
const PROTON_CSV_HEADERS = ['name', 'url', 'username', 'password', 'note', 'totp'] as const;

type ProtonItemType = 'login' | 'note' | 'creditcard' | 'identity' | 'alias' | 'other';

/** One Proton Pass item as both exports describe it. */
interface ProtonItem {
  type: ProtonItemType;
  rawTitle: string;
  note: string;
  folderName: string;
  username: string;
  email: string;
  password: string;
  urls: string[];
  totp: string;
  /** The item content of a card or identity, with Proton's own field names. */
  content: RawRecord;
  customFields: CustomField[];
  warnings: string[];
}

export type SupportedImportFormat = ImportFormat;
export type ImportPreviewResult = ImportPreview;

function isWelleTenVendorFormat(format: ImportFormat): boolean {
  return format === 'dashlane-csv' || format === 'nordpass-csv' || format === 'roboform-csv';
}

interface ImportSession {
  createdAt: number;
  format: SupportedImportFormat;
  /** The sanitized file name, possibly empty; the fallback name is applied per rebuild. */
  sourceName: string;
  records: RawRecord[];
  mapping: ImportMapping;
  detectedColumns: string[];
  /** Rows the CSV parser could not read unambiguously; the notice is worded per rebuild. */
  ambiguousRows: number[];
  prepared: ImportPreparedEntry[];
  preview: ImportPreviewResult;
  /** Counts started rebuilds; a rebuild that is no longer the latest one stops. */
  rebuilds: number;
}

interface PreparedResult {
  prepared: ImportPreparedEntry;
  warnings: string[];
}

interface ImportDuplicateSource {
  label: string;
  imported: boolean;
  order: number;
}

export interface ImportSource {
  format: SupportedImportFormat;
  content: string;
  sourceName: string;
  mapping?: ImportMapping;
  existingEntries?: readonly VaultEntry[];
}

export interface ImportPreparedEntry {
  sourceIndex: number;
  folderName: string;
  entry: EntryInput;
}

export interface ImportServiceDependencies {
  duplicates: DuplicateService;
  yieldControl: () => Promise<void>;
}

export class ImportService {
  private readonly sessions = new Map<string, ImportSession>();
  private readonly totpService = new TotpService();
  private readonly duplicates: DuplicateService;
  private readonly yieldControl: (() => Promise<void>) | undefined;
  /** Advanced by clear(), which a lock calls: a rebuild of an older epoch stops. */
  private epoch = 0;

  public constructor(dependencies: Partial<ImportServiceDependencies> = {}) {
    this.duplicates = dependencies.duplicates ?? new DuplicateService();
    this.yieldControl = dependencies.yieldControl;
  }

  public async preview(input: ImportSource): Promise<ImportPreviewResult> {
    this.pruneExpiredSessions();
    ensureSafeSize(input.content);
    if (isWelleTenVendorFormat(input.format)) {
      const detected = this.detectFormat(input.sourceName, input.content);
      if (detected !== input.format) {
        throw VaultaError.from('UNSUPPORTED_FORMAT', messages().errors.import.columnsNotDocumented);
      }
    }
    const parsed = parseSource(input.format, input.content);
    if (
      input.format === 'protonpass-csv' &&
      !hasHeaders(new Set(parsed.detectedColumns.map(normalizeName)), ...PROTON_CSV_HEADERS)
    ) {
      throw VaultaError.from('UNSUPPORTED_FORMAT', messages().errors.import.protonCsvColumns);
    }
    const mapping = validateImportMapping(
      input.mapping ?? detectMapping(parsed.detectedColumns, input.format),
    );
    const token = randomUUID();
    const session: ImportSession = {
      createdAt: Date.now(),
      format: input.format,
      sourceName: sanitizeSourceName(input.sourceName),
      records: parsed.records,
      mapping,
      detectedColumns: parsed.detectedColumns,
      ambiguousRows: parsed.ambiguousRows,
      prepared: [],
      rebuilds: 0,
      preview: {
        token,
        format: input.format,
        sourceName: displaySourceName(sanitizeSourceName(input.sourceName)),
        candidates: [],
        errors: [],
        detectedColumns: parsed.detectedColumns,
        mapping,
      },
    };
    await this.rebuild(session, mapping, input.existingEntries ?? []);
    this.sessions.set(token, session);
    return structuredClone(session.preview);
  }

  /** A newer remap of the same preview, or a lock, stops this one with CANCELLED. */
  public async remap(
    token: string,
    mapping: ImportMapping,
    existingEntries: readonly VaultEntry[] = [],
  ): Promise<ImportPreviewResult> {
    const session = this.requireSession(token);
    await this.rebuild(session, validateImportMapping(mapping), existingEntries);
    return structuredClone(session.preview);
  }

  public materialize(token: string, selectedRows: readonly number[]): ImportPreparedEntry[] {
    const session = this.requireSession(token);
    const selection = new Set(selectedRows);
    return session.prepared
      .filter((candidate) => selection.has(candidate.sourceIndex))
      .map((candidate) => structuredClone(candidate));
  }

  /**
   * Counts the current preview without ever returning a title, account name or
   * imported secret. The controller can combine these counts with its atomic
   * execution result for the final import notification.
   */
  public summary(token: string, selectedRows?: readonly number[]): ImportSummary {
    const session = this.requireSession(token);
    return summarizeImportPreview(session.preview, selectedRows);
  }

  public discard(token: string): void {
    this.sessions.delete(token);
  }

  public clear(): void {
    this.epoch += 1;
    this.sessions.clear();
  }

  public detectFormat(_sourceName: string, content: string): SupportedImportFormat | null {
    try {
      ensureSafeSize(content);
    } catch {
      return null;
    }
    const trimmed = content.replace(/^\uFEFF/u, '').trimStart();
    if (trimmed.length === 0) return null;
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const root: unknown = JSON.parse(trimmed);
        const record = asRecord(root);
        if (record !== null && Array.isArray(record.items) && 'encrypted' in record) {
          return 'bitwarden-json';
        }
        if (record !== null && 'vaults' in record) return 'protonpass-json';
        return 'generic-json';
      } catch {
        return null;
      }
    }
    return detectCsvFormat(content);
  }

  /**
   * Prepares the rows and matches them against the vault in time slices, so the Main process
   * keeps answering while a large file is previewed. The result is the same as in one run.
   */
  private async rebuild(
    session: ImportSession,
    requestedMapping: ImportMapping,
    existingEntries: readonly VaultEntry[],
  ): Promise<void> {
    const mapping = resolveMappedColumns(requestedMapping, session.detectedColumns, session.format);
    session.rebuilds += 1;
    const rebuild = session.rebuilds;
    const epoch = this.epoch;
    const assertCurrent = (): void => {
      if (this.epoch !== epoch || session.rebuilds !== rebuild) {
        throw VaultaError.from('CANCELLED', messages().errors.import.previewCancelled);
      }
    };
    const slice = createTimeSlicer(this.yieldControl);
    const checkpoint = async (): Promise<void> => {
      if (await slice()) assertCurrent();
    };
    const prepared: ImportPreparedEntry[] = [];
    const candidates: ImportPreview['candidates'] = [];
    const rowErrors: ImportPreview['errors'] = [];
    const preparedRows: Array<{ result: PreparedResult; sourceIndex: number }> = [];

    for (let index = 0; index < session.records.length; index += 1) {
      const record = session.records[index];
      if (record === undefined) continue;
      try {
        const result = this.prepareRecord(session.format, record, mapping, index);
        preparedRows.push({ result, sourceIndex: index });
      } catch (error) {
        rowErrors.push({
          row: index + 1,
          message:
            error instanceof ImportRowError
              ? error.message
              : messages().importPreview.rows.unreadable,
        });
      }
      await checkpoint();
    }

    // The preview errors list only rows that are not imported. A parser notice for a row that
    // could still be prepared becomes a warning of that row's candidate.
    const preparedByRow = new Map(preparedRows.map((row) => [row.sourceIndex + 1, row.result]));
    const errors: ImportPreview['errors'] = [];
    for (const row of session.ambiguousRows) {
      const message = messages().importPreview.rows.csvAmbiguous;
      const result = preparedByRow.get(row);
      if (result === undefined) errors.push({ row, message });
      else result.warnings.push(message);
    }
    errors.push(...rowErrors);

    await this.duplicates.withMatcher(async (matcher) => {
      const knownReferences = new Map<string, ImportDuplicateSource>();
      for (let index = 0; index < existingEntries.length; index += 1) {
        const entry = existingEntries[index]!;
        matcher.add(entry);
        if (entry.deletedAt === null) {
          knownReferences.set(duplicateReferenceKey(entry.vaultId, entry.id), {
            label: entry.id,
            imported: false,
            order: index,
          });
        }
        await checkpoint();
      }

      for (const row of preparedRows) {
        const { entry } = row.result.prepared;
        const matcherEntry = importMatcherEntry(entry, row.sourceIndex);
        const matches = matcher.add(matcherEntry);
        const duplicateOf = selectDuplicateSource(matches, matcherEntry, knownReferences);
        if (duplicateOf !== null) {
          row.result.warnings.push(messages().importPreview.warnings.possibleDuplicate);
        }

        const credential = entry.data.type === 'credential' ? entry.data.value : null;
        candidates.push({
          sourceIndex: row.sourceIndex,
          title: entry.title,
          username: credential?.username ?? '',
          website: credential?.websites[0] ?? '',
          type: entry.data.type,
          duplicateOf,
          warnings: [...new Set(row.result.warnings)],
          selected: duplicateOf === null,
        });
        prepared.push(row.result.prepared);
        knownReferences.set(duplicateReferenceKey(matcherEntry.vaultId, matcherEntry.id), {
          label: `import:${row.sourceIndex}`,
          imported: true,
          order: row.sourceIndex,
        });
        await checkpoint();
      }
    });

    assertCurrent();
    session.mapping = mapping;
    session.prepared = prepared;
    session.preview = {
      token: session.preview.token,
      format: session.format,
      sourceName: displaySourceName(session.sourceName),
      candidates,
      errors,
      detectedColumns: session.detectedColumns,
      mapping,
    };
  }

  private prepareRecord(
    format: SupportedImportFormat,
    record: RawRecord,
    mapping: ImportMapping,
    sourceIndex: number,
  ): PreparedResult {
    const result =
      format === 'bitwarden-json'
        ? this.prepareBitwarden(record, sourceIndex)
        : format === 'protonpass-json'
          ? this.prepareProton(record, sourceIndex)
          : format === 'protonpass-csv'
            ? this.prepareProtonCsv(record, sourceIndex)
            : this.prepareMapped(record, mapping, sourceIndex, format);
    fitToStoredEntry(result);
    return result;
  }

  private prepareMapped(
    record: RawRecord,
    mapping: ImportMapping,
    sourceIndex: number,
    format: SupportedImportFormat,
  ): PreparedResult {
    const warnings: string[] = [];
    const rawTitle = readColumn(record, mapping.title);
    const title = importTitle(rawTitle, sourceIndex, warnings);
    const username = readColumn(record, mapping.username).trim();
    const password = readColumn(record, mapping.password);
    const website = readColumn(record, mapping.url).trim();
    const note = readColumn(record, mapping.note);
    const folderName = readColumn(record, mapping.folder).trim();
    const tags = splitTags(readColumn(record, mapping.tags));
    const entry = emptyEntryInput('credential', title);
    if (entry.data.type !== 'credential') throw new Error('Unerwarteter Eintragstyp.');
    entry.data.value = {
      username,
      password,
      websites: website.length > 0 ? [website] : [],
      appNames: [],
    };
    entry.note = note;
    entry.tags = tags;
    entry.favorite = parseBoolean(readFirst(record, ['favorite', 'favourite', 'fav', 'Favorit']));

    warnings.push(...basicWarnings(rawTitle, username, password, website));
    const totpValue = readFirst(record, [
      'otpauth',
      'otpAuth',
      'otpSecret',
      'totp',
      'login_totp',
      'one-time password',
      'OTP',
      'Einmalpasswort',
    ]);
    if (totpValue.length > 0) {
      const totp = this.parseTotp(totpValue, title, username);
      if (totp === null) warnings.push(messages().importPreview.warnings.totpOmitted);
      else entry.data.value.totp = totp;
    }
    if (format === 'firefox-csv' && website.length === 0) {
      const fallbackUrl = readFirst(record, ['formActionOrigin', 'hostname']);
      if (fallbackUrl.length > 0) entry.data.value.websites = [fallbackUrl];
    }

    return { prepared: { sourceIndex, folderName, entry }, warnings };
  }

  private prepareBitwarden(record: RawRecord, sourceIndex: number): PreparedResult {
    const rawTitle = stringValue(record.name);
    const warnings: string[] =
      rawTitle.trim().length === 0 ? [messages().importPreview.warnings.titleReplaced] : [];
    const title = importTitle(rawTitle, sourceIndex, warnings);
    const typeNumber = numberValue(record.type, 1);
    const type: EntryType =
      typeNumber === 2
        ? 'secure-note'
        : typeNumber === 3
          ? 'credit-card'
          : typeNumber === 4
            ? 'identity'
            : 'credential';
    const entry = emptyEntryInput(type, title);
    const notes = stringValue(record.notes);
    entry.favorite = Boolean(record.favorite);
    entry.folderId = null;
    entry.customFields = bitwardenCustomFields(record.fields);
    const folderName = stringValue(record.__folderName);

    if (entry.data.type === 'credential') {
      const login = asRecord(record.login) ?? {};
      const username = stringValue(login.username).trim();
      const password = stringValue(login.password);
      const websites = arrayValue(login.uris)
        .map((item) => stringValue(asRecord(item)?.uri).trim())
        .filter(Boolean);
      entry.data.value = { username, password, websites, appNames: [] };
      entry.note = notes;
      warnings.push(...basicWarnings(rawTitle, username, password, websites[0] ?? ''));
      const totpValue = stringValue(login.totp);
      if (totpValue.length > 0) {
        const totp = this.parseTotp(totpValue, title, username);
        if (totp === null) warnings.push(messages().importPreview.warnings.totpOmitted);
        else entry.data.value.totp = totp;
      }
    } else if (entry.data.type === 'secure-note') {
      entry.data.value.markdown = notes;
    } else if (entry.data.type === 'credit-card') {
      const card = asRecord(record.card) ?? {};
      entry.data.value = {
        cardName: title,
        cardholder: stringValue(card.cardholderName),
        number: stringValue(card.number),
        expiryMonth: numberValue(card.expMonth, 0),
        expiryYear: numberValue(card.expYear, 0),
        cvc: stringValue(card.code),
        pin: '',
        issuer: stringValue(card.brand),
        cardType: stringValue(card.brand),
        billingAddress: '',
        servicePhone: '',
        website: '',
      };
      entry.note = notes;
    } else if (entry.data.type === 'identity') {
      const identity = asRecord(record.identity) ?? {};
      entry.data.value = {
        salutation: stringValue(identity.title),
        firstName: stringValue(identity.firstName),
        middleName: stringValue(identity.middleName),
        lastName: stringValue(identity.lastName),
        birthDate: '',
        emails: compact([stringValue(identity.email)]),
        phones: compact([stringValue(identity.phone)]),
        addresses: [],
        idNumber: '',
        passportNumber: stringValue(identity.passportNumber),
        taxNumber: stringValue(identity.ssn),
      };
      entry.note = [notes, formatAddress(identity)].filter(Boolean).join('\n\n');
    }

    if (arrayValue(record.attachments).length > 0) {
      warnings.push(messages().importPreview.warnings.attachmentsSeparate);
    }
    return { prepared: { sourceIndex, folderName, entry }, warnings };
  }

  private prepareProton(record: RawRecord, sourceIndex: number): PreparedResult {
    const data = asRecord(record.data) ?? record;
    const metadata = asRecord(data.metadata) ?? asRecord(record.metadata) ?? {};
    const content = asRecord(data.content) ?? asRecord(record.content) ?? record;
    const type = protonItemType(
      readFirst(content, ['itemType']) || readFirst(data, ['type']) || readFirst(content, ['type']),
    );
    const note = readFirst(metadata, ['note', 'notes']) || readFirst(content, ['note', 'notes']);
    const autofillUrls = arrayValue(content.autofillUrls).map((item) =>
      readFirst(asRecord(item) ?? {}, ['url']),
    );
    const urls = (
      autofillUrls.some(Boolean)
        ? autofillUrls
        : arrayValue(content.urls).map((item) =>
            typeof item === 'string' ? item : readFirst(asRecord(item) ?? {}, ['url', 'value']),
          )
    ).filter((value) => value.trim().length > 0);
    if (urls.length === 0) urls.push(readFirst(content, ['url', 'website']));
    const customFields = protonCustomFields(data.extraFields ?? record.extraFields);
    if (type === 'other') customFields.push(...protonUnknownContentFields(content));
    return this.prepareProtonItem(
      {
        type,
        rawTitle: readFirst(metadata, ['name', 'title']) || readFirst(record, ['name', 'title']),
        note: type === 'note' ? note || readFirst(content, ['content', 'text']) : note,
        folderName: stringValue(record.__vaultName),
        username: readFirst(content, ['itemUsername', 'username']),
        email: readFirst(content, ['itemEmail', 'email']),
        password: readFirst(content, ['itemPassword', 'password']),
        urls,
        totp: readFirst(content, ['totpUri', 'totp', 'otp']),
        content,
        customFields,
        warnings: [],
      },
      sourceIndex,
    );
  }

  /**
   * Reads a row of the Proton Pass CSV export. Cards and identities carry their content as JSON in
   * the note column; older exports have no email column and keep the e-mail in username.
   */
  private prepareProtonCsv(record: RawRecord, sourceIndex: number): PreparedResult {
    let type = protonItemType(readColumn(record, 'type'));
    const warnings: string[] = [];
    let note = readColumn(record, 'note');
    let content: RawRecord = {};
    if (type === 'creditcard' || type === 'identity') {
      const parsed = parseJsonRecord(note);
      if (parsed === null) {
        warnings.push(messages().importPreview.warnings.protonCsvContent);
        type = 'note';
      } else {
        content = parsed;
        note = stringValue(parsed.note);
      }
    }
    const autofillUrls = parseJsonList(readColumn(record, 'autofillUrls'))
      .map((item) => (typeof item === 'string' ? item : readFirst(asRecord(item) ?? {}, ['url'])))
      .filter((url) => url.trim().length > 0);
    return this.prepareProtonItem(
      {
        type,
        rawTitle: readColumn(record, 'name'),
        note,
        folderName: readColumn(record, 'vault').trim(),
        username: readColumn(record, 'username'),
        email: readColumn(record, 'email'),
        password: readColumn(record, 'password'),
        urls: autofillUrls.length > 0 ? autofillUrls : readColumn(record, 'url').split(', '),
        totp: readColumn(record, 'totp').trim(),
        content,
        customFields: [],
        warnings,
      },
      sourceIndex,
    );
  }

  /**
   * Maps one Proton Pass item, read from the JSON export or a row of the CSV export, so both
   * exports of the same item give the same entry.
   */
  private prepareProtonItem(item: ProtonItem, sourceIndex: number): PreparedResult {
    if (item.type === 'alias') throw new ImportRowError(messages().importPreview.rows.protonAlias);
    const warnings: string[] = [...item.warnings];
    const title = importTitle(item.rawTitle, sourceIndex, warnings);
    const { folderName } = item;

    if (item.type === 'note') {
      const entry = emptyEntryInput('secure-note', title);
      if (entry.data.type !== 'secure-note') throw new Error('Unerwarteter Eintragstyp.');
      entry.data.value.markdown = item.note;
      entry.customFields = numberFields(item.customFields);
      if (item.rawTitle.length === 0)
        warnings.push(messages().importPreview.warnings.titleReplaced);
      return { prepared: { sourceIndex, folderName, entry }, warnings };
    }

    if (item.type === 'creditcard') {
      const entry = emptyEntryInput('credit-card', title);
      if (entry.data.type !== 'credit-card') throw new Error('Unerwarteter Eintragstyp.');
      const { content } = item;
      const fields: CustomField[] = [];
      const rawExpiry = readFirst(content, ['expirationDate']).trim();
      const expiry = parseProtonExpiry(rawExpiry);
      if (expiry === null && rawExpiry.length > 0) {
        fields.push(textField(messages().imports.labels.expiryDate, rawExpiry));
      }
      entry.data.value = {
        cardName: title,
        cardholder: readFirst(content, ['cardholderName']),
        number: readFirst(content, ['number']),
        expiryMonth: expiry?.month ?? 0,
        expiryYear: expiry?.year ?? 0,
        cvc: readFirst(content, ['verificationNumber']),
        pin: readFirst(content, ['pin']),
        issuer: '',
        cardType: protonCardType(content.cardType),
        billingAddress: '',
        servicePhone: '',
        website: '',
      };
      entry.note = item.note;
      entry.customFields = numberFields([...fields, ...item.customFields]);
      if (item.rawTitle.trim().length === 0) {
        warnings.push(messages().importPreview.warnings.titleReplaced);
      }
      return { prepared: { sourceIndex, folderName, entry }, warnings };
    }

    if (item.type === 'identity') {
      const entry = emptyEntryInput('identity', title);
      if (entry.data.type !== 'identity') throw new Error('Unerwarteter Eintragstyp.');
      const identity = protonIdentity(item.content);
      entry.data.value = identity.value;
      entry.note = item.note;
      entry.customFields = numberFields([...identity.fields, ...item.customFields]);
      if (item.rawTitle.trim().length === 0) {
        warnings.push(messages().importPreview.warnings.titleReplaced);
      }
      return { prepared: { sourceIndex, folderName, entry }, warnings };
    }

    const entry = emptyEntryInput('credential', title);
    if (entry.data.type !== 'credential') throw new Error('Unerwarteter Eintragstyp.');
    const accountName = item.username.trim();
    const email = item.email.trim();
    const username = accountName || email;
    const websites = [...new Set(item.urls.map((url) => url.trim()).filter(Boolean))];
    entry.data.value = { username, password: item.password, websites, appNames: [] };
    entry.note = item.note;
    entry.customFields = numberFields([
      ...(accountName.length > 0 && email.length > 0 && email !== accountName
        ? [textField(messages().imports.labels.email, email)]
        : []),
      ...item.customFields,
    ]);
    if (item.type === 'other') warnings.push(messages().importPreview.warnings.protonUnknownType);
    warnings.push(...basicWarnings(item.rawTitle, username, item.password, websites[0] ?? ''));
    if (item.totp.length > 0) {
      const totp = this.parseTotp(item.totp, title, username);
      if (totp === null) warnings.push(messages().importPreview.warnings.totpOmitted);
      else entry.data.value.totp = totp;
    }
    return { prepared: { sourceIndex, folderName, entry }, warnings };
  }

  private parseTotp(value: string, title: string, username: string): TotpConfiguration | null {
    try {
      if (value.toLowerCase().startsWith('otpauth://'))
        return this.totpService.parseOtpAuthUri(value);
      return this.totpService.parseOtpAuthUri(
        `otpauth://totp/${encodeURIComponent(`${title}:${username || title}`)}?secret=${encodeURIComponent(value)}&issuer=${encodeURIComponent(title)}`,
      );
    } catch {
      return null;
    }
  }

  private requireSession(token: string): ImportSession {
    const session = this.sessions.get(token);
    if (session === undefined || Date.now() - session.createdAt > IMPORT_SESSION_TTL_MS) {
      this.sessions.delete(token);
      throw VaultaError.from('NOT_FOUND', messages().errors.import.previewExpired);
    }
    return session;
  }

  private pruneExpiredSessions(): void {
    const now = Date.now();
    for (const [token, session] of this.sessions) {
      if (now - session.createdAt > IMPORT_SESSION_TTL_MS) this.sessions.delete(token);
    }
  }
}

function parseSource(
  format: SupportedImportFormat,
  content: string,
): {
  records: RawRecord[];
  detectedColumns: string[];
  ambiguousRows: number[];
} {
  if (format.endsWith('-csv')) return parseCsv(content);
  return parseJson(format, content);
}

/**
 * Format selection is deliberately based on complete, documented header
 * signatures. The filename is untrusted presentation data and is never used to
 * choose a parser.
 */
function detectCsvFormat(content: string): SupportedImportFormat | null {
  try {
    const text = content.replace(/^\uFEFF/u, '');
    const parsed = Papa.parse<Record<string, string>>(text, {
      header: true,
      delimiter: detectCsvDelimiter(text),
      preview: 1,
      skipEmptyLines: 'greedy',
      transformHeader: (header) => header.trim(),
    });
    const headers = parsed.meta.fields?.filter((field) => field.length > 0) ?? [];
    if (headers.length < 2) return null;
    const normalized = new Set(headers.map(normalizeName));

    if (
      hasHeaders(normalized, 'username', 'title', 'password', 'url', 'otpsecret') &&
      hasAnyHeader(normalized, 'note', 'category')
    ) {
      return 'dashlane-csv';
    }
    if (
      hasHeaders(
        normalized,
        'name',
        'url',
        'username',
        'password',
        'note',
        'cardholdername',
        'cardnumber',
        'cvc',
        'expirydate',
        'zipcode',
        'folder',
        'fullname',
        'phonenumber',
        'email',
        'address1',
        'address2',
        'city',
        'country',
        'state',
        'totp',
        'sharedfolder',
      )
    ) {
      return 'nordpass-csv';
    }
    if (hasHeaders(normalized, 'name', 'url', 'login', 'pwd', 'rffields')) {
      return 'roboform-csv';
    }
    if (hasHeaders(normalized, 'url', 'username', 'password', 'name', 'grouping', 'fav')) {
      return 'lastpass-csv';
    }
    if (hasHeaders(normalized, 'title', 'url', 'username', 'password', 'otpauth', 'archived')) {
      return 'onepassword-csv';
    }
    if (hasHeaders(normalized, 'url', 'username', 'password', 'formactionorigin', 'httprealm')) {
      return 'firefox-csv';
    }
    if (hasHeaders(normalized, 'group', 'title', 'username', 'password', 'url', 'notes')) {
      return 'keepass-csv';
    }
    if (hasHeaders(normalized, 'type', ...PROTON_CSV_HEADERS, 'vault')) return 'protonpass-csv';
    if (hasHeaders(normalized, 'name', 'url', 'username', 'password')) return 'chrome-csv';
    return 'generic-csv';
  } catch {
    return null;
  }
}

function hasHeaders(headers: ReadonlySet<string>, ...expected: readonly string[]): boolean {
  return expected.every((header) => headers.has(normalizeName(header)));
}

function hasAnyHeader(headers: ReadonlySet<string>, ...expected: readonly string[]): boolean {
  return expected.some((header) => headers.has(normalizeName(header)));
}

/**
 * The delimiter comes from the header line alone: the separator that splits it into the most
 * columns wins, a comma on a tie. PapaParse's own guess weighs how evenly the first data rows
 * split, so a hand-edited file with missing trailing columns and a '|' or ';' in its values
 * could otherwise be read with the wrong separator. Without at least two header columns the
 * choice is left to PapaParse.
 */
function detectCsvDelimiter(text: string): string | undefined {
  let best: { delimiter: string; columns: number } | undefined;
  for (const delimiter of CSV_DELIMITERS) {
    const columns = Papa.parse<string[]>(text, { delimiter, preview: 1 }).data[0]?.length ?? 0;
    if (columns >= 2 && columns > (best?.columns ?? 0)) best = { delimiter, columns };
  }
  return best?.delimiter;
}

function parseCsv(content: string): {
  records: RawRecord[];
  detectedColumns: string[];
  ambiguousRows: number[];
} {
  const text = content.replace(/^\uFEFF/u, '');
  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    delimiter: detectCsvDelimiter(text),
    skipEmptyLines: 'greedy',
    transformHeader: (header) => header.trim(),
  });
  if (parsed.data.length > MAX_IMPORT_ROWS) throw invalid(messages().errors.import.tooManyRecords);
  const columns = parsed.meta.fields?.filter((field) => field.length > 0) ?? [];
  return {
    records: parsed.data.map((record) => ({ ...record })),
    detectedColumns: columns,
    ambiguousRows: parsed.errors.map((error) => (error.row ?? 0) + 1),
  };
}

function parseJson(
  format: SupportedImportFormat,
  content: string,
): {
  records: RawRecord[];
  detectedColumns: string[];
  ambiguousRows: number[];
} {
  let root: unknown;
  try {
    root = JSON.parse(content.replace(/^\uFEFF/u, ''));
  } catch {
    throw VaultaError.from('CORRUPT_DATA', messages().errors.import.jsonInvalid);
  }

  let records: RawRecord[];
  if (format === 'bitwarden-json') records = bitwardenRecords(root);
  else if (format === 'protonpass-json') records = protonRecords(root);
  else records = genericJsonRecords(root);

  if (records.length > MAX_IMPORT_ROWS) throw invalid(messages().errors.import.tooManyRecords);
  return { records, detectedColumns: collectColumns(records), ambiguousRows: [] };
}

function bitwardenRecords(root: unknown): RawRecord[] {
  const source = asRecord(root);
  if (source === null || !Array.isArray(source.items)) {
    throw VaultaError.from('UNSUPPORTED_FORMAT', messages().errors.import.notBitwarden);
  }
  if (source.encrypted === true) {
    throw VaultaError.from('UNSUPPORTED_FORMAT', messages().errors.import.bitwardenEncrypted);
  }
  const folders = new Map<string, string>();
  for (const rawFolder of arrayValue(source.folders)) {
    const folder = asRecord(rawFolder);
    if (folder !== null) folders.set(stringValue(folder.id), stringValue(folder.name));
  }
  return source.items.flatMap((item) => {
    const record = asRecord(item);
    return record === null
      ? []
      : [{ ...record, __folderName: folders.get(stringValue(record.folderId)) ?? '' }];
  });
}

function protonRecords(root: unknown): RawRecord[] {
  const source = asRecord(root);
  if (source === null)
    throw VaultaError.from('UNSUPPORTED_FORMAT', messages().errors.import.notProton);
  const result: RawRecord[] = [];
  const vaults = asRecord(source.vaults);
  if (vaults !== null) {
    for (const vaultValue of Object.values(vaults)) {
      const vault = asRecord(vaultValue);
      if (vault === null) continue;
      const vaultName = readFirst(vault, ['name', 'vaultName']);
      const folderPath = protonFolderPaths(vault.folders);
      for (const item of collectionValues(vault.items)) {
        const record = asRecord(item);
        if (record === null) continue;
        const folder = folderPath(stringValue(record.folderId));
        result.push({
          ...record,
          __vaultName: [vaultName, folder].filter((part) => part.length > 0).join('/'),
        });
      }
    }
  }
  if (result.length === 0) {
    for (const item of collectionValues(source.items)) {
      const record = asRecord(item);
      if (record !== null) result.push(record);
    }
  }
  if (result.length === 0) {
    throw VaultaError.from('UNSUPPORTED_FORMAT', messages().errors.import.protonEmpty);
  }
  return result;
}

/**
 * Proton Pass exports the folders of a vault as `{ folderId, parentFolderId, name }` (older exports
 * have none). Returns the path of a folder below its vault, e.g. "Banken/Konten", or ''.
 */
function protonFolderPaths(value: unknown): (folderId: string) => string {
  const folders = new Map<string, { name: string; parentId: string }>();
  for (const rawFolder of arrayValue(value)) {
    const folder = asRecord(rawFolder);
    const id = folder === null ? '' : stringValue(folder.folderId);
    if (folder === null || id.length === 0) continue;
    folders.set(id, {
      name: stringValue(folder.name).trim(),
      parentId: stringValue(folder.parentFolderId),
    });
  }
  return (folderId) => {
    const names: string[] = [];
    const seen = new Set<string>();
    let id = folderId;
    let current = folders.get(id);
    // A broken or cyclic parent chain ends the path instead of looping.
    while (current !== undefined && !seen.has(id)) {
      seen.add(id);
      if (current.name.length > 0) names.unshift(current.name);
      id = current.parentId;
      current = folders.get(id);
    }
    return names.join('/');
  };
}

function genericJsonRecords(root: unknown): RawRecord[] {
  const source = asRecord(root);
  const values = Array.isArray(root)
    ? root
    : source !== null && Array.isArray(source.items)
      ? source.items
      : source !== null && Array.isArray(source.entries)
        ? source.entries
        : [];
  if (values.length === 0) {
    throw VaultaError.from('UNSUPPORTED_FORMAT', messages().errors.import.noEntryList);
  }
  return values.flatMap((value) => {
    const record = asRecord(value);
    return record === null ? [] : [record];
  });
}

function detectMapping(columns: readonly string[], format: SupportedImportFormat): ImportMapping {
  const column = (...names: string[]): string => {
    for (const name of names) {
      const found = columns.find((candidate) => normalizeName(candidate) === normalizeName(name));
      if (found !== undefined) return found;
    }
    return '';
  };
  if (format === 'protonpass-csv') {
    return {
      title: 'name',
      username: 'username',
      password: 'password',
      url: 'url',
      note: 'note',
      folder: 'vault',
      tags: '',
    };
  }
  if (format === 'bitwarden-json' || format === 'protonpass-json') {
    return {
      title: 'name',
      username: 'username',
      password: 'password',
      url: 'url',
      note: 'notes',
      folder: 'folder',
      tags: 'tags',
    };
  }
  // English names first, so every export that was recognised before keeps its mapping. German
  // names follow; for username, password and website also the French, Spanish, Italian and Dutch
  // words, which have no other meaning in a password export.
  return {
    title: column('title', 'name', 'hostname', 'Titel', 'Bezeichnung'),
    username: column(
      'username',
      'user name',
      'login_username',
      'login',
      'Benutzername',
      'Benutzer',
      'Nutzername',
      'Anmeldename',
      'Benutzerkennung',
      "Nom d'utilisateur",
      'Identifiant',
      'Nombre de usuario',
      'Usuario',
      'Nome utente',
      'Gebruikersnaam',
      // Last: a file with both a user name and an e-mail column keeps its user names.
      'email',
    ),
    password: column(
      'password',
      'login_password',
      'pwd',
      'Passwort',
      'Kennwort',
      'Mot de passe',
      'Contraseña',
      'Wachtwoord',
    ),
    url: column(
      'url',
      'website',
      'login_uri',
      'hostname',
      'origin',
      'Webseite',
      'Internetseite',
      'Webadresse',
      'Internetadresse',
      'Site web',
      'Sitio web',
      'Sito web',
      // Last: a plain "Adresse" may also be a postal address; the preview shows what it holds.
      'Adresse',
    ),
    note: column(
      'note',
      'notes',
      'extra',
      'comments',
      'Notiz',
      'Notizen',
      'Bemerkung',
      'Bemerkungen',
      'Anmerkung',
      'Anmerkungen',
      'Kommentar',
      'Kommentare',
    ),
    folder: column(
      'folder',
      'group',
      'grouping',
      'vault',
      'category',
      'Ordner',
      'Gruppe',
      'Tresor',
    ),
    tags: column(
      'tags',
      'tag',
      'Schlagwörter',
      'Schlagworte',
      'Schlagwort',
      'Stichwörter',
      'Stichworte',
      'Stichwort',
    ),
  };
}

/**
 * A CSV row holds only its header columns, so a mapped name that matches none of them (for
 * example from a saved mapping of another file) would read nothing. Such a field is shown as
 * not mapped; a match is written exactly as the file spells it. Generic JSON may name nested
 * values and is left as it is.
 */
function resolveMappedColumns(
  mapping: ImportMapping,
  columns: readonly string[],
  format: SupportedImportFormat,
): ImportMapping {
  if (!format.endsWith('-csv') || format === 'protonpass-csv') return mapping;
  const result = { ...mapping };
  for (const key of IMPORT_MAPPING_FIELDS) {
    const name = normalizeName(mapping[key]);
    result[key] =
      name.length === 0 ? '' : (columns.find((column) => normalizeName(column) === name) ?? '');
  }
  return result;
}

function basicWarnings(
  title: string,
  username: string,
  password: string,
  website: string,
): string[] {
  const text = messages().importPreview.warnings;
  const warnings: string[] = [];
  if (title.trim().length === 0) warnings.push(text.titleReplaced);
  if (username.length === 0) warnings.push(text.usernameMissing);
  if (password.length === 0) warnings.push(text.passwordMissing);
  if (website.length === 0) warnings.push(text.websiteMissing);
  return warnings;
}

function importTitle(rawTitle: string, sourceIndex: number, warnings: string[]): string {
  const title = rawTitle.trim();
  if (title.length === 0) return messages().imports.placeholderTitle(sourceIndex + 1);
  const limit = STORED_ENTRY_LABEL_LIMITS.title;
  if (characterCount(title) <= limit) return title;
  warnings.push(messages().importPreview.warnings.titleShortened(limit));
  return truncateCharacters(title, limit).trimEnd();
}

/**
 * Makes a prepared record fit the stored entry: pure labels are shortened with a warning, an
 * unusable TOTP configuration is left out, and any other value beyond a limit of the stored
 * schema turns the record into a row error instead of aborting the whole import later.
 */
function fitToStoredEntry({ prepared, warnings }: PreparedResult): void {
  const { entry } = prepared;
  entry.tags = fitTags(entry.tags, warnings);
  const labelLimit = STORED_ENTRY_LABEL_LIMITS.customFieldLabel;
  entry.customFields = entry.customFields.map((field) => {
    if (characterCount(field.label) <= labelLimit) return field;
    warnings.push(messages().importPreview.warnings.fieldNamesShortened(labelLimit));
    return { ...field, label: truncateCharacters(field.label, labelLimit) };
  });
  if (entry.data.type === 'credential' && entry.data.value.totp !== undefined) {
    const totp = entry.data.value.totp;
    const issuer = truncateCharacters(totp.issuer, STORED_ENTRY_LABEL_LIMITS.totpIssuer);
    const account = truncateCharacters(totp.account, STORED_ENTRY_LABEL_LIMITS.totpAccount);
    if (issuer !== totp.issuer || account !== totp.account) {
      warnings.push(messages().importPreview.warnings.totpLabelShortened);
      entry.data.value.totp = { ...totp, issuer, account };
    }
  }

  let issues = storedEntryIssues(entry);
  if (entry.data.type === 'credential' && issues.some(isTotpIssue)) {
    delete entry.data.value.totp;
    warnings.push(messages().importPreview.warnings.totpOmitted);
    issues = storedEntryIssues(entry);
  }
  const issue = issues[0];
  if (issue !== undefined) throw new ImportRowError(limitMessage(issue));
}

function fitTags(tags: readonly string[], warnings: string[]): string[] {
  const names = tags.map(normalizeTagName).filter((name) => name.length > 0);
  const fitting = names.filter((name) => characterCount(name) <= STORED_ENTRY_LABEL_LIMITS.tagName);
  if (fitting.length < names.length) {
    warnings.push(messages().importPreview.warnings.tagsTooLong);
  }
  const unique = normalizeTags(fitting);
  const limit = STORED_ENTRY_LABEL_LIMITS.tagCount;
  if (unique.length <= limit) return unique;
  warnings.push(messages().importPreview.warnings.tagsLimited(limit));
  return unique.slice(0, limit);
}

/** Checks the record against the exact schema the vault document is written with. */
function storedEntryIssues(entry: EntryInput): StoredEntryIssue[] {
  const stored: VaultEntry = {
    ...entry,
    tags: normalizeTags(entry.tags),
    id: entry.id ?? IMPORT_VALIDATION_ENTRY_ID,
    vaultId: IMPORT_MATCHER_VAULT_ID,
    folderId: null,
    attachments: [],
    lifecycle: entry.lifecycle ?? createDefaultEntryLifecycleMetadata(),
    createdAt: IMPORT_MATCHER_TIMESTAMP,
    updatedAt: IMPORT_MATCHER_TIMESTAMP,
    secretChangedAt: IMPORT_MATCHER_TIMESTAMP,
    lastUsedAt: null,
    deletedAt: null,
  };
  const result = vaultEntryV2Schema.safeParse(stored);
  return result.success ? [] : result.error.issues;
}

function isTotpIssue(issue: StoredEntryIssue): boolean {
  return issue.path[0] === 'data' && issue.path[1] === 'value' && issue.path[2] === 'totp';
}

function limitMessage(issue: StoredEntryIssue): string {
  const text = messages().importPreview.rows;
  if (issue.code !== 'too_big' || issue.origin !== 'string') return text.limitExceeded;
  const path = issue.path.filter((part) => typeof part === 'string').join('.');
  const field = LIMITED_FIELDS[path];
  if (field === undefined) return text.limitExceeded;
  return text.fieldTooLong(field, Number(issue.maximum));
}

/** Counts like the stored schema: in code points, so a surrogate pair is one character. */
function characterCount(value: string): number {
  return Array.from(value).length;
}

function truncateCharacters(value: string, limit: number): string {
  if (characterCount(value) <= limit) return value;
  return Array.from(value).slice(0, limit).join('');
}

function importMatcherEntry(entry: EntryInput, sourceIndex: number): VaultEntry {
  return {
    ...structuredClone(entry),
    id: `import:${sourceIndex}`,
    vaultId: IMPORT_MATCHER_VAULT_ID,
    attachments: [],
    lifecycle: structuredClone(entry.lifecycle ?? createDefaultEntryLifecycleMetadata()),
    createdAt: IMPORT_MATCHER_TIMESTAMP,
    updatedAt: IMPORT_MATCHER_TIMESTAMP,
    secretChangedAt: IMPORT_MATCHER_TIMESTAMP,
    lastUsedAt: null,
    deletedAt: null,
  };
}

function selectDuplicateSource(
  matches: readonly DuplicateCandidate[],
  importedEntry: VaultEntry,
  knownReferences: ReadonlyMap<string, ImportDuplicateSource>,
): string | null {
  const importedReference = duplicateReferenceKey(importedEntry.vaultId, importedEntry.id);
  const sources = matches.flatMap((candidate) =>
    [candidate.left, candidate.right].flatMap((reference) => {
      const key = duplicateReferenceKey(reference.vaultId, reference.entryId);
      if (key === importedReference) return [];
      const source = knownReferences.get(key);
      return source === undefined ? [] : [source];
    }),
  );
  sources.sort(
    (left, right) =>
      Number(left.imported) - Number(right.imported) ||
      left.order - right.order ||
      left.label.localeCompare(right.label, 'en'),
  );
  return sources[0]?.label ?? null;
}

function duplicateReferenceKey(vaultId: string, entryId: string): string {
  return JSON.stringify([vaultId, entryId]);
}

function bitwardenCustomFields(value: unknown): CustomField[] {
  return arrayValue(value).flatMap((item, index) => {
    const field = asRecord(item);
    const label = stringValue(field?.name).trim();
    if (field === null || label.length === 0) return [];
    const type = numberValue(field.type, 0);
    return [
      {
        id: randomUUID(),
        label,
        type:
          type === 2 ? ('boolean' as const) : type === 1 ? ('secret' as const) : ('text' as const),
        value: type === 2 ? parseBoolean(stringValue(field.value)) : stringValue(field.value),
        secret: type === 1,
        searchable: type !== 1,
        order: index,
      },
    ];
  });
}

/** Proton Pass writes the value of an extra field as `data.content` (`data.totpUri` for TOTP). */
function protonCustomFields(value: unknown): CustomField[] {
  return arrayValue(value).flatMap((item, index) => {
    const field = asRecord(item);
    if (field === null) return [];
    const label = readFirst(field, ['fieldName', 'name', 'label']).trim();
    if (label.length === 0) return [];
    const fieldType = readFirst(field, ['type', 'fieldType']).toLowerCase();
    const secret =
      fieldType.includes('hidden') || fieldType.includes('secret') || fieldType.includes('totp');
    return [
      {
        id: randomUUID(),
        label,
        type: secret ? ('secret' as const) : ('text' as const),
        value: readFirst(field, [
          'data',
          'data.content',
          'data.totpUri',
          'data.timestamp',
          'value',
          'content',
        ]),
        secret,
        searchable: !secret,
        order: index,
      },
    ];
  });
}

function protonItemType(value: string): ProtonItemType {
  const type = normalizeName(value);
  if (type.length === 0 || type === 'login') return 'login';
  if (type.includes('note')) return 'note';
  if (type === 'creditcard' || type === 'identity' || type === 'alias') return type;
  return 'other';
}

/**
 * Keeps the content of an item type Kryptris has no form for (Wi-Fi, SSH key, custom item) as
 * hidden fields, so nothing of it is lost; the password itself becomes the entry's password.
 */
function protonUnknownContentFields(content: RawRecord): CustomField[] {
  const fields = Object.entries(content).flatMap(([key, value]): CustomField[] => {
    const text = stringValue(value);
    if (
      text.trim().length === 0 ||
      ['password', 'itempassword', 'type', 'itemtype'].includes(normalizeName(key))
    ) {
      return [];
    }
    return [{ ...textField(key, text), type: 'secret' as const, secret: true, searchable: false }];
  });
  for (const section of arrayValue(content.sections)) {
    fields.push(...protonCustomFields(asRecord(section)?.sectionFields));
  }
  return fields;
}

/** Proton Pass stores the expiry as `YYYY-MM`; older exports used `MMYYYY`. */
function parseProtonExpiry(value: string): { month: number; year: number } | null {
  const isoLike = /^(\d{4})-(\d{1,2})$/u.exec(value);
  const monthFirst = /^(\d{1,2})\/?(\d{4})$/u.exec(value);
  const short = /^(\d{1,2})\/(\d{2})$/u.exec(value);
  const [month, year] =
    isoLike !== null
      ? [Number(isoLike[2]), Number(isoLike[1])]
      : monthFirst !== null
        ? [Number(monthFirst[1]), Number(monthFirst[2])]
        : short !== null
          ? [Number(short[1]), 2000 + Number(short[2])]
          : [0, 0];
  return month >= 1 && month <= 12 && year >= 1 ? { month, year } : null;
}

const PROTON_CARD_TYPES: Readonly<Record<number, string>> = {
  2: 'Visa',
  3: 'Mastercard',
  4: 'American Express',
};

function protonCardType(value: unknown): string {
  const text = stringValue(value).trim();
  return /^\d+$/u.test(text) ? (PROTON_CARD_TYPES[Number(text)] ?? '') : text;
}

type ProtonIdentityField = keyof Messages['imports']['identityFields'];

/** Proton Pass identity fields named by a service; the label is the service's own name. */
const PROTON_IDENTITY_SERVICE_FIELDS = {
  xHandle: 'X',
  linkedin: 'LinkedIn',
  reddit: 'Reddit',
  facebook: 'Facebook',
  yahoo: 'Yahoo',
  instagram: 'Instagram',
} as const;
type ProtonIdentityServiceField = keyof typeof PROTON_IDENTITY_SERVICE_FIELDS;

/**
 * Proton Pass identity fields without a place in the Kryptris form, kept as text fields in this
 * order. Their labels are created in the language of the import.
 */
const PROTON_IDENTITY_TEXT_FIELDS: ReadonlyArray<ProtonIdentityField | ProtonIdentityServiceField> =
  [
    'gender',
    'organization',
    'floor',
    'county',
    'licenseNumber',
    'website',
    'xHandle',
    'linkedin',
    'reddit',
    'facebook',
    'yahoo',
    'instagram',
    'company',
    'jobTitle',
    'personalWebsite',
  ];

function protonIdentityLabel(key: ProtonIdentityField | ProtonIdentityServiceField): string {
  return key in PROTON_IDENTITY_SERVICE_FIELDS
    ? PROTON_IDENTITY_SERVICE_FIELDS[key as ProtonIdentityServiceField]
    : messages().imports.identityFields[key as ProtonIdentityField];
}

function protonIdentity(content: RawRecord): {
  value: Extract<EntryInput['data'], { type: 'identity' }>['value'];
  fields: CustomField[];
} {
  const text = (key: string): string => readFirst(content, [key]).trim();
  const fullName = text('fullName');
  const names = [text('firstName'), text('middleName'), text('lastName')];
  const fields: CustomField[] = [];
  if (names.every((name) => name.length === 0)) names[0] = fullName;
  else if (fullName.length > 0 && fullName !== compact(names).join(' ')) {
    fields.push(textField(messages().imports.labels.fullName, fullName));
  }
  for (const key of PROTON_IDENTITY_TEXT_FIELDS) {
    const value = text(key);
    if (value.length > 0) fields.push(textField(protonIdentityLabel(key), value));
  }
  for (const key of [
    'extraPersonalDetails',
    'extraAddressDetails',
    'extraContactDetails',
    'extraWorkDetails',
  ]) {
    fields.push(...protonCustomFields(content[key]));
  }
  for (const section of arrayValue(content.extraSections)) {
    fields.push(...protonCustomFields(asRecord(section)?.sectionFields));
  }
  const address = {
    street: text('streetAddress'),
    postalCode: text('zipOrPostalCode'),
    city: text('city'),
    region: text('stateOrProvince'),
    country: text('countryOrRegion'),
  };
  return {
    value: {
      salutation: '',
      firstName: names[0] ?? '',
      middleName: names[1] ?? '',
      lastName: names[2] ?? '',
      birthDate: text('birthdate'),
      emails: compact([text('email'), text('workEmail')]),
      phones: compact([text('phoneNumber'), text('secondPhoneNumber'), text('workPhoneNumber')]),
      addresses: Object.values(address).some(Boolean)
        ? [{ id: randomUUID(), label: messages().imports.labels.address, ...address }]
        : [],
      idNumber: '',
      passportNumber: text('passportNumber'),
      taxNumber: text('socialSecurityNumber'),
    },
    fields,
  };
}

function textField(label: string, value: string): CustomField {
  return {
    id: randomUUID(),
    label,
    type: 'text',
    value,
    secret: false,
    searchable: true,
    order: 0,
  };
}

function numberFields(fields: readonly CustomField[]): CustomField[] {
  return fields.map((field, order) => ({ ...field, order }));
}

function formatAddress(identity: RawRecord): string {
  return compact([
    stringValue(identity.address1),
    stringValue(identity.address2),
    [stringValue(identity.postalCode), stringValue(identity.city)].filter(Boolean).join(' '),
    stringValue(identity.state),
    stringValue(identity.country),
  ]).join('\n');
}

function readColumn(record: RawRecord, column: string): string {
  if (column.length === 0) return '';
  const direct = Object.entries(record).find(
    ([key]) => normalizeName(key) === normalizeName(column),
  );
  if (direct !== undefined) return stringValue(direct[1]);
  let current: unknown = record;
  for (const part of column.split('.')) {
    const object = asRecord(current);
    if (object === null) return '';
    const pair = Object.entries(object).find(([key]) => normalizeName(key) === normalizeName(part));
    if (pair === undefined) return '';
    current = pair[1];
  }
  return stringValue(current);
}

function readFirst(record: RawRecord, names: readonly string[]): string {
  for (const name of names) {
    const value = readColumn(record, name);
    if (value.length > 0) return value;
  }
  return '';
}

function collectColumns(records: readonly RawRecord[]): string[] {
  return [...new Set(records.slice(0, 100).flatMap((record) => Object.keys(record)))]
    .filter((column) => !column.startsWith('__'))
    .sort((left, right) => left.localeCompare(right, 'de'));
}

function collectionValues(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const object = asRecord(value);
  return object === null ? [] : Object.values(object);
}

function parseJsonRecord(value: string): RawRecord | null {
  try {
    return asRecord(JSON.parse(value));
  } catch {
    return null;
  }
}

function parseJsonList(value: string): unknown[] {
  if (value.trim().length === 0) return [];
  try {
    return arrayValue(JSON.parse(value));
  } catch {
    return [];
  }
}

function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asRecord(value: unknown): RawRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RawRecord)
    : null;
}

function stringValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function numberValue(value: unknown, fallback: number): number {
  const parsed = typeof value === 'number' ? value : Number.parseInt(stringValue(value), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  return ['1', 'true', 'yes', 'ja', 'y'].includes(stringValue(value).trim().toLowerCase());
}

function splitTags(value: string): string[] {
  return [
    ...new Set(
      value
        .split(/[,;|]/u)
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  ];
}

function compact(values: readonly string[]): string[] {
  return values.map((value) => value.trim()).filter(Boolean);
}

/**
 * Compares column names without case, spaces or punctuation. Umlauts and ß are spelled out as in
 * ASCII exports ("Schlagwörter" and "Schlagwoerter" are the same column) and other accents are
 * dropped ("Contraseña" and "Contrasena"), so they do not simply vanish from the name.
 */
function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFC')
    .replace(/ä/gu, 'ae')
    .replace(/ö/gu, 'oe')
    .replace(/ü/gu, 'ue')
    .replace(/ß/gu, 'ss')
    .normalize('NFD')
    .replace(/[^a-z0-9]/gu, '');
}

function sanitizeSourceName(value: string): string {
  const name =
    value
      .split(/[\\/]/u)
      .pop()
      ?.split('')
      .filter((character) => {
        const code = character.charCodeAt(0);
        return code > 31 && code !== 127;
      })
      .join('')
      .trim() ?? '';
  return name.slice(0, 120);
}

/** Read when a preview is built, so a remap after a language switch uses the current language. */
function displaySourceName(name: string): string {
  return name || messages().importPreview.sourceFallback;
}

function ensureSafeSize(content: string): void {
  if (Buffer.byteLength(content, 'utf8') > MAX_IMPORT_BYTES) {
    throw new VaultaError(
      'FILE_TOO_LARGE',
      messages().errors.import.fileTooLarge.message(MAX_IMPORT_BYTES / BYTES_PER_MEGABYTE),
    );
  }
}

function invalid(text: ErrorText): VaultaError {
  return VaultaError.from('INVALID_INPUT', text);
}
