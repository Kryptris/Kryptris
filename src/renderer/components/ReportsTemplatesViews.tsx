import { BarChart3, Blocks, FilePlus2, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import type { FormEvent } from 'react';
import { useCallback, useEffect, useState } from 'react';

import { formatNumber } from '../../shared/i18n/format';
import {
  ENTRY_TYPES,
  type CustomFieldType,
  type EntryTemplate,
  type EntryType,
  type LocalReport,
} from '../../shared/models';
import { useMessages } from '../i18n';
import type { Notify } from '../types';
import { describeError, formatBytes, formatDate } from '../utils';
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
  const m = useMessages();
  useEffect(() => {
    onEnsureReport();
  }, [onEnsureReport]);

  return (
    <section className="tool-view">
      <header className="tool-view__header">
        <p>
          {report ? m.report.descriptionAt(formatDate(report.generatedAt)) : m.report.description}
        </p>
        <Button icon={<RefreshCw />} busy={loading} onClick={onRefresh}>
          {m.report.recalculate}
        </Button>
      </header>
      {loading && !report ? (
        <LoadingState label={m.report.loading} />
      ) : report ? (
        <>
          <div className="metric-grid">
            <Metric value={report.entryCount} label={m.report.metrics.entries} />
            <Metric value={report.vaultCount} label={m.report.metrics.vaults} />
            <Metric value={report.favoriteCount} label={m.report.metrics.favorites} />
            <Metric value={report.trashCount} label={m.report.metrics.trash} />
            <Metric
              value={report.attachmentCount}
              label={m.report.metrics.attachments(formatBytes(report.attachmentBytes))}
            />
            <Metric value={report.security.score} label={m.report.metrics.score} />
          </div>
          <div className="dashboard-grid dashboard-grid--two">
            <section className="tool-card type-chart">
              <header>
                <div>
                  <BarChart3 />
                  <h2>{m.report.byType}</h2>
                </div>
              </header>
              {ENTRY_TYPES.map((type) => {
                const value = report.typeCounts[type];
                const max = Math.max(1, ...Object.values(report.typeCounts));
                return (
                  <div className="chart-row" key={type}>
                    <span>{m.entryTypes[type]}</span>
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
                  <h2>{m.report.oldest}</h2>
                </div>
              </header>
              {report.oldestEntries.length === 0 ? (
                <EmptyState
                  title={m.report.noEntries.title}
                  description={m.report.noEntries.description}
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
                      <small>{m.entryTypes[entry.type]}</small>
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
          title={m.report.unavailable.title}
          description={m.report.unavailable.description}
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
  const m = useMessages();
  const t = m.templates;
  const [templates, setTemplates] = useState<EntryTemplate[]>([]);
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<TemplateDraft>(EMPTY_TEMPLATE);
  const [busy, setBusy] = useState(false);
  // Until the list has arrived, and while it cannot be read, there is no "Noch keine Vorlagen".
  const [loading, setLoading] = useState(true);
  // The failure itself: its detail is described at render, so a fallback text follows the language.
  const [loadError, setLoadError] = useState<{ cause: unknown } | null>(null);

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
            setLoadError({ cause: error });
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
      notify('success', t.saved, saved.name);
    } catch (error: unknown) {
      notify('error', t.saveFailed, describeError(error));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (template: EntryTemplate) => {
    try {
      await window.vaulta.templates.delete(template.id);
      setTemplates((current) => current.filter((item) => item.id !== template.id));
      notify('success', t.deleted, template.name);
    } catch (error: unknown) {
      notify('error', t.deleteFailed, describeError(error));
    }
  };

  return (
    <ToolPage
      title={t.title}
      description={t.description}
      actions={
        <Button
          variant="primary"
          icon={<Plus />}
          onClick={() => {
            setDraft(EMPTY_TEMPLATE);
            setEditorOpen(true);
          }}
        >
          {t.create}
        </Button>
      }
    >
      {loadError !== null ? (
        <InlineNotice kind="error" title={t.loadFailed} detail={describeError(loadError.cause)}>
          {' '}
          <Button variant="ghost" busy={loading} onClick={() => void load()}>
            {m.common.retry}
          </Button>
        </InlineNotice>
      ) : loading && templates.length === 0 ? (
        <LoadingState label={t.loading} />
      ) : templates.length === 0 ? (
        <EmptyState
          title={t.empty.title}
          description={t.empty.description}
          action={
            <Button icon={<Plus />} onClick={() => setEditorOpen(true)}>
              {t.empty.create}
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
                    <p>{t.summary(m.entryTypes[template.entryType], template.fields.length)}</p>
                  </div>
                </div>
              </header>
              <ul>
                {template.fields.slice(0, 5).map((field, index) => (
                  <li key={`${field.label}-${String(index)}`}>
                    <span>{field.label}</span>
                    <small>{m.customFieldTypes[field.secret ? 'secret' : field.type]}</small>
                  </li>
                ))}
              </ul>
              <footer>
                <Button
                  variant="primary"
                  icon={<FilePlus2 />}
                  onClick={() => onUseTemplate(template)}
                >
                  {t.createEntry}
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
                  {t.edit}
                </Button>
                <IconButton
                  label={m.common.deleteItem(template.name)}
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
        title={draft.id ? t.editor.editTitle : t.editor.createTitle}
        description={t.editor.description}
        size="large"
        onClose={() => setEditorOpen(false)}
      >
        <form className="stack" onSubmit={(event) => void save(event)}>
          <div className="form-grid form-grid--two">
            <Field label={t.editor.name}>
              <input
                value={draft.name}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setDraft((current) => ({ ...current, name: value }));
                }}
              />
            </Field>
            <Field label={t.editor.baseType}>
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
                    {m.entryTypes[type]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="template-field-editor">
            <div className="subsection-heading">
              <h3>{t.editor.fields}</h3>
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
                {t.editor.addField}
              </Button>
            </div>
            {draft.fields.map((field, index) => (
              <div className="template-field-row" key={index}>
                <Field label={t.editor.fieldLabel}>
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
                <Field label={t.editor.fieldType}>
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
                    {(Object.keys(m.customFieldTypes) as CustomFieldType[]).map((type) => (
                      <option key={type} value={type}>
                        {m.customFieldTypes[type]}
                      </option>
                    ))}
                  </select>
                </Field>
                <IconButton
                  type="button"
                  label={t.editor.removeField}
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
              {m.common.cancel}
            </Button>
            <Button
              type="submit"
              variant="primary"
              icon={<Save />}
              busy={busy}
              disabled={!draft.name.trim()}
            >
              {t.editor.save}
            </Button>
          </div>
        </form>
      </Modal>
    </ToolPage>
  );
}
