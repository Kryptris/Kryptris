import { BarChart3, Blocks, FilePlus2, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import type { FormEvent } from 'react';
import { useCallback, useEffect, useState } from 'react';

import { formatNumber } from '../../shared/i18n/format';
import {
  ENTRY_TYPE_LABELS,
  ENTRY_TYPES,
  type CustomFieldType,
  type EntryTemplate,
  type EntryType,
  type LocalReport,
} from '../../shared/models';
import type { Notify } from '../types';
import {
  CUSTOM_FIELD_TYPE_LABELS,
  describeError,
  type ErrorDetail,
  formatBytes,
  formatDate,
} from '../utils';
import {
  Button,
  EmptyState,
  Field,
  IconButton,
  InlineNotice,
  LoadingState,
  Modal,
  ToolPage,
} from './ui';

export function ReportsView({
  report,
  loading,
  onEnsureReport,
  onRefresh,
  onOpenEntry,
}: {
  report: LocalReport | null;
  loading: boolean;
  onEnsureReport: () => void;
  onRefresh: () => void;
  onOpenEntry: (vaultId: string, entryId: string) => void;
}) {
  useEffect(() => {
    onEnsureReport();
  }, [onEnsureReport]);

  return (
    <section className="tool-view">
      <header className="tool-view__header">
        <p>
          {report
            ? `Kennzahlen über alle Tresore, Stand ${formatDate(report.generatedAt)}.`
            : 'Kennzahlen über alle Tresore.'}
        </p>
        <Button icon={<RefreshCw />} busy={loading} onClick={onRefresh}>
          Neu berechnen
        </Button>
      </header>
      {loading && !report ? (
        <LoadingState label="Bericht wird berechnet …" />
      ) : report ? (
        <>
          <div className="metric-grid">
            <Metric value={report.entryCount} label="Einträge" />
            <Metric value={report.vaultCount} label="Tresore" />
            <Metric value={report.favoriteCount} label="Favoriten" />
            <Metric value={report.trashCount} label="Im Papierkorb" />
            <Metric
              value={report.attachmentCount}
              label={`Anhänge · ${formatBytes(report.attachmentBytes)}`}
            />
            <Metric value={report.security.score} label="Sicherheitswert" />
          </div>
          <div className="dashboard-grid dashboard-grid--two">
            <section className="tool-card type-chart">
              <header>
                <div>
                  <BarChart3 />
                  <h2>Verteilung nach Typ</h2>
                </div>
              </header>
              {ENTRY_TYPES.map((type) => {
                const value = report.typeCounts[type];
                const max = Math.max(1, ...Object.values(report.typeCounts));
                return (
                  <div className="chart-row" key={type}>
                    <span>{ENTRY_TYPE_LABELS[type]}</span>
                    <div>
                      <i style={{ width: `${String((value / max) * 100)}%` }} />
                    </div>
                    <strong>{String(value)}</strong>
                  </div>
                );
              })}
            </section>
            <section className="tool-card oldest-card">
              <header>
                <div>
                  <RefreshCw />
                  <h2>Am längsten unverändert</h2>
                </div>
              </header>
              {report.oldestEntries.length === 0 ? (
                <EmptyState
                  title="Noch keine Einträge"
                  description="Der Bericht füllt sich mit deinen Daten."
                />
              ) : (
                report.oldestEntries.map((entry) => (
                  <button
                    type="button"
                    key={entry.id}
                    onClick={() => onOpenEntry(entry.vaultId, entry.id)}
                  >
                    <span>
                      <strong>{entry.title}</strong>
                      <small>{ENTRY_TYPE_LABELS[entry.type]}</small>
                    </span>
                    <time>{formatDate(entry.updatedAt)}</time>
                  </button>
                ))
              )}
            </section>
          </div>
        </>
      ) : (
        <EmptyState
          title="Kein Bericht verfügbar"
          description="Versuche die lokale Berechnung erneut."
        />
      )}
    </section>
  );
}

function Metric({ value, label }: { value: number; label: string }) {
  return (
    <article className="metric-card">
      <strong>{formatNumber(value)}</strong>
      <small>{label}</small>
    </article>
  );
}

interface TemplateDraft {
  id?: string;
  name: string;
  entryType: EntryType;
  fields: Array<{
    label: string;
    type: CustomFieldType;
    secret: boolean;
    defaultValue: string | number | boolean;
  }>;
}

const EMPTY_TEMPLATE: TemplateDraft = { name: '', entryType: 'custom', fields: [] };

export function TemplatesView({
  notify,
  onUseTemplate,
}: {
  notify: Notify;
  onUseTemplate: (template: EntryTemplate) => void;
}) {
  const [templates, setTemplates] = useState<EntryTemplate[]>([]);
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<TemplateDraft>(EMPTY_TEMPLATE);
  const [busy, setBusy] = useState(false);
  // Until the list has arrived, and while it cannot be read, there is no "Noch keine Vorlagen".
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ErrorDetail | null>(null);

  // Settles one list request; state changes only once it has answered.
  const settleTemplates = useCallback(
    (request: Promise<EntryTemplate[]>) =>
      request
        .then(
          (list) => {
            setTemplates(list);
            setLoadError(null);
          },
          (error: unknown) => {
            setLoadError(describeError(error));
          },
        )
        .finally(() => setLoading(false)),
    [],
  );
  const load = async () => {
    setLoading(true);
    await settleTemplates(window.vaulta.templates.list());
  };
  // The first request: `loading` starts as true.
  useEffect(() => {
    void settleTemplates(window.vaulta.templates.list());
  }, [settleTemplates]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const saved = await window.vaulta.templates.save(draft);
      setTemplates((current) =>
        [...current.filter((item) => item.id !== saved.id), saved].sort((a, b) =>
          a.name.localeCompare(b.name, 'de'),
        ),
      );
      setEditorOpen(false);
      notify('success', 'Vorlage gespeichert', saved.name);
    } catch (error: unknown) {
      notify('error', 'Vorlage konnte nicht gespeichert werden', describeError(error));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (template: EntryTemplate) => {
    try {
      await window.vaulta.templates.delete(template.id);
      setTemplates((current) => current.filter((item) => item.id !== template.id));
      notify('success', 'Vorlage gelöscht', template.name);
    } catch (error: unknown) {
      notify('error', 'Vorlage konnte nicht gelöscht werden', describeError(error));
    }
  };

  return (
    <ToolPage
      title="Eigene Vorlagen"
      description="Wiederverwendbare Feldstrukturen für häufig benötigte Einträge."
      actions={
        <Button
          variant="primary"
          icon={<Plus />}
          onClick={() => {
            setDraft(EMPTY_TEMPLATE);
            setEditorOpen(true);
          }}
        >
          Neue Vorlage
        </Button>
      }
    >
      {loadError !== null ? (
        <InlineNotice kind="error" title="Vorlagen konnten nicht geladen werden" detail={loadError}>
          {' '}
          <Button variant="ghost" busy={loading} onClick={() => void load()}>
            Erneut versuchen
          </Button>
        </InlineNotice>
      ) : loading && templates.length === 0 ? (
        <LoadingState label="Vorlagen werden geladen …" />
      ) : templates.length === 0 ? (
        <EmptyState
          title="Noch keine Vorlagen"
          description="Lege eine wiederverwendbare Struktur mit eigenen Feldern an."
          action={
            <Button icon={<Plus />} onClick={() => setEditorOpen(true)}>
              Erste Vorlage erstellen
            </Button>
          }
        />
      ) : (
        <div className="template-grid">
          {templates.map((template) => (
            <article className="tool-card template-card" key={template.id}>
              <header>
                <div>
                  <Blocks aria-hidden="true" />
                  <div>
                    <h2>{template.name}</h2>
                    <p>
                      {ENTRY_TYPE_LABELS[template.entryType]} · {String(template.fields.length)}{' '}
                      Felder
                    </p>
                  </div>
                </div>
              </header>
              <ul>
                {template.fields.slice(0, 5).map((field, index) => (
                  <li key={`${field.label}-${String(index)}`}>
                    <span>{field.label}</span>
                    <small>{CUSTOM_FIELD_TYPE_LABELS[field.secret ? 'secret' : field.type]}</small>
                  </li>
                ))}
              </ul>
              <footer>
                <Button
                  variant="primary"
                  icon={<FilePlus2 />}
                  onClick={() => onUseTemplate(template)}
                >
                  Eintrag erstellen
                </Button>
                <Button
                  onClick={() => {
                    setDraft({
                      id: template.id,
                      name: template.name,
                      entryType: template.entryType,
                      fields: structuredClone(template.fields),
                    });
                    setEditorOpen(true);
                  }}
                >
                  Bearbeiten
                </Button>
                <IconButton
                  label={`${template.name} löschen`}
                  onClick={() => void remove(template)}
                >
                  <Trash2 />
                </IconButton>
              </footer>
            </article>
          ))}
        </div>
      )}
      <Modal
        open={editorOpen}
        title={draft.id ? 'Vorlage bearbeiten' : 'Vorlage erstellen'}
        description="Vorlagen enthalten nur Feldstrukturen und Standardwerte, keine Eintragsanhänge."
        size="large"
        onClose={() => setEditorOpen(false)}
      >
        <form className="stack" onSubmit={(event) => void save(event)}>
          <div className="form-grid form-grid--two">
            <Field label="Vorlagenname">
              <input
                value={draft.name}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setDraft((current) => ({ ...current, name: value }));
                }}
              />
            </Field>
            <Field label="Basistyp">
              <select
                value={draft.entryType}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setDraft((current) => ({
                    ...current,
                    entryType: value as EntryType,
                  }));
                }}
              >
                {ENTRY_TYPES.map((type) => (
                  <option value={type} key={type}>
                    {ENTRY_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="template-field-editor">
            <div className="subsection-heading">
              <h3>Felder</h3>
              <Button
                type="button"
                icon={<Plus />}
                onClick={() =>
                  setDraft((current) => ({
                    ...current,
                    fields: [
                      ...current.fields,
                      { label: '', type: 'text', secret: false, defaultValue: '' },
                    ],
                  }))
                }
              >
                Feld hinzufügen
              </Button>
            </div>
            {draft.fields.map((field, index) => (
              <div className="template-field-row" key={index}>
                <Field label="Bezeichnung">
                  <input
                    value={field.label}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setDraft((current) => ({
                        ...current,
                        fields: current.fields.map((item, currentIndex) =>
                          currentIndex === index ? { ...item, label: value } : item,
                        ),
                      }));
                    }}
                  />
                </Field>
                <Field label="Typ">
                  <select
                    value={field.type}
                    onChange={(event) => {
                      const type = event.currentTarget.value as CustomFieldType;
                      setDraft((current) => ({
                        ...current,
                        fields: current.fields.map((item, currentIndex) =>
                          currentIndex === index
                            ? {
                                ...item,
                                type,
                                secret: type === 'secret',
                                defaultValue: type === 'boolean' ? false : '',
                              }
                            : item,
                        ),
                      }));
                    }}
                  >
                    {(Object.keys(CUSTOM_FIELD_TYPE_LABELS) as CustomFieldType[]).map((type) => (
                      <option key={type} value={type}>
                        {CUSTOM_FIELD_TYPE_LABELS[type]}
                      </option>
                    ))}
                  </select>
                </Field>
                <IconButton
                  type="button"
                  label="Vorlagenfeld entfernen"
                  onClick={() =>
                    setDraft((current) => ({
                      ...current,
                      fields: current.fields.filter((_, currentIndex) => currentIndex !== index),
                    }))
                  }
                >
                  <Trash2 />
                </IconButton>
              </div>
            ))}
          </div>
          <div className="modal__inline-actions">
            <Button type="button" variant="ghost" onClick={() => setEditorOpen(false)}>
              Abbrechen
            </Button>
            <Button
              type="submit"
              variant="primary"
              icon={<Save />}
              busy={busy}
              disabled={!draft.name.trim()}
            >
              Vorlage speichern
            </Button>
          </div>
        </form>
      </Modal>
    </ToolPage>
  );
}
