import { VaultaError } from '../../shared/errors';
import { messages } from '../../shared/i18n';
import type {
  DisplayField,
  EntryDetail,
  EntryListQuery,
  EntrySummary,
  SecurityFinding,
  SecurityReport,
  SecuritySeverity,
  SmartViewKind,
  VaultEntry,
} from '../../shared/models';
import { normalizeTagKey } from '../../shared/tags';
import { entrySubtitle } from './entry-utils';
import { EntryLifecycleService } from './entry-lifecycle-service';
import { SecurityCheckService } from './security-check-service';

const SEVERITY_ORDER: Record<SecuritySeverity, number> = {
  good: 0,
  info: 1,
  warning: 2,
  critical: 3,
};

/**
 * Internal execution controls for a potentially large entry-list request.
 * They are deliberately supplied by the main-process caller: renderers never
 * receive decrypted entries or influence the authorization checkpoint.
 */
export interface EntryViewListAsyncOptions {
  readonly assertAuthorized?: () => void;
  readonly batchSize?: number;
  readonly yieldControl?: () => Promise<void>;
}

interface ResolvedEntryViewListAsyncOptions {
  readonly assertAuthorized: () => void;
  readonly batchSize: number;
  readonly yieldControl: () => Promise<void>;
}

const ASYNC_BATCH_SIZE = 10;
const DAY_MS = 24 * 60 * 60 * 1_000;
// One shared collator: localeCompare with options builds a new one for every comparison.
const TITLE_COLLATOR = new Intl.Collator('de', { sensitivity: 'base' });

function text(
  path: string,
  label: string,
  value: string | number | boolean,
  options: Partial<Pick<DisplayField, 'kind' | 'secret' | 'copyable' | 'openable'>> = {},
): DisplayField {
  const serialized = String(value);
  const secret = options.secret ?? false;
  const field: DisplayField = {
    path,
    label,
    kind: options.kind ?? (typeof value === 'boolean' ? 'boolean' : 'text'),
    secret,
    copyable: options.copyable ?? serialized.length > 0,
    openable: options.openable ?? false,
  };
  if (secret) field.empty = serialized.length === 0;
  else field.value = serialized;
  return field;
}

function safeHttps(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function fieldsForEntry(entry: VaultEntry): DisplayField[] {
  // Read when the detail is built: a language switch shows the next detail in the new language.
  const names = messages().entryEditor.fields;
  const labels = messages().entryDetail.labels;
  const fields: DisplayField[] = [];
  switch (entry.data.type) {
    case 'credential': {
      fields.push(text('data.username', labels.username, entry.data.value.username));
      fields.push(
        text('data.password', names.password, entry.data.value.password, { secret: true }),
      );
      entry.data.value.websites.forEach((website, index) =>
        fields.push(
          text(
            `data.websites.${index}`,
            index === 0 ? labels.website : labels.websiteNumbered(index + 1),
            website,
            {
              kind: 'url',
              openable: safeHttps(website),
            },
          ),
        ),
      );
      entry.data.value.appNames.forEach((appName, index) =>
        fields.push(
          text(
            `data.appNames.${index}`,
            index === 0 ? labels.app : labels.appNumbered(index + 1),
            appName,
          ),
        ),
      );
      break;
    }
    case 'secure-note':
      fields.push(
        text('data.markdown', names.content, entry.data.value.markdown, { kind: 'markdown' }),
      );
      break;
    case 'credit-card':
      fields.push(text('data.cardName', names.cardName, entry.data.value.cardName));
      fields.push(text('data.cardholder', names.cardholder, entry.data.value.cardholder));
      fields.push(text('data.number', names.cardNumber, entry.data.value.number, { secret: true }));
      fields.push(
        text(
          'data.expiry',
          names.expiryDate,
          entry.data.value.expiryMonth > 0
            ? `${String(entry.data.value.expiryMonth).padStart(2, '0')}/${entry.data.value.expiryYear}`
            : '',
          { kind: 'date' },
        ),
      );
      fields.push(text('data.cvc', names.cvc, entry.data.value.cvc, { secret: true }));
      fields.push(text('data.pin', names.pin, entry.data.value.pin, { secret: true }));
      fields.push(text('data.issuer', names.issuer, entry.data.value.issuer));
      fields.push(text('data.cardType', names.cardType, entry.data.value.cardType));
      fields.push(
        text('data.billingAddress', names.billingAddress, entry.data.value.billingAddress, {
          kind: 'multiline',
        }),
      );
      fields.push(text('data.servicePhone', names.servicePhone, entry.data.value.servicePhone));
      fields.push(
        text('data.website', labels.website, entry.data.value.website, {
          kind: 'url',
          openable: safeHttps(entry.data.value.website),
        }),
      );
      break;
    case 'identity': {
      fields.push(text('data.salutation', names.salutation, entry.data.value.salutation));
      fields.push(text('data.firstName', names.firstName, entry.data.value.firstName));
      fields.push(text('data.middleName', names.middleName, entry.data.value.middleName));
      fields.push(text('data.lastName', names.lastName, entry.data.value.lastName));
      fields.push(
        text('data.birthDate', names.birthDate, entry.data.value.birthDate, { kind: 'date' }),
      );
      entry.data.value.emails.forEach((email, index) =>
        fields.push(
          text(
            `data.emails.${index}`,
            index === 0 ? labels.email : labels.emailNumbered(index + 1),
            email,
          ),
        ),
      );
      entry.data.value.phones.forEach((phone, index) =>
        fields.push(
          text(
            `data.phones.${index}`,
            index === 0 ? labels.phone : labels.phoneNumbered(index + 1),
            phone,
          ),
        ),
      );
      entry.data.value.addresses.forEach((address, index) =>
        fields.push(
          text(
            `data.addresses.${index}`,
            address.label || labels.address(index + 1),
            [
              address.street,
              `${address.postalCode} ${address.city}`.trim(),
              address.region,
              address.country,
            ]
              .filter(Boolean)
              .join('\n'),
            { kind: 'multiline' },
          ),
        ),
      );
      fields.push(
        text('data.idNumber', names.idNumber, entry.data.value.idNumber, { secret: true }),
      );
      fields.push(
        text('data.passportNumber', names.passportNumber, entry.data.value.passportNumber, {
          secret: true,
        }),
      );
      fields.push(
        text('data.taxNumber', labels.taxData, entry.data.value.taxNumber, { secret: true }),
      );
      break;
    }
    case 'wifi':
      fields.push(text('data.ssid', names.ssid, entry.data.value.ssid));
      fields.push(
        text('data.password', names.password, entry.data.value.password, { secret: true }),
      );
      // The stored enum value stays as it is; only its display is translated (ADR 0013).
      fields.push(
        text(
          'data.security',
          names.wifiSecurity,
          messages().wifiSecurity[entry.data.value.security],
        ),
      );
      fields.push(text('data.hidden', names.hiddenNetwork, entry.data.value.hidden));
      fields.push(text('data.routerAddress', names.routerAddress, entry.data.value.routerAddress));
      fields.push(
        text('data.routerUsername', names.routerUsername, entry.data.value.routerUsername),
      );
      break;
    case 'software-license':
      fields.push(text('data.product', names.product, entry.data.value.product));
      fields.push(text('data.manufacturer', names.manufacturer, entry.data.value.manufacturer));
      fields.push(text('data.version', names.version, entry.data.value.version));
      fields.push(
        text('data.licenseKey', names.licenseKey, entry.data.value.licenseKey, { secret: true }),
      );
      fields.push(text('data.licensedTo', names.licensedTo, entry.data.value.licensedTo));
      fields.push(
        text('data.purchaseDate', names.purchaseDate, entry.data.value.purchaseDate, {
          kind: 'date',
        }),
      );
      fields.push(
        text('data.activationDate', names.activationDate, entry.data.value.activationDate, {
          kind: 'date',
        }),
      );
      fields.push(
        text('data.expiryDate', names.expiryDate, entry.data.value.expiryDate, { kind: 'date' }),
      );
      fields.push(text('data.orderNumber', names.orderNumber, entry.data.value.orderNumber));
      fields.push(
        text('data.downloadUrl', names.downloadUrl, entry.data.value.downloadUrl, {
          kind: 'url',
          openable: safeHttps(entry.data.value.downloadUrl),
        }),
      );
      fields.push(text('data.purchasePrice', names.purchasePrice, entry.data.value.purchasePrice));
      break;
    case 'ssh-key':
      fields.push(text('data.host', names.host, entry.data.value.host));
      fields.push(text('data.port', names.port, entry.data.value.port));
      fields.push(text('data.username', labels.username, entry.data.value.username));
      fields.push(text('data.keyType', names.keyType, entry.data.value.keyType));
      fields.push(text('data.fingerprint', names.fingerprint, entry.data.value.fingerprint));
      fields.push(
        text('data.publicKey', names.publicKey, entry.data.value.publicKey, {
          kind: 'multiline',
        }),
      );
      fields.push(
        text('data.privateKey', names.privateKey, entry.data.value.privateKey, {
          kind: 'multiline',
          secret: true,
        }),
      );
      fields.push(
        text('data.passphrase', names.passphrase, entry.data.value.passphrase, { secret: true }),
      );
      break;
    case 'file':
    case 'custom':
      fields.push(
        text('data.description', names.description, entry.data.value.description, {
          kind: 'multiline',
        }),
      );
      break;
  }

  for (const custom of [...entry.customFields].sort((left, right) => left.order - right.order)) {
    fields.push(
      text(`custom.${custom.id}`, custom.label, custom.value, {
        kind:
          custom.type === 'url'
            ? 'url'
            : custom.type === 'date'
              ? 'date'
              : custom.type === 'boolean'
                ? 'boolean'
                : custom.type === 'text' && String(custom.value).includes('\n')
                  ? 'multiline'
                  : custom.type === 'secret'
                    ? 'secret'
                    : 'text',
        secret: custom.secret || custom.type === 'secret',
        openable: custom.type === 'url' && safeHttps(String(custom.value)),
      }),
    );
  }
  return fields.filter((field) => field.secret || (field.value ?? '').length > 0);
}

function entrySearchText(entry: VaultEntry): string {
  const parts = [entry.title, entry.note, ...entry.tags];
  switch (entry.data.type) {
    case 'credential':
      parts.push(
        entry.data.value.username,
        ...entry.data.value.websites,
        ...entry.data.value.appNames,
      );
      break;
    case 'secure-note':
      parts.push(entry.data.value.markdown);
      break;
    case 'credit-card':
      parts.push(
        entry.data.value.cardName,
        entry.data.value.cardholder,
        entry.data.value.issuer,
        entry.data.value.cardType,
      );
      break;
    case 'identity':
      parts.push(
        entry.data.value.firstName,
        entry.data.value.lastName,
        ...entry.data.value.emails,
        ...entry.data.value.phones,
      );
      break;
    case 'wifi':
      parts.push(
        entry.data.value.ssid,
        entry.data.value.routerAddress,
        entry.data.value.routerUsername,
      );
      break;
    case 'software-license':
      parts.push(entry.data.value.product, entry.data.value.manufacturer, entry.data.value.version);
      break;
    case 'ssh-key':
      parts.push(entry.data.value.host, entry.data.value.username, entry.data.value.fingerprint);
      break;
    case 'file':
    case 'custom':
      parts.push(entry.data.value.description);
      break;
  }
  parts.push(
    ...entry.customFields.filter((field) => field.searchable).map((field) => String(field.value)),
  );
  return parts.join('\n').normalize('NFKC').toLocaleLowerCase('de');
}

function highestSeverity(findings: SecurityFinding[]): SecuritySeverity {
  return findings.reduce<SecuritySeverity>(
    (highest, finding) =>
      SEVERITY_ORDER[finding.severity] > SEVERITY_ORDER[highest] ? finding.severity : highest,
    'good',
  );
}

function toEntrySummary(entry: VaultEntry, securityState: SecuritySeverity): EntrySummary {
  return {
    id: entry.id,
    vaultId: entry.vaultId,
    type: entry.data.type,
    title: entry.title,
    subtitle: entrySubtitle(entry),
    favorite: entry.favorite,
    tags: [...entry.tags],
    folderId: entry.folderId,
    securityState,
    updatedAt: entry.updatedAt,
    lastUsedAt: entry.lastUsedAt,
    deletedAt: entry.deletedAt,
  };
}

export class EntryViewService {
  private readonly securityReports = new Map<string, SecurityReport>();
  private readonly pendingSecurityReports = new Map<string, Promise<SecurityReport>>();
  private securityReportGeneration = 0;

  public constructor(
    private readonly security = new SecurityCheckService(),
    private readonly now: () => Date = () => new Date(),
    private readonly lifecycle = new EntryLifecycleService(),
  ) {}

  public clearCaches(): void {
    this.securityReportGeneration += 1;
    this.securityReports.clear();
    this.pendingSecurityReports.clear();
  }

  /**
   * Lists large vaults without monopolising Electron's main-process event loop.
   * Every yield is immediately followed by the supplied authorization check so
   * locking invalidates an in-flight result.
   */
  public async listAsync(
    entries: readonly VaultEntry[],
    query: EntryListQuery,
    options: EntryViewListAsyncOptions = {},
  ): Promise<EntrySummary[]> {
    const execution = resolveAsyncOptions(options);
    execution.assertAuthorized();
    const report = await this.securityReportForAsync(entries, execution);
    execution.assertAuthorized();

    const findingsByEntry = new Map<string, SecurityFinding[]>();
    for (let index = 0; index < report.findings.length; index += 1) {
      execution.assertAuthorized();
      const finding = report.findings[index]!;
      const existing = findingsByEntry.get(finding.entryId) ?? [];
      existing.push(finding);
      findingsByEntry.set(finding.entryId, existing);
      if (isBatchBoundary(index, execution)) await checkpoint(execution);
    }
    execution.assertAuthorized();

    const normalizedSearch = query.search.trim().normalize('NFKC').toLocaleLowerCase('de');
    const matchingEntries: VaultEntry[] = [];
    for (let index = 0; index < entries.length; index += 1) {
      execution.assertAuthorized();
      const entry = entries[index]!;
      const deleted = entry.deletedAt !== null;
      const severity = highestSeverity(findingsByEntry.get(entry.id) ?? []);
      const matches =
        !(query.view === 'trash' ? !deleted : deleted) &&
        !(query.view === 'favorites' && !entry.favorite) &&
        !(query.view === 'recent' && entry.lastUsedAt === null) &&
        !(query.types.length > 0 && !query.types.includes(entry.data.type)) &&
        !(
          query.tags.length > 0 &&
          !query.tags.every((tag) =>
            entry.tags.some((entryTag) => normalizeTagKey(entryTag) === normalizeTagKey(tag)),
          )
        ) &&
        !(query.folderId !== null && entry.folderId !== query.folderId) &&
        matchesSmartView(entry, query.smartView ?? null, this.now(), this.lifecycle) &&
        !(query.security.length > 0 && !query.security.includes(severity)) &&
        (normalizedSearch.length === 0 || entrySearchText(entry).includes(normalizedSearch));
      if (matches) {
        matchingEntries.push(entry);
      }
      if (isBatchBoundary(index, execution)) await checkpoint(execution);
    }
    execution.assertAuthorized();

    matchingEntries.sort((left, right) => {
      if (query.view === 'recent') {
        return (right.lastUsedAt ?? '').localeCompare(left.lastUsedAt ?? '');
      }
      if (query.smartView === 'recently-changed') {
        return right.updatedAt.localeCompare(left.updatedAt);
      }
      return TITLE_COLLATOR.compare(left.title, right.title);
    });
    execution.assertAuthorized();

    const summaries: EntrySummary[] = [];
    for (let index = 0; index < matchingEntries.length; index += 1) {
      execution.assertAuthorized();
      const entry = matchingEntries[index]!;
      summaries.push(toEntrySummary(entry, highestSeverity(findingsByEntry.get(entry.id) ?? [])));
      if (isBatchBoundary(index, execution)) await checkpoint(execution);
    }
    execution.assertAuthorized();
    return summaries;
  }

  /**
   * Summarises one entry with the security state the whole vault's report
   * assigns to it, so findings that depend on other entries (reused passwords)
   * are included. The report is the cached, coalesced one that listAsync uses:
   * a valid report is reused and a missing one is computed once for both.
   * An entry outside the report (trashed or no longer in the vault) is 'good',
   * exactly as the trash list shows it.
   */
  public async summaryAsync(
    entry: VaultEntry,
    vaultEntries: readonly VaultEntry[],
    options: EntryViewListAsyncOptions = {},
  ): Promise<EntrySummary> {
    const execution = resolveAsyncOptions(options);
    execution.assertAuthorized();
    const report = await this.securityReportForAsync(vaultEntries, execution);
    execution.assertAuthorized();
    return toEntrySummary(
      entry,
      highestSeverity(report.findings.filter((finding) => finding.entryId === entry.id)),
    );
  }

  /**
   * Returns the security report for a vault's active entries from the cached,
   * coalesced scan behind listAsync and summaryAsync, so a scan requested next
   * to a list of the same revision costs one computation instead of two.
   * A cached report is returned unchanged: generatedAt is the moment it was
   * computed, and its time-dependent findings (rotation, expiry reminder, age)
   * are as of that moment, exactly the state the list shows. It is valid for
   * the UTC day it was computed on, the unit rotation and reminder dates are
   * due in, so a session that stays unlocked overnight sees what became due.
   * The report is shared with the cache and must not be modified by the caller.
   */
  public async securityReportAsync(
    entries: readonly VaultEntry[],
    options: EntryViewListAsyncOptions = {},
  ): Promise<SecurityReport> {
    const execution = resolveAsyncOptions(options);
    execution.assertAuthorized();
    const report = await this.securityReportForAsync(entries, execution);
    execution.assertAuthorized();
    return report;
  }

  private async securityReportForAsync(
    entries: readonly VaultEntry[],
    options: ResolvedEntryViewListAsyncOptions,
  ): Promise<SecurityReport> {
    const now = this.now();
    const { activeEntries, revision } = securityReportInput(entries, now);
    options.assertAuthorized();
    const cached = this.securityReports.get(revision);
    if (cached !== undefined) {
      options.assertAuthorized();
      return cached;
    }

    const pending =
      this.pendingSecurityReports.get(revision) ??
      this.startSecurityReportScan(activeEntries, revision, now, options);
    const report = await pending;
    options.assertAuthorized();
    return report;
  }

  private startSecurityReportScan(
    activeEntries: readonly VaultEntry[],
    revision: string,
    now: Date,
    options: ResolvedEntryViewListAsyncOptions,
  ): Promise<SecurityReport> {
    const generation = this.securityReportGeneration;
    const pending = this.scanAndCacheSecurityReport(
      activeEntries,
      revision,
      now,
      generation,
      options,
    ).finally(() => {
      if (this.pendingSecurityReports.get(revision) === pending) {
        this.pendingSecurityReports.delete(revision);
      }
    });
    this.pendingSecurityReports.set(revision, pending);
    return pending;
  }

  private async scanAndCacheSecurityReport(
    activeEntries: readonly VaultEntry[],
    revision: string,
    now: Date,
    generation: number,
    options: ResolvedEntryViewListAsyncOptions,
  ): Promise<SecurityReport> {
    const report = await this.security.scanAsync(activeEntries, {
      now,
      assertAuthorized: options.assertAuthorized,
      batchSize: options.batchSize,
      yieldControl: options.yieldControl,
    });
    // Do not retain findings if the vault was locked or invalidated while the
    // scanner yielded. A caller that waited on a shared request checks again.
    options.assertAuthorized();
    if (generation !== this.securityReportGeneration) {
      throw VaultaError.from('CANCELLED', messages().errors.entries.listInvalidated);
    }
    this.securityReports.clear();
    this.securityReports.set(revision, report);
    options.assertAuthorized();
    return report;
  }

  public detail(entry: VaultEntry): EntryDetail {
    return {
      id: entry.id,
      vaultId: entry.vaultId,
      type: entry.data.type,
      title: entry.title,
      favorite: entry.favorite,
      tags: [...entry.tags],
      folderId: entry.folderId,
      note: entry.note,
      fields: fieldsForEntry(entry),
      attachments: entry.attachments.map((attachment) => ({ ...attachment })),
      lifecycle: { ...entry.lifecycle },
      totpConfigured: entry.data.type === 'credential' && entry.data.value.totp !== undefined,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      deletedAt: entry.deletedAt,
    };
  }

  public fieldValue(entry: VaultEntry, fieldPath: string): string {
    const field = fieldsForEntry(entry).find((candidate) => candidate.path === fieldPath);
    if (field === undefined)
      throw VaultaError.from('NOT_FOUND', messages().errors.entries.fieldNotFound);
    if (fieldPath.startsWith('custom.')) {
      const custom = entry.customFields.find((candidate) => `custom.${candidate.id}` === fieldPath);
      if (custom === undefined)
        throw VaultaError.from('NOT_FOUND', messages().errors.entries.fieldNotFound);
      return typeof custom.value === 'boolean'
        ? custom.value
          ? messages().entryDetail.yes
          : messages().entryDetail.no
        : String(custom.value);
    }
    return this.dataFieldValue(entry, fieldPath);
  }

  private dataFieldValue(entry: VaultEntry, path: string): string {
    if (path === 'data.expiry' && entry.data.type === 'credit-card') {
      return `${String(entry.data.value.expiryMonth).padStart(2, '0')}/${entry.data.value.expiryYear}`;
    }
    if (path === 'data.security' && entry.data.type === 'wifi') {
      // Copies what the detail shows, like the Yes/No of a boolean field.
      return messages().wifiSecurity[entry.data.value.security];
    }
    if (path.startsWith('data.addresses.') && entry.data.type === 'identity') {
      const index = Number(path.split('.')[2]);
      const address = entry.data.value.addresses[index];
      if (address === undefined)
        throw VaultaError.from('NOT_FOUND', messages().errors.entries.addressNotFound);
      return [
        address.street,
        `${address.postalCode} ${address.city}`.trim(),
        address.region,
        address.country,
      ]
        .filter(Boolean)
        .join('\n');
    }
    const parts = path.split('.');
    if (parts[0] !== 'data')
      throw VaultaError.from('INVALID_INPUT', messages().errors.entries.fieldPathInvalid);
    const key = parts[1];
    if (key === undefined || !Object.prototype.hasOwnProperty.call(entry.data.value, key)) {
      throw VaultaError.from('NOT_FOUND', messages().errors.entries.fieldNotFound);
    }
    const raw = (entry.data.value as unknown as Record<string, unknown>)[key];
    if (Array.isArray(raw)) {
      const index = Number(parts[2]);
      const values: unknown[] = raw;
      const value: unknown = values[index];
      if (typeof value !== 'string')
        throw VaultaError.from('NOT_FOUND', messages().errors.entries.fieldNotFound);
      return value;
    }
    if (typeof raw === 'string' || typeof raw === 'number') return String(raw);
    if (typeof raw === 'boolean')
      return raw ? messages().entryDetail.yes : messages().entryDetail.no;
    throw VaultaError.from('NOT_FOUND', messages().errors.entries.fieldNotFound);
  }
}

function matchesSmartView(
  entry: VaultEntry,
  view: SmartViewKind | null,
  now: Date,
  lifecycle: EntryLifecycleService,
): boolean {
  switch (view) {
    case null:
      return true;
    case 'recently-changed': {
      const updatedAt = Date.parse(entry.updatedAt);
      const age = now.getTime() - updatedAt;
      return Number.isFinite(updatedAt) && age >= 0 && age <= 30 * 24 * 60 * 60 * 1_000;
    }
    case 'without-folder':
      return entry.folderId === null;
    case 'without-tags':
      return entry.tags.length === 0;
    case 'rotation-due':
      return lifecycle.status(entry, now).rotationDue;
    case 'without-two-factor':
      return lifecycle.status(entry, now).twoFactorMissing;
    case 'with-attachments':
      return entry.attachments.length > 0;
  }
}

function securityReportInput(
  entries: readonly VaultEntry[],
  now: Date,
): {
  readonly activeEntries: VaultEntry[];
  readonly revision: string;
} {
  const activeEntries = entries.filter((entry) => entry.deletedAt === null);
  const entryRevision = activeEntries
    .map(
      (entry) =>
        `${entry.id}:${entry.updatedAt}:${entry.secretChangedAt}:${JSON.stringify(entry.lifecycle)}`,
    )
    .sort()
    .join('|');
  // Findings also depend on the date: a report from an earlier UTC day is recomputed.
  const revision = `${Math.floor(now.getTime() / DAY_MS)}|${entryRevision}`;
  return { activeEntries, revision };
}

function resolveAsyncOptions(
  options: EntryViewListAsyncOptions,
): ResolvedEntryViewListAsyncOptions {
  const batchSize = options.batchSize ?? ASYNC_BATCH_SIZE;
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 10_000) {
    throw VaultaError.from('INVALID_INPUT', messages().errors.entries.listBatchSize);
  }
  return {
    assertAuthorized: options.assertAuthorized ?? (() => undefined),
    batchSize,
    yieldControl: options.yieldControl ?? yieldToEventLoop,
  };
}

function isBatchBoundary(index: number, options: ResolvedEntryViewListAsyncOptions): boolean {
  return (index + 1) % options.batchSize === 0;
}

async function checkpoint(options: ResolvedEntryViewListAsyncOptions): Promise<void> {
  await options.yieldControl();
  options.assertAuthorized();
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}
