import { randomUUID } from 'node:crypto';

import { type ErrorText, VaultaError } from '../../shared/errors';
import { messages } from '../../shared/i18n';
import {
  ENTRY_TYPES,
  type CustomField,
  type EntryInput,
  type EntryTemplate,
} from '../../shared/models';
import { emptyEntryInput } from './entry-utils';

const MAX_TEMPLATE_NAME_LENGTH = 80;
const MAX_TEMPLATE_FIELDS = 100;

export type EntryTemplateInput = Omit<EntryTemplate, 'id' | 'createdAt' | 'updatedAt'> & {
  id?: string;
};

export class TemplateService {
  private readonly templates = new Map<string, EntryTemplate>();

  public constructor(initial: readonly EntryTemplate[] = []) {
    for (const template of initial) this.templates.set(template.id, structuredClone(template));
  }

  public list(): EntryTemplate[] {
    return [...this.templates.values()]
      .sort((left, right) => left.name.localeCompare(right.name, 'de'))
      .map((template) => structuredClone(template));
  }

  public save(input: EntryTemplateInput): EntryTemplate {
    validateTemplate(input);
    const now = new Date().toISOString();
    const existing = input.id === undefined ? undefined : this.templates.get(input.id);
    if (input.id !== undefined && existing === undefined) {
      throw VaultaError.from('NOT_FOUND', messages().errors.templates.notFound);
    }
    const template: EntryTemplate = {
      id: input.id ?? randomUUID(),
      name: input.name.trim(),
      entryType: input.entryType,
      fields: input.fields.map((field) => ({ ...field, label: field.label.trim() })),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.templates.set(template.id, structuredClone(template));
    return structuredClone(template);
  }

  public delete(id: string): void {
    if (!this.templates.delete(id)) {
      throw VaultaError.from('NOT_FOUND', messages().errors.templates.notFound);
    }
  }

  public apply(templateId: string, base: Partial<EntryInput> = {}): EntryInput {
    const template = this.templates.get(templateId);
    if (template === undefined)
      throw VaultaError.from('NOT_FOUND', messages().errors.templates.notFound);
    if (base.data !== undefined && base.data.type !== template.entryType) {
      throw invalid(messages().errors.templates.dataMismatch);
    }
    const empty = emptyEntryInput(template.entryType, template.name);
    const customFields: CustomField[] = template.fields.map((field, index) => {
      const secret = field.secret || field.type === 'secret';
      return {
        id: randomUUID(),
        label: field.label,
        type: field.type,
        value: field.defaultValue,
        secret,
        searchable: !secret,
        order: index,
      };
    });

    const result: EntryInput = {
      ...empty,
      ...base,
      title: base.title ?? empty.title,
      folderId: base.folderId ?? empty.folderId,
      tags: base.tags === undefined ? empty.tags : [...base.tags],
      favorite: base.favorite ?? empty.favorite,
      note: base.note ?? empty.note,
      customFields: [
        ...customFields,
        ...(base.customFields === undefined ? [] : structuredClone(base.customFields)),
      ],
      data: base.data === undefined ? empty.data : structuredClone(base.data),
    };
    if (base.id === undefined) delete result.id;
    return result;
  }

  public snapshot(): EntryTemplate[] {
    return this.list();
  }
}

function validateTemplate(input: EntryTemplateInput): void {
  const name = input.name.trim();
  if (name.length < 1 || name.length > MAX_TEMPLATE_NAME_LENGTH) {
    throw invalidText(messages().errors.templates.nameLength.message(MAX_TEMPLATE_NAME_LENGTH));
  }
  if (!ENTRY_TYPES.includes(input.entryType))
    throw invalid(messages().errors.templates.typeInvalid);
  if (input.fields.length > MAX_TEMPLATE_FIELDS) {
    throw invalidText(messages().errors.templates.tooManyFields.message(MAX_TEMPLATE_FIELDS));
  }

  const labels = new Set<string>();
  for (const field of input.fields) {
    const label = field.label.trim();
    if (label.length < 1 || label.length > 80)
      throw invalid(messages().errors.templates.fieldLabelInvalid);
    const normalized = label.toLocaleLowerCase('de');
    if (labels.has(normalized)) throw invalid(messages().errors.templates.fieldLabelsNotUnique);
    labels.add(normalized);
    if (field.type === 'boolean' && typeof field.defaultValue !== 'boolean') {
      throw invalidText(messages().errors.templates.toggleDefaultMissing.message(label));
    }
    if (field.type === 'number' && typeof field.defaultValue !== 'number') {
      throw invalidText(messages().errors.templates.numberDefaultMissing.message(label));
    }
    if (
      field.type !== 'boolean' &&
      field.type !== 'number' &&
      typeof field.defaultValue !== 'string'
    ) {
      throw invalidText(messages().errors.templates.defaultInvalid.message(label));
    }
  }
}

function invalid(text: ErrorText): VaultaError {
  return VaultaError.from('INVALID_INPUT', text);
}

function invalidText(message: string): VaultaError {
  return new VaultaError('INVALID_INPUT', message);
}
