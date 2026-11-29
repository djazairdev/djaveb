import { OrderConfirmationInputSchema, parseMoneyInput, type WorkflowTemplateCatalogResponse } from '@djaveb/api-client';
import { formatMoneyInput, normalizeLocalizedNumberInput, type Locale } from '@djaveb/i18n';

export type OrderTemplate = WorkflowTemplateCatalogResponse['templates'][number];
export type TemplateInputDraft = Readonly<Record<string, string>>;
export type TemplateFieldError = 'required' | 'invalid' | 'amount' | 'unsupported';
export type TemplateValidationResult =
  | Readonly<{ success: true; input: ReturnType<typeof OrderConfirmationInputSchema.parse> }>
  | Readonly<{ success: false; errors: Readonly<Record<string, TemplateFieldError>> }>;

const supportedFields = ['orderReference', 'item', 'amount', 'quantity', 'deliveryArea'] as const;
const supportedFieldSet = new Set<string>(supportedFields);

export const getOrderTemplateSampleDraft = (template: OrderTemplate, locale: Locale): TemplateInputDraft | undefined => {
  if (template.template.id !== 'order-confirmation' || template.template.version !== 1) return undefined;
  const sample = OrderConfirmationInputSchema.safeParse(template.template.sampleInputs);
  if (!sample.success) return undefined;
  const fieldIds = new Set(template.template.inputFields.map((field) => field.id));
  if (supportedFields.some((field) => !fieldIds.has(field))) return undefined;
  const values: Record<string, string> = {};
  for (const field of template.template.inputFields) {
    if (!supportedFieldSet.has(field.id)) return undefined;
    const expectedType = field.id === 'amount' ? 'money' : field.id === 'quantity' ? 'integer' : 'string';
    if (field.valueType !== expectedType) return undefined;
    const value = sample.data[field.id as keyof typeof sample.data];
    if (field.valueType === 'money' && field.id === 'amount' && typeof value === 'object' && value !== null) {
      values[field.id] = formatMoneyInput(value.amount_minor, value.currency, locale);
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      values[field.id] = new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 0 }).format(value);
    } else if (typeof value === 'string') {
      values[field.id] = value;
    } else {
      return undefined;
    }
  }
  return Object.freeze(values);
};

export const validateOrderTemplateDraft = (
  template: OrderTemplate,
  draft: TemplateInputDraft,
  locale: Locale,
): TemplateValidationResult => {
  if (template.template.id !== 'order-confirmation' || template.template.version !== 1) {
    return { success: false, errors: { _form: 'unsupported' } };
  }
  const errors: Record<string, TemplateFieldError> = {};
  const candidate: Record<string, unknown> = {};
  for (const field of template.template.inputFields) {
    if (!supportedFieldSet.has(field.id)) {
      errors[field.id] = 'unsupported';
      continue;
    }
    const rawValue = draft[field.id] ?? '';
    if (rawValue.trim().length === 0) {
      if (field.required) errors[field.id] = 'required';
      continue;
    }
    if (field.valueType === 'string' && ['orderReference', 'item', 'deliveryArea'].includes(field.id)) {
      candidate[field.id] = rawValue.trim();
      continue;
    }
    if (field.valueType === 'integer' && field.id === 'quantity') {
      const normalized = normalizeLocalizedNumberInput(rawValue.trim(), locale);
      if (!/^-?\d+$/.test(normalized)) errors[field.id] = 'invalid';
      else candidate[field.id] = Number(normalized);
      continue;
    }
    if (field.valueType === 'money' && field.id === 'amount') {
      const sample = OrderConfirmationInputSchema.safeParse(template.template.sampleInputs);
      if (!sample.success) {
        errors[field.id] = 'unsupported';
        continue;
      }
      try {
        candidate[field.id] = parseMoneyInput(normalizeLocalizedNumberInput(rawValue, locale), sample.data.amount.currency);
      } catch {
        errors[field.id] = 'amount';
      }
      continue;
    }
    errors[field.id] = 'unsupported';
  }
  for (const field of supportedFields) {
    if (!template.template.inputFields.some((inputField) => inputField.id === field)) errors[field] = 'unsupported';
  }
  if (Object.keys(errors).length > 0) return { success: false, errors: Object.freeze(errors) };
  const parsed = OrderConfirmationInputSchema.safeParse(candidate);
  if (!parsed.success) {
    const schemaErrors: Record<string, TemplateFieldError> = {};
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? '_form');
      schemaErrors[field] = field === 'amount' ? 'amount' : 'invalid';
    }
    return { success: false, errors: Object.freeze(schemaErrors) };
  }
  return { success: true, input: parsed.data };
};
