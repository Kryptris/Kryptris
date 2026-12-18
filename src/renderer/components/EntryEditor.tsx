import {
  ArrowDown,
  ArrowUp,
  ImagePlus,
  Plus,
  Save,
  Sparkles,
  ScanLine,
  Trash2,
} from 'lucide-react';
import type { FormEvent, ReactNode, Ref } from 'react';
import { useEffect, useId, useRef, useState } from 'react';

import {
  ENTRY_TYPES,
  WIFI_SECURITY_VALUES,
  createDefaultEntryLifecycleMetadata,
  type CustomField,
  type CustomFieldType,
  type EntryInput,
  type EntrySummary,
  type EntryType,
  type Folder,
  type IdentityAddress,
} from '../../shared/models';
import { useMessages } from '../i18n';
import type { Notify } from '../types';
import { type ErrorDetail, createEmptyEntry, describeError, newCustomField } from '../utils';
import { SecretGenerator } from './SecretGenerator';
import {
  Button,
  Disclosure,
  Field,
  IconButton,
  InlineNotice,
  Modal,
  PasswordInput,
  PasswordMeter,
} from './ui';

/** Mounted once per opening (keyed by the caller), so its state always starts from `initial`. */
interface EntryEditorProps {
  vaultId: string;
  entryId?: string;
  initial?: EntryInput;
  initialType: EntryType;
  knownFolders: Folder[];
  notify: Notify;
  /** Holds announced changes back until the saved entry is shown (see useVaultData). */
  holdRefresh: () => () => void;
  onClose: () => void;
  onSaved: (entry: EntrySummary) => void;
}

type EntryMutator = (entry: EntryInput) => void;

type SectionId = 'totp' | 'tags' | 'note' | 'more' | 'custom-fields' | 'lifecycle';

const SECTION_TITLES: Record<Exclude<SectionId, 'custom-fields'>, string> = {
  totp: 'Zwei-Faktor (TOTP)',
  tags: 'Tags & Favorit',
  note: 'Notiz',
  more: 'Weitere Angaben',
  lifecycle: 'Lebenszyklus & Rotation',
};

/** More own fields than this stay closed on opening; their editors render on expand (RS-7). */
const OPEN_CUSTOM_FIELDS_LIMIT = 10;

const EXPIRY_TYPES: readonly EntryType[] = ['credit-card', 'software-license', 'file'];

/** Types that show the folder with their first fields; the others under "Weitere Angaben". */
const FOLDER_UP_FRONT: readonly EntryType[] = ['credential', 'credit-card', 'secure-note'];

/** The values of each type under "Weitere Angaben" (everything but its first fields). */
const MORE_KEYS: Record<EntryType, readonly string[]> = {
  credential: ['appNames'],
  'secure-note': [],
  'credit-card': [
    'cardName',
    'issuer',
    'pin',
    'cardType',
    'servicePhone',
    'website',
    'billingAddress',
  ],
  identity: [
    'salutation',
    'middleName',
    'birthDate',
    'idNumber',
    'passportNumber',
    'taxNumber',
    'addresses',
  ],
  wifi: ['routerAddress', 'routerUsername', 'hidden'],
  'software-license': [
    'manufacturer',
    'version',
    'orderNumber',
    'purchaseDate',
    'activationDate',
    'expiryDate',
    'downloadUrl',
    'purchasePrice',
  ],
  'ssh-key': ['port', 'keyType', 'fingerprint', 'publicKey'],
  file: [],
  custom: [],
};

export function EntryEditor({
  vaultId,
  entryId,
  initial,
  initialType,
  knownFolders,
  notify,
  holdRefresh,
  onClose,
  onSaved,
}: EntryEditorProps) {
  const m = useMessages();
  const [entry, setEntry] = useState<EntryInput>(() =>
    initial ? structuredClone(initial) : createEmptyEntry(initialType),
  );
  // What the editor opened with; a close request compares the input against it (dirty guard).
  const [pristine, setPristine] = useState(() => JSON.stringify(entry));
  const [expanded, setExpanded] = useState(() => initiallyExpanded(entry, initial !== undefined));
  const [discardOpen, setDiscardOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | ErrorDetail | null>(null);
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const formId = useId();
  const errorRef = useRef<HTMLDivElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  // A failed save is announced and takes the focus, next to the button that caused it.
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  /** Escape, the close button and "Abbrechen": closes at once without input, else asks first. */
  const requestClose = () => {
    if (JSON.stringify(entry) === pristine) onClose();
    else setDiscardOpen(true);
  };

  const discard = () => {
    // Without a focused element the editor hands the focus back to what opened it.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    onClose();
  };

  const mutate = (mutator: EntryMutator) => {
    setEntry((current) => {
      const next = structuredClone(current);
      mutator(next);
      return next;
    });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!entry.title.trim()) {
      setError('Gib dem Eintrag einen Titel.');
      return;
    }
    setBusy(true);
    const release = holdRefresh();
    try {
      const saved = entryId
        ? await window.vaulta.entries.update({ vaultId, entryId, entry })
        : await window.vaulta.entries.create({ vaultId, entry });
      notify(
        'success',
        entryId ? 'Eintrag aktualisiert' : 'Eintrag sicher gespeichert',
        saved.title,
      );
      onSaved(saved);
    } catch (caught: unknown) {
      setError(describeError(caught));
    } finally {
      release();
      setBusy(false);
    }
  };

  const replaceType = (type: EntryType) => {
    const replacement = createEmptyEntry(type);
    replacement.title = entry.title;
    replacement.favorite = entry.favorite;
    replacement.folderId = entry.folderId;
    replacement.tags = [...entry.tags];
    replacement.note = entry.note;
    replacement.customFields = structuredClone(entry.customFields);
    // Choosing another type is no input of its own.
    if (JSON.stringify(entry) === pristine) setPristine(JSON.stringify(replacement));
    setEntry(replacement);
    // Sonstige starts with its own fields open; another type closes them again while empty.
    setExpanded((current) => {
      const next = new Set(current);
      if (type === 'custom') next.add('custom-fields');
      else if (entry.data.type === 'custom' && entry.customFields.length === 0) {
        next.delete('custom-fields');
      }
      return next;
    });
  };

  const toggleSection = (section: SectionId) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(section)) next.add(section);
      return next;
    });

  const folderField = (
    <Field
      label="Ordner"
      {...(knownFolders.length === 0
        ? { hint: 'In diesem Tresor wurde noch kein Ordner angelegt.' }
        : {})}
    >
      <select
        value={entry.folderId ?? ''}
        onChange={(event) => {
          const next = event.currentTarget.value || null;
          mutate((draft) => void (draft.folderId = next));
        }}
      >
        <option value="">Ohne Ordner</option>
        {knownFolders.map((folder) => (
          <option value={folder.id} key={folder.id}>
            {folder.name}
          </option>
        ))}
      </select>
    </Field>
  );

  const sectionContent = (section: SectionId) => {
    switch (section) {
      case 'totp':
        return <TotpFields entry={entry} mutate={mutate} notify={notify} />;
      case 'tags':
        return (
          <>
            <Field label="Tags" hint="Mehrere Tags mit Komma trennen.">
              <input
                value={entry.tags.join(', ')}
                placeholder="z. B. Arbeit, Wichtig"
                onChange={(event) => {
                  const next = event.currentTarget.value
                    .split(',')
                    .map((tag) => tag.trim())
                    .filter(Boolean);
                  mutate((draft) => {
                    draft.tags = next;
                  });
                }}
              />
            </Field>
            <label className="check-row check-row--compact">
              <input
                type="checkbox"
                checked={entry.favorite}
                onChange={(event) => {
                  const next = event.currentTarget.checked;
                  mutate((draft) => void (draft.favorite = next));
                }}
              />
              <span>Als Favorit markieren</span>
            </label>
          </>
        );
      case 'note':
        return (
          <>
            <textarea
              rows={6}
              aria-label="Notiz"
              value={entry.note}
              placeholder="Zusätzliche sichere Informationen …"
              onChange={(event) => {
                const next = event.currentTarget.value;
                mutate((draft) => void (draft.note = next));
              }}
            />
            <p className="field__hint">Sichere Markdown-Teilmenge, kein ausführbares HTML</p>
          </>
        );
      case 'more':
        return <MoreFields entry={entry} mutate={mutate} folder={folderField} />;
      case 'custom-fields':
        return (
          <>
            <div className="custom-fields">
              {entry.customFields.map((field, index) => (
                <CustomFieldEditor
                  field={field}
                  key={field.id}
                  canMoveUp={index > 0}
                  canMoveDown={index < entry.customFields.length - 1}
                  onChange={(next) =>
                    mutate((draft) => {
                      draft.customFields[index] = next;
                    })
                  }
                  onRemove={() =>
                    mutate((draft) => {
                      draft.customFields.splice(index, 1);
                      draft.customFields.forEach((item, order) => void (item.order = order));
                    })
                  }
                  onMove={(direction) =>
                    mutate((draft) => {
                      const target = index + direction;
                      if (target < 0 || target >= draft.customFields.length) return;
                      const current = draft.customFields[index];
                      const replacement = draft.customFields[target];
                      if (!current || !replacement) return;
                      draft.customFields[index] = replacement;
                      draft.customFields[target] = current;
                      draft.customFields.forEach((item, order) => void (item.order = order));
                    })
                  }
                />
              ))}
              {entry.customFields.length === 0 && (
                <p className="muted-copy">
                  Noch keine eigenen Felder: Text, Geheimnis, URL, Zahl, Datum oder Ein/Aus.
                </p>
              )}
            </div>
            <div>
              <Button
                type="button"
                icon={<Plus />}
                onClick={() =>
                  mutate((draft) => {
                    draft.customFields.push(newCustomField(draft.customFields.length));
                  })
                }
              >
                Feld hinzufügen
              </Button>
            </div>
          </>
        );
      case 'lifecycle':
        return <LifecycleFields entry={entry} mutate={mutate} />;
    }
  };

  return (
    <>
      <Modal
        open
        title={entryId ? 'Eintrag bearbeiten' : 'Neuen Eintrag anlegen'}
        description="Geheimnisse bleiben standardmäßig maskiert und werden verschlüsselt gespeichert."
        size="wide"
        onClose={onClose}
        onRequestClose={requestClose}
        footer={
          <div className="entry-editor__footer">
            {error && (
              <div className="entry-editor__error" ref={errorRef} tabIndex={-1}>
                <InlineNotice kind="error" detail={error} />
              </div>
            )}
            <div className="entry-editor__actions">
              <Button type="button" variant="ghost" onClick={requestClose}>
                Abbrechen
              </Button>
              <Button type="submit" form={formId} variant="primary" icon={<Save />} busy={busy}>
                Speichern
              </Button>
            </div>
          </div>
        }
      >
        <form id={formId} className="entry-editor" onSubmit={(event) => void submit(event)}>
          <div className="form-grid form-grid--two">
            {!entryId && (
              <Field label="Typ">
                <select
                  aria-label="Typ"
                  value={entry.data.type}
                  onChange={(event) => replaceType(event.currentTarget.value as EntryType)}
                >
                  {ENTRY_TYPES.map((type) => (
                    <option value={type} key={type}>
                      {m.entryTypes[type]}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Titel" className={entryId ? 'entry-editor__wide' : ''}>
              <input
                value={entry.title}
                maxLength={160}
                autoFocus
                onChange={(event) => {
                  const next = event.currentTarget.value;
                  mutate((draft) => void (draft.title = next));
                }}
              />
            </Field>
            <PrimaryFields
              entry={entry}
              mutate={mutate}
              folder={folderField}
              passwordRef={passwordRef}
              onOpenGenerator={() => setGeneratorOpen(true)}
            />
          </div>

          <div className="entry-editor__sections">
            {sectionsOf(entry).map((section) => (
              <Disclosure
                key={section}
                title={
                  section === 'custom-fields'
                    ? `Eigene Felder (${String(entry.customFields.length)})`
                    : SECTION_TITLES[section]
                }
                expanded={expanded.has(section)}
                onToggle={() => toggleSection(section)}
              >
                {sectionContent(section)}
              </Disclosure>
            ))}
          </div>
        </form>
      </Modal>
      <Modal
        open={discardOpen}
        title="Änderungen verwerfen?"
        description="Deine Eingaben werden nicht gespeichert."
        size="small"
        onClose={() => setDiscardOpen(false)}
        footer={
          <>
            <Button type="button" data-autofocus onClick={() => setDiscardOpen(false)}>
              Weiter bearbeiten
            </Button>
            <Button type="button" variant="danger" onClick={discard}>
              Verwerfen
            </Button>
          </>
        }
      />
      <SecretGenerator
        open={generatorOpen}
        notify={notify}
        onClose={() => setGeneratorOpen(false)}
        onUse={(value) => {
          mutate((draft) => {
            if (draft.data.type === 'credential') draft.data.value.password = value;
          });
          // The taken value is where the work goes on; the generator then leaves the focus there.
          passwordRef.current?.focus();
          setGeneratorOpen(false);
        }}
      />
    </>
  );
}

function LifecycleFields({
  entry,
  mutate,
}: {
  entry: EntryInput;
  mutate: (mutator: EntryMutator) => void;
}) {
  const lifecycle = entry.lifecycle ?? createDefaultEntryLifecycleMetadata();
  const supportsExpiry = EXPIRY_TYPES.includes(entry.data.type);

  const ensureLifecycle = (draft: EntryInput) =>
    (draft.lifecycle ??= createDefaultEntryLifecycleMetadata());

  return (
    <>
      <p className="field__hint">Lokale Erinnerungen ohne Passwort- oder Geheimnishistorie</p>
      {entry.data.type === 'credential' && (
        <>
          <label className="check-row">
            <input
              type="checkbox"
              checked={lifecycle.rotationExcluded}
              onChange={(event) => {
                const excluded = event.currentTarget.checked;
                mutate((draft) => {
                  const next = ensureLifecycle(draft);
                  next.rotationExcluded = excluded;
                  if (excluded) {
                    next.rotationIntervalDays = null;
                    next.nextRotationDate = null;
                  }
                });
              }}
            />
            <span>
              <strong>Bewusst von Rotation ausnehmen</strong>
              <small>Der Eintrag erscheint dann nicht als „Rotation fällig“.</small>
            </span>
          </label>
          {!lifecycle.rotationExcluded && (
            <div className="form-grid form-grid--two">
              <Field label="Rotationsintervall (Tage)" hint="Leer bedeutet: keine Erinnerung.">
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={lifecycle.rotationIntervalDays ?? ''}
                  onChange={(event) => {
                    const raw = event.currentTarget.value;
                    mutate((draft) => {
                      const next = ensureLifecycle(draft);
                      next.rotationIntervalDays = raw === '' ? null : Number(raw);
                      if (raw === '') next.nextRotationDate = null;
                    });
                  }}
                />
              </Field>
              <Field label="Nächste Rotation">
                <input
                  type="date"
                  disabled={lifecycle.rotationIntervalDays === null}
                  value={lifecycle.nextRotationDate ?? ''}
                  onChange={(event) => {
                    const value = event.currentTarget.value || null;
                    mutate((draft) => void (ensureLifecycle(draft).nextRotationDate = value));
                  }}
                />
              </Field>
            </div>
          )}
          <Field
            label="Lokal bestätigter Zwei-Faktor-Status"
            hint="Diese Markierung prüft keinen Anbieter und speichert kein neues Geheimnis."
          >
            <select
              value={lifecycle.twoFactorStatus}
              onChange={(event) => {
                const value = event.currentTarget.value as 'unknown' | 'active' | 'inactive';
                mutate((draft) => void (ensureLifecycle(draft).twoFactorStatus = value));
              }}
            >
              <option value="unknown">Unbekannt</option>
              <option value="active">Aktiv</option>
              <option value="inactive">Nicht aktiv</option>
            </select>
          </Field>
        </>
      )}
      {supportsExpiry && (
        <Field
          label="Ablauf-Erinnerung"
          hint="Kryptris speichert nur das Datum und meldet es in der lokalen Übersicht."
        >
          <input
            type="date"
            value={lifecycle.expiryReminderDate ?? ''}
            onChange={(event) => {
              const value = event.currentTarget.value || null;
              mutate((draft) => void (ensureLifecycle(draft).expiryReminderDate = value));
            }}
          />
        </Field>
      )}
    </>
  );
}

/** The collapsible sections of an entry, in their fixed order. */
function sectionsOf(entry: EntryInput): SectionId[] {
  const type = entry.data.type;
  const sections: SectionId[] = [];
  if (type === 'credential') sections.push('totp');
  sections.push('tags');
  // A secure note is its own text; the extra note shows only when an older entry has one.
  if (type !== 'secure-note' || entry.note !== '') sections.push('note');
  if (MORE_KEYS[type].length > 0 || !FOLDER_UP_FRONT.includes(type)) sections.push('more');
  sections.push('custom-fields');
  if (type === 'credential' || EXPIRY_TYPES.includes(type)) sections.push('lifecycle');
  return sections;
}

function holdsData(entry: EntryInput, section: SectionId): boolean {
  switch (section) {
    case 'totp':
      return entry.data.type === 'credential' && entry.data.value.totp !== undefined;
    case 'tags':
      return entry.tags.length > 0 || entry.favorite;
    case 'note':
      return entry.note !== '';
    case 'more': {
      const type = entry.data.type;
      const value = entry.data.value as unknown as Record<string, unknown>;
      const empty = createEmptyEntry(type).data.value as unknown as Record<string, unknown>;
      return (
        MORE_KEYS[type].some((key) => JSON.stringify(value[key]) !== JSON.stringify(empty[key])) ||
        (!FOLDER_UP_FRONT.includes(type) && entry.folderId !== null)
      );
    }
    case 'custom-fields':
      return entry.customFields.length > 0;
    case 'lifecycle':
      return (
        entry.lifecycle !== undefined &&
        JSON.stringify(entry.lifecycle) !== JSON.stringify(createDefaultEntryLifecycleMetadata())
      );
  }
}

/** A new entry opens with every section closed; an existing one with those that hold data. */
function initiallyExpanded(entry: EntryInput, existing: boolean): Set<SectionId> {
  return new Set(
    sectionsOf(entry).filter((section) => {
      if (section === 'custom-fields') {
        const wanted = entry.data.type === 'custom' || (existing && holdsData(entry, section));
        return wanted && entry.customFields.length <= OPEN_CUSTOM_FIELDS_LIMIT;
      }
      return existing && holdsData(entry, section);
    }),
  );
}

/** The first fields of each type, in the grid after "Typ" and "Titel". */
function PrimaryFields({
  entry,
  mutate,
  folder,
  passwordRef,
  onOpenGenerator,
}: {
  entry: EntryInput;
  mutate: (mutator: EntryMutator) => void;
  folder: ReactNode;
  passwordRef: Ref<HTMLInputElement>;
  onOpenGenerator: () => void;
}) {
  const m = useMessages();
  switch (entry.data.type) {
    case 'credential': {
      const value = entry.data.value;
      return (
        <>
          <TextField
            label="Benutzername oder E-Mail"
            name="username"
            value={value.username}
            onChange={(next) =>
              mutate((draft) => {
                if (draft.data.type === 'credential') draft.data.value.username = next;
              })
            }
          />
          <Field label="Passwort">
            <div className="field-with-button">
              <PasswordInput
                value={value.password}
                name="password"
                ariaLabel="Passwort"
                inputRef={passwordRef}
                onChange={(next) =>
                  mutate((draft) => {
                    if (draft.data.type === 'credential') draft.data.value.password = next;
                  })
                }
              />
              <Button type="button" icon={<Sparkles />} onClick={onOpenGenerator}>
                Generieren
              </Button>
            </div>
            {value.password !== '' && <PasswordMeter password={value.password} />}
          </Field>
          <WebsiteFields
            websites={value.websites}
            onChange={(websites) =>
              mutate((draft) => {
                if (draft.data.type === 'credential') draft.data.value.websites = websites;
              })
            }
          />
          {folder}
        </>
      );
    }
    case 'secure-note':
      return (
        <>
          <Field label="Inhalt" className="entry-editor__wide">
            <textarea
              rows={12}
              value={entry.data.value.markdown}
              onChange={(event) => {
                const next = event.currentTarget.value;
                mutate((draft) => {
                  if (draft.data.type === 'secure-note') draft.data.value.markdown = next;
                });
              }}
            />
          </Field>
          {folder}
        </>
      );
    case 'credit-card': {
      const value = entry.data.value;
      return (
        <>
          <TextField
            label="Karteninhaber"
            value={value.cardholder}
            onChange={(next) =>
              mutate((draft) => {
                if (draft.data.type === 'credit-card') draft.data.value.cardholder = next;
              })
            }
          />
          <SecretField
            label="Kartennummer"
            value={value.number}
            onChange={(next) =>
              mutate((draft) => {
                if (draft.data.type === 'credit-card') draft.data.value.number = next;
              })
            }
          />
          <NumberInput
            label="Ablaufmonat"
            min={1}
            max={12}
            value={value.expiryMonth}
            onChange={(next) =>
              mutate((draft) => {
                if (draft.data.type === 'credit-card') draft.data.value.expiryMonth = next;
              })
            }
          />
          <NumberInput
            label="Ablaufjahr"
            min={new Date().getFullYear()}
            max={2200}
            value={value.expiryYear}
            onChange={(next) =>
              mutate((draft) => {
                if (draft.data.type === 'credit-card') draft.data.value.expiryYear = next;
              })
            }
          />
          <SecretField
            label="CVC/CVV"
            value={value.cvc}
            onChange={(next) =>
              mutate((draft) => {
                if (draft.data.type === 'credit-card') draft.data.value.cvc = next;
              })
            }
          />
          {folder}
        </>
      );
    }
    case 'identity': {
      const value = entry.data.value;
      return (
        <>
          <TextField
            label="Vorname"
            value={value.firstName}
            onChange={(next) =>
              mutate((draft) => {
                if (draft.data.type === 'identity') draft.data.value.firstName = next;
              })
            }
          />
          <TextField
            label="Nachname"
            value={value.lastName}
            onChange={(next) =>
              mutate((draft) => {
                if (draft.data.type === 'identity') draft.data.value.lastName = next;
              })
            }
          />
          <ListField
            label="E-Mail-Adressen"
            values={value.emails}
            placeholder="name@example.de"
            onChange={(values) =>
              mutate((draft) => {
                if (draft.data.type === 'identity') draft.data.value.emails = values;
              })
            }
          />
          <ListField
            label="Telefonnummern"
            values={value.phones}
            placeholder="+49 …"
            onChange={(values) =>
              mutate((draft) => {
                if (draft.data.type === 'identity') draft.data.value.phones = values;
              })
            }
          />
        </>
      );
    }
    case 'wifi': {
      const value = entry.data.value;
      return (
        <>
          <TextField
            label="SSID"
            value={value.ssid}
            onChange={(next) =>
              mutate((draft) => {
                if (draft.data.type === 'wifi') draft.data.value.ssid = next;
              })
            }
          />
          <SecretField
            label="WLAN-Passwort"
            value={value.password}
            onChange={(next) =>
              mutate((draft) => {
                if (draft.data.type === 'wifi') draft.data.value.password = next;
              })
            }
          />
          <Field label="Sicherheitsart">
            <select
              value={value.security}
              onChange={(event) => {
                const next = event.currentTarget.value as typeof value.security;
                mutate((draft) => {
                  if (draft.data.type === 'wifi') draft.data.value.security = next;
                });
              }}
            >
              {WIFI_SECURITY_VALUES.map((item) => (
                <option key={item} value={item}>
                  {m.wifiSecurity[item]}
                </option>
              ))}
            </select>
          </Field>
        </>
      );
    }
    case 'software-license': {
      const value = entry.data.value;
      return (
        <>
          <TextField
            label="Produkt"
            value={value.product}
            onChange={(next) =>
              mutate((draft) => {
                if (draft.data.type === 'software-license') draft.data.value.product = next;
              })
            }
          />
          <SecretField
            label="Lizenzschlüssel"
            value={value.licenseKey}
            onChange={(next) =>
              mutate((draft) => {
                if (draft.data.type === 'software-license') draft.data.value.licenseKey = next;
              })
            }
          />
          <TextField
            label="Lizenziert für"
            value={value.licensedTo}
            onChange={(next) =>
              mutate((draft) => {
                if (draft.data.type === 'software-license') draft.data.value.licensedTo = next;
              })
            }
          />
        </>
      );
    }
    case 'ssh-key': {
      const value = entry.data.value;
      return (
        <>
          <TextField
            label="Host"
            value={value.host}
            onChange={(next) =>
              mutate((draft) => {
                if (draft.data.type === 'ssh-key') draft.data.value.host = next;
              })
            }
          />
          <TextField
            label="Benutzername"
            value={value.username}
            onChange={(next) =>
              mutate((draft) => {
                if (draft.data.type === 'ssh-key') draft.data.value.username = next;
              })
            }
          />
          <Field label="Privater Schlüssel" className="entry-editor__wide">
            <PasswordTextarea
              value={value.privateKey}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'ssh-key') draft.data.value.privateKey = next;
                })
              }
            />
          </Field>
          <SecretField
            label="Passphrase"
            value={value.passphrase}
            onChange={(next) =>
              mutate((draft) => {
                if (draft.data.type === 'ssh-key') draft.data.value.passphrase = next;
              })
            }
          />
          <div className="entry-editor__wide">
            <InlineNotice kind="warning">
              Der private Schlüssel bleibt maskiert und erfordert für einen Export eine bewusste
              Bestätigung.
            </InlineNotice>
          </div>
        </>
      );
    }
    case 'file':
    case 'custom':
      return (
        <Field label="Beschreibung" className="entry-editor__wide">
          <textarea
            rows={5}
            value={entry.data.value.description}
            onChange={(event) => {
              const next = event.currentTarget.value;
              mutate((draft) => {
                if (draft.data.type === 'file' || draft.data.type === 'custom')
                  draft.data.value.description = next;
              });
            }}
          />
        </Field>
      );
  }
}

/** "Weitere Angaben": the remaining values of each type, and the folder where it is not first. */
function MoreFields({
  entry,
  mutate,
  folder,
}: {
  entry: EntryInput;
  mutate: (mutator: EntryMutator) => void;
  folder: ReactNode;
}) {
  const folderHere = !FOLDER_UP_FRONT.includes(entry.data.type) && folder;
  switch (entry.data.type) {
    case 'credential': {
      const value = entry.data.value;
      return (
        <ListField
          label="App-Bezeichnungen"
          values={value.appNames}
          placeholder="z. B. Desktop-App"
          onChange={(values) =>
            mutate((draft) => {
              if (draft.data.type === 'credential') draft.data.value.appNames = values;
            })
          }
        />
      );
    }
    case 'secure-note':
      return null;
    case 'credit-card': {
      const value = entry.data.value;
      return (
        <>
          <div className="form-grid form-grid--two">
            <TextField
              label="Kartenname"
              value={value.cardName}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'credit-card') draft.data.value.cardName = next;
                })
              }
            />
            <TextField
              label="Herausgeber"
              value={value.issuer}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'credit-card') draft.data.value.issuer = next;
                })
              }
            />
            <SecretField
              label="PIN"
              value={value.pin}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'credit-card') draft.data.value.pin = next;
                })
              }
            />
            <TextField
              label="Kartentyp"
              value={value.cardType}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'credit-card') draft.data.value.cardType = next;
                })
              }
            />
            <TextField
              label="Service-Telefon"
              value={value.servicePhone}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'credit-card') draft.data.value.servicePhone = next;
                })
              }
            />
            <TextField
              label="Webseite"
              value={value.website}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'credit-card') draft.data.value.website = next;
                })
              }
            />
          </div>
          <Field label="Rechnungsadresse">
            <textarea
              rows={3}
              value={value.billingAddress}
              onChange={(event) => {
                const next = event.currentTarget.value;
                mutate((draft) => {
                  if (draft.data.type === 'credit-card') draft.data.value.billingAddress = next;
                });
              }}
            />
          </Field>
        </>
      );
    }
    case 'identity': {
      const value = entry.data.value;
      return (
        <>
          {folderHere}
          <div className="form-grid form-grid--three">
            <TextField
              label="Anrede"
              value={value.salutation}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'identity') draft.data.value.salutation = next;
                })
              }
            />
            <TextField
              label="Weitere Vornamen"
              value={value.middleName}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'identity') draft.data.value.middleName = next;
                })
              }
            />
            <TextField
              label="Geburtsdatum"
              type="date"
              value={value.birthDate}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'identity') draft.data.value.birthDate = next;
                })
              }
            />
            <SecretField
              label="Ausweisnummer"
              value={value.idNumber}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'identity') draft.data.value.idNumber = next;
                })
              }
            />
            <SecretField
              label="Reisepassnummer"
              value={value.passportNumber}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'identity') draft.data.value.passportNumber = next;
                })
              }
            />
            <SecretField
              label="Steuernummer"
              value={value.taxNumber}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'identity') draft.data.value.taxNumber = next;
                })
              }
            />
          </div>
          <AddressEditor
            addresses={value.addresses}
            onChange={(addresses) =>
              mutate((draft) => {
                if (draft.data.type === 'identity') draft.data.value.addresses = addresses;
              })
            }
          />
        </>
      );
    }
    case 'wifi': {
      const value = entry.data.value;
      return (
        <>
          {folderHere}
          <div className="form-grid form-grid--two">
            <TextField
              label="Router-Adresse"
              value={value.routerAddress}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'wifi') draft.data.value.routerAddress = next;
                })
              }
            />
            <TextField
              label="Router-Benutzername"
              value={value.routerUsername}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'wifi') draft.data.value.routerUsername = next;
                })
              }
            />
          </div>
          <label className="check-row check-row--compact">
            <input
              type="checkbox"
              checked={value.hidden}
              onChange={(event) => {
                const next = event.currentTarget.checked;
                mutate((draft) => {
                  if (draft.data.type === 'wifi') draft.data.value.hidden = next;
                });
              }}
            />
            <span>Verstecktes Netzwerk</span>
          </label>
        </>
      );
    }
    case 'software-license': {
      const value = entry.data.value;
      return (
        <>
          {folderHere}
          <div className="form-grid form-grid--three">
            <TextField
              label="Hersteller"
              value={value.manufacturer}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'software-license') draft.data.value.manufacturer = next;
                })
              }
            />
            <TextField
              label="Version"
              value={value.version}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'software-license') draft.data.value.version = next;
                })
              }
            />
            <TextField
              label="Bestellnummer"
              value={value.orderNumber}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'software-license') draft.data.value.orderNumber = next;
                })
              }
            />
            <TextField
              label="Kaufdatum"
              type="date"
              value={value.purchaseDate}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'software-license') draft.data.value.purchaseDate = next;
                })
              }
            />
            <TextField
              label="Aktivierungsdatum"
              type="date"
              value={value.activationDate}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'software-license')
                    draft.data.value.activationDate = next;
                })
              }
            />
            <TextField
              label="Ablaufdatum"
              type="date"
              value={value.expiryDate}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'software-license') draft.data.value.expiryDate = next;
                })
              }
            />
            <TextField
              label="Download-Adresse"
              value={value.downloadUrl}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'software-license') draft.data.value.downloadUrl = next;
                })
              }
            />
            <TextField
              label="Kaufpreis"
              value={value.purchasePrice}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'software-license') draft.data.value.purchasePrice = next;
                })
              }
            />
          </div>
        </>
      );
    }
    case 'ssh-key': {
      const value = entry.data.value;
      return (
        <>
          {folderHere}
          <div className="form-grid form-grid--three">
            <NumberInput
              label="Port"
              min={1}
              max={65535}
              value={value.port}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'ssh-key') draft.data.value.port = next;
                })
              }
            />
            <TextField
              label="Schlüsseltyp"
              value={value.keyType}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'ssh-key') draft.data.value.keyType = next;
                })
              }
            />
            <TextField
              label="Fingerabdruck"
              value={value.fingerprint}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'ssh-key') draft.data.value.fingerprint = next;
                })
              }
            />
          </div>
          <Field label="Öffentlicher Schlüssel">
            <textarea
              rows={5}
              spellCheck={false}
              value={value.publicKey}
              onChange={(event) => {
                const next = event.currentTarget.value;
                mutate((draft) => {
                  if (draft.data.type === 'ssh-key') draft.data.value.publicKey = next;
                });
              }}
            />
          </Field>
        </>
      );
    }
    case 'file':
      return (
        <>
          {folderHere}
          <InlineNotice kind="info">
            Anhänge können nach dem ersten Speichern hinzugefügt werden. Dateien werden in
            gestreamten, authentifizierten Chunks verschlüsselt. Das Größenlimit wird vor dem
            Hinzufügen geprüft.
          </InlineNotice>
        </>
      );
    case 'custom':
      return folderHere;
  }
}

/** Web addresses one per field; "Weitere Webseite" (+) adds a field, empty ones are not saved. */
function WebsiteFields({
  websites,
  onChange,
}: {
  websites: string[];
  onChange: (websites: string[]) => void;
}) {
  // The fields as typed, empty ones included; the entry keeps the filled ones.
  const [rows, setRows] = useState(() => (websites.length > 0 ? websites : ['']));
  const change = (next: string[]) => {
    setRows(next);
    onChange(next.map((row) => row.trim()).filter(Boolean));
  };
  return (
    <div className="website-fields">
      {rows.map((row, index) => {
        const label = index === 0 ? 'Webseite' : `Webseite ${String(index + 1)}`;
        return (
          <Field label={label} key={index}>
            <div className="field-with-button">
              <input
                value={row}
                aria-label={label}
                placeholder="https://example.de"
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  change(rows.map((current, at) => (at === index ? value : current)));
                }}
              />
              {index === 0 ? (
                <IconButton
                  type="button"
                  label="Weitere Webseite"
                  onClick={() => setRows([...rows, ''])}
                >
                  <Plus />
                </IconButton>
              ) : (
                <IconButton
                  type="button"
                  label={`${label} entfernen`}
                  onClick={() => change(rows.filter((_, at) => at !== index))}
                >
                  <Trash2 />
                </IconButton>
              )}
            </div>
          </Field>
        );
      })}
    </div>
  );
}

function TotpFields({
  entry,
  mutate,
  notify,
}: {
  entry: EntryInput;
  mutate: (mutator: EntryMutator) => void;
  notify: Notify;
}) {
  if (entry.data.type !== 'credential') return null;
  const value = entry.data.value;
  const importTotp = async (source: 'file' | 'screen') => {
    try {
      const configuration = await window.vaulta.totp.importQr(source);
      if (!configuration) return;
      mutate((draft) => {
        if (draft.data.type === 'credential') draft.data.value.totp = configuration;
      });
      notify('success', 'TOTP-Konfiguration lokal importiert');
    } catch (error: unknown) {
      notify('error', 'QR-Code konnte nicht importiert werden', describeError(error));
    }
  };
  return (
    <>
      <label className="check-row">
        <input
          type="checkbox"
          checked={Boolean(value.totp)}
          onChange={(event) => {
            const checked = event.currentTarget.checked;
            mutate((draft) => {
              if (draft.data.type !== 'credential') return;
              if (checked) {
                draft.data.value.totp = {
                  secret: '',
                  issuer: '',
                  account: '',
                  algorithm: 'SHA1',
                  digits: 6,
                  period: 30,
                };
              } else {
                delete draft.data.value.totp;
              }
            });
          }}
        />
        <span>
          <strong>TOTP-Code erzeugen</strong>
          <small>Seed bleibt verschlüsselt im Eintrag.</small>
        </span>
      </label>
      {value.totp && (
        <div className="inset-form">
          <div className="subsection-heading">
            <div>
              <h4>TOTP-Konfiguration</h4>
              <p>QR-Codes werden ausschließlich lokal ausgewertet.</p>
            </div>
            <div className="button-row">
              <Button type="button" icon={<ImagePlus />} onClick={() => void importTotp('file')}>
                Aus Bilddatei
              </Button>
              <Button type="button" icon={<ScanLine />} onClick={() => void importTotp('screen')}>
                Bildschirmbereich
              </Button>
            </div>
          </div>
          <div className="form-grid form-grid--two">
            <Field label="TOTP-Seed">
              <PasswordInput
                value={value.totp.secret}
                onChange={(next) =>
                  mutate((draft) => {
                    if (draft.data.type === 'credential' && draft.data.value.totp)
                      draft.data.value.totp.secret = next.replace(/\s/gu, '').toUpperCase();
                  })
                }
              />
            </Field>
            <TextField
              label="Aussteller"
              value={value.totp.issuer}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'credential' && draft.data.value.totp)
                    draft.data.value.totp.issuer = next;
                })
              }
            />
            <TextField
              label="Konto"
              value={value.totp.account}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'credential' && draft.data.value.totp)
                    draft.data.value.totp.account = next;
                })
              }
            />
            <Field label="Algorithmus">
              <select
                value={value.totp.algorithm}
                onChange={(event) => {
                  const next = event.currentTarget.value as 'SHA1' | 'SHA256' | 'SHA512';
                  mutate((draft) => {
                    if (draft.data.type === 'credential' && draft.data.value.totp)
                      draft.data.value.totp.algorithm = next;
                  });
                }}
              >
                <option>SHA1</option>
                <option>SHA256</option>
                <option>SHA512</option>
              </select>
            </Field>
            <NumberInput
              label="Stellen"
              min={6}
              max={8}
              value={value.totp.digits}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'credential' && draft.data.value.totp)
                    draft.data.value.totp.digits = next <= 6 ? 6 : 8;
                })
              }
            />
            <NumberInput
              label="Zeitraum (Sekunden)"
              min={15}
              max={120}
              value={value.totp.period}
              onChange={(next) =>
                mutate((draft) => {
                  if (draft.data.type === 'credential' && draft.data.value.totp)
                    draft.data.value.totp.period = next;
                })
              }
            />
          </div>
        </div>
      )}
    </>
  );
}

function TextField({
  label,
  name,
  value,
  type = 'text',
  onChange,
}: {
  label: string;
  name?: string;
  value: string;
  type?: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label}>
      <input
        type={type}
        name={name}
        value={value}
        aria-label={label}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </Field>
  );
}

function SecretField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label}>
      <PasswordInput value={value} onChange={onChange} />
    </Field>
  );
}

function NumberInput({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <Field label={label}>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
    </Field>
  );
}

function ListField({
  label,
  values,
  placeholder,
  onChange,
}: {
  label: string;
  values: string[];
  placeholder: string;
  onChange: (values: string[]) => void;
}) {
  return (
    <Field label={label} hint="Ein Wert pro Zeile">
      <textarea
        rows={3}
        value={values.join('\n')}
        placeholder={placeholder}
        onChange={(event) =>
          onChange(
            event.currentTarget.value
              .split('\n')
              .map((value) => value.trim())
              .filter(Boolean),
          )
        }
      />
    </Field>
  );
}

function PasswordTextarea({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="password-textarea">
      <textarea
        className={visible ? '' : 'is-masked'}
        rows={8}
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      <Button type="button" variant="ghost" onClick={() => setVisible((current) => !current)}>
        {visible ? 'Ausblenden' : 'Bewusst anzeigen'}
      </Button>
    </div>
  );
}

function CustomFieldEditor({
  field,
  canMoveUp,
  canMoveDown,
  onChange,
  onMove,
  onRemove,
}: {
  field: CustomField;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onChange: (field: CustomField) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}) {
  const m = useMessages();
  const set = <Key extends keyof CustomField>(key: Key, value: CustomField[Key]) =>
    onChange({ ...field, [key]: value });
  const inputValue = typeof field.value === 'boolean' ? '' : String(field.value);
  return (
    <div className="custom-field-editor">
      <div
        className="field-order-controls"
        aria-label={`Reihenfolge für ${field.label || 'eigenes Feld'}`}
      >
        <IconButton
          type="button"
          label="Eigenes Feld nach oben verschieben"
          disabled={!canMoveUp}
          onClick={() => onMove(-1)}
        >
          <ArrowUp />
        </IconButton>
        <IconButton
          type="button"
          label="Eigenes Feld nach unten verschieben"
          disabled={!canMoveDown}
          onClick={() => onMove(1)}
        >
          <ArrowDown />
        </IconButton>
      </div>
      <Field label="Bezeichnung">
        <input value={field.label} onChange={(event) => set('label', event.currentTarget.value)} />
      </Field>
      <Field label="Typ">
        <select
          value={field.type}
          onChange={(event) => {
            const type = event.currentTarget.value as CustomFieldType;
            onChange({
              ...field,
              type,
              value: type === 'boolean' ? false : '',
              secret: type === 'secret',
            });
          }}
        >
          {(Object.keys(m.customFieldTypes) as CustomFieldType[]).map((value) => (
            <option key={value} value={value}>
              {m.customFieldTypes[value]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Wert">
        {field.type === 'boolean' ? (
          <label className="switch">
            <input
              type="checkbox"
              checked={Boolean(field.value)}
              onChange={(event) => set('value', event.currentTarget.checked)}
            />
            <span />
          </label>
        ) : field.secret ? (
          <PasswordInput
            value={inputValue}
            onChange={(value) => set('value', field.type === 'number' ? Number(value) : value)}
          />
        ) : (
          <input
            type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
            value={inputValue}
            onChange={(event) =>
              set(
                'value',
                field.type === 'number'
                  ? Number(event.currentTarget.value)
                  : event.currentTarget.value,
              )
            }
          />
        )}
      </Field>
      <div className="custom-field-options">
        <label className="check-row check-row--tiny">
          <input
            type="checkbox"
            checked={field.secret}
            disabled={field.type === 'secret'}
            onChange={(event) =>
              onChange({
                ...field,
                secret: event.currentTarget.checked,
                searchable: event.currentTarget.checked ? false : field.searchable,
              })
            }
          />
          <span>Maskieren</span>
        </label>
        <label className="check-row check-row--tiny">
          <input
            type="checkbox"
            checked={field.searchable}
            disabled={field.secret}
            onChange={(event) => set('searchable', event.currentTarget.checked)}
          />
          <span>Durchsuchbar</span>
        </label>
      </div>
      <IconButton type="button" label="Eigenes Feld entfernen" onClick={onRemove}>
        <Trash2 />
      </IconButton>
    </div>
  );
}

function AddressEditor({
  addresses,
  onChange,
}: {
  addresses: IdentityAddress[];
  onChange: (addresses: IdentityAddress[]) => void;
}) {
  const add = () =>
    onChange([
      ...addresses,
      {
        id: crypto.randomUUID(),
        label: 'Privat',
        street: '',
        postalCode: '',
        city: '',
        region: '',
        country: '',
      },
    ]);
  const update = (index: number, key: keyof IdentityAddress, value: string) =>
    onChange(
      addresses.map((address, current) =>
        current === index ? { ...address, [key]: value } : address,
      ),
    );
  return (
    <div className="address-editor">
      <div className="subsection-heading">
        <h4>Adressen</h4>
        <Button type="button" icon={<Plus />} onClick={add}>
          Adresse hinzufügen
        </Button>
      </div>
      {addresses.map((address, index) => (
        <div className="inset-form" key={address.id}>
          <div className="form-grid form-grid--three">
            <TextField
              label="Bezeichnung"
              value={address.label}
              onChange={(value) => update(index, 'label', value)}
            />
            <TextField
              label="Straße und Hausnummer"
              value={address.street}
              onChange={(value) => update(index, 'street', value)}
            />
            <TextField
              label="PLZ"
              value={address.postalCode}
              onChange={(value) => update(index, 'postalCode', value)}
            />
            <TextField
              label="Ort"
              value={address.city}
              onChange={(value) => update(index, 'city', value)}
            />
            <TextField
              label="Region"
              value={address.region}
              onChange={(value) => update(index, 'region', value)}
            />
            <TextField
              label="Land"
              value={address.country}
              onChange={(value) => update(index, 'country', value)}
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            icon={<Trash2 />}
            onClick={() => onChange(addresses.filter((_, current) => current !== index))}
          >
            Adresse entfernen
          </Button>
        </div>
      ))}
    </div>
  );
}
