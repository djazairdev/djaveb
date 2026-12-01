import { normalizeLocalizedNumberInput } from '@djaveb/i18n';
import { z } from 'zod';

const canonicalizeAlgerianMobile = (raw: string): string | null => {
  const localized = normalizeLocalizedNumberInput(raw, 'en');
  const compact = localized.replace(/[\s\-().]/g, '');
  if (compact.length === 0) return null;
  let remainder: string;
  if (compact.startsWith('+')) {
    if (!compact.startsWith('+213')) return null;
    remainder = compact.slice(4);
  } else if (compact.startsWith('00213')) {
    remainder = compact.slice(5);
  } else if (compact.startsWith('213') && compact.length === 12) {
    remainder = compact.slice(3);
  } else if (compact.startsWith('0')) {
    if (compact.length !== 10) return null;
    remainder = compact.slice(1);
  } else {
    remainder = compact;
  }
  if (remainder.startsWith('0') && remainder.length === 10) {
    remainder = remainder.slice(1);
  }
  if (!/^[567]\d{8}$/.test(remainder)) return null;
  return `+213${remainder}`;
};

const DemoCallPhoneSchema = z.string().transform((value, context) => {
  const canonical = canonicalizeAlgerianMobile(value);
  if (canonical === null) {
    context.addIssue({
      code: 'custom',
      message: 'Enter a valid Algerian mobile number.',
    });
    return z.NEVER;
  }
  return canonical;
});

export const DemoCallRequestSchema = z.object({
  callType: z.enum(['order-confirmation']),
  callLanguage: z.enum(['darija', 'arabic', 'french']),
  phone: DemoCallPhoneSchema,
  consent: z.literal(true),
}).strict();

export type DemoCallRequest = z.infer<typeof DemoCallRequestSchema>;
