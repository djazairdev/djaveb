import { z } from 'zod';
import { iso4217CurrentCurrencyCodes } from './iso-4217-currency-codes.ts';

const activeCurrencyCodes: readonly string[] = typeof Intl.supportedValuesOf === 'function'
  ? Intl.supportedValuesOf('currency')
  : iso4217CurrentCurrencyCodes;
const isoCurrencyCodes = new Set<string>(activeCurrencyCodes);

export const CurrencyCodeSchema = z.string().refine((currency) => isoCurrencyCodes.has(currency));

export const MoneySchema = z.object({
  amount_minor: z.number().int().safe(),
  currency: CurrencyCodeSchema,
}).strict();

export const IdentifierSchema = z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);
export const MarketCodeSchema = z.string().trim().toUpperCase().regex(/^[A-Z]{2,3}$/);
export const PaginationSchema = z.object({
  limit: z.number().int().min(1).max(100).default(25),
  cursor: IdentifierSchema.optional(),
}).strict();

export type CurrencyCode = z.infer<typeof CurrencyCodeSchema>;
export type Money = z.infer<typeof MoneySchema>;
export type Identifier = z.infer<typeof IdentifierSchema>;
export type MarketCode = z.infer<typeof MarketCodeSchema>;
export type Pagination = z.infer<typeof PaginationSchema>;

export const createId = (prefix: string): Identifier => {
  const safePrefix = z.string().trim().min(1).max(20).regex(/^[a-z][a-z0-9_-]*$/).parse(prefix);
  return IdentifierSchema.parse(`${safePrefix}_${crypto.randomUUID()}`);
};

export const createMoney = (amountMinor: number, currency: CurrencyCode): Money =>
  MoneySchema.parse({ amount_minor: amountMinor, currency });

export const parseMoneyInput = (input: string, currencyValue: string): Money => {
  const currency = CurrencyCodeSchema.parse(currencyValue);
  const normalized = input.trim();
  const match = normalized.match(/^(-?)(\d+)(?:[.,](\d+))?$/);
  if (!match) throw new RangeError('Money input must be a decimal amount.');
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
  if (digits === undefined || !Number.isInteger(digits) || digits < 0) {
    throw new RangeError('Currency minor-unit precision is unavailable.');
  }
  const fraction = match[3] ?? '';
  if (fraction.length > digits) throw new RangeError('Money input has too many fractional digits.');
  const scale = 10n ** BigInt(digits);
  const majorUnits = BigInt(match[2]);
  const minorUnits = BigInt(fraction.padEnd(digits, '0') || '0');
  const amount = majorUnits * scale + minorUnits;
  const signed = match[1] === '-' ? -amount : amount;
  if (signed > BigInt(Number.MAX_SAFE_INTEGER) || signed < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError('Money input exceeds the safe integer range.');
  }
  return createMoney(Number(signed), currency);
};

export const addMoney = (left: Money, right: Money): Money => {
  const a = MoneySchema.parse(left);
  const b = MoneySchema.parse(right);
  if (a.currency !== b.currency) throw new RangeError('Money currencies must match.');
  const amountMinor = a.amount_minor + b.amount_minor;
  if (!Number.isSafeInteger(amountMinor)) throw new RangeError('Money amount exceeds the safe integer range.');
  return createMoney(amountMinor, a.currency);
};
