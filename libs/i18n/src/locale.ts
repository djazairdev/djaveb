import { localeCatalog, type Locale, type MessageKey } from './catalog.ts';
import { CurrencyCodeSchema } from '@djaveb/core';

export const resolveLocale = (preferred: string | null | undefined, marketDefault: string | null | undefined): Locale => {
  for (const candidate of [preferred, marketDefault]) {
    const normalized = candidate?.trim().toLowerCase().split(/[-_]/)[0];
    if (normalized && Object.hasOwn(localeCatalog, normalized)) return normalized as Locale;
  }
  return 'ar';
};

export const getDirection = (locale: Locale): 'rtl' | 'ltr' => locale === 'ar' ? 'rtl' : 'ltr';

export const normalizeLocalizedNumberInput = (input: string, locale: Locale): string => {
  const digitFormatter = new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 0 });
  const digits = new Map<string, string>();
  for (let digit = 0; digit < 10; digit += 1) {
    digits.set(digitFormatter.format(digit), String(digit));
    digits.set(String.fromCodePoint(0x0660 + digit), String(digit));
    digits.set(String.fromCodePoint(0x06f0 + digit), String(digit));
  }
  const decimalSeparator = new Intl.NumberFormat(locale).formatToParts(1.1)
    .find((part) => part.type === 'decimal')?.value;
  return Array.from(input, (character) => {
    const asciiDigit = digits.get(character);
    if (asciiDigit !== undefined) return asciiDigit;
    if (character === decimalSeparator || character === '\u066B') return '.';
    return character;
  }).join('');
};

export const formatMoneyInput = (amountMinor: number, currency: string, locale: Locale): string => {
  if (!Number.isSafeInteger(amountMinor)) throw new RangeError('Money amount must be a safe integer in minor units.');
  const currencyCode = CurrencyCodeSchema.parse(currency);
  const formatter = new Intl.NumberFormat(locale, { style: 'currency', currency: currencyCode });
  const fractionDigits = formatter.resolvedOptions().maximumFractionDigits;
  if (fractionDigits === undefined || !Number.isInteger(fractionDigits) || fractionDigits < 0) {
    throw new RangeError('Currency minor-unit precision is unavailable.');
  }
  const minorAmount = BigInt(amountMinor);
  const absoluteMinorAmount = minorAmount < 0n ? -minorAmount : minorAmount;
  const scale = 10n ** BigInt(fractionDigits);
  const integer = (absoluteMinorAmount / scale).toString();
  const fraction = (absoluteMinorAmount % scale).toString().padStart(fractionDigits, '0');
  const localizedDigits = (value: string): string => {
    const digitFormatter = new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 0 });
    return Array.from(value, (digit) => digitFormatter.format(Number(digit))).join('');
  };
  const decimalSeparator = formatter.formatToParts(1).find((part) => part.type === 'decimal')?.value;
  const minusSign = minorAmount < 0n
    ? new Intl.NumberFormat(locale).formatToParts(-1).find((part) => part.type === 'minusSign')?.value ?? '-'
    : '';
  return `${minusSign}${localizedDigits(integer)}${fractionDigits > 0 ? `${decimalSeparator ?? '.'}${localizedDigits(fraction)}` : ''}`;
};

export const translate = (
  locale: Locale,
  key: MessageKey,
  values: Readonly<Record<string, string>> = {},
): string => {
  const message = localeCatalog[locale][key] ?? localeCatalog.ar[key];
  return message.replace(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (placeholder, name: string) => values[name] ?? placeholder);
};

export const formatMoney = (
  amountMinor: number,
  currency: string,
  locale: Locale,
): string => {
  if (!Number.isSafeInteger(amountMinor)) throw new RangeError('Money amount must be a safe integer in minor units.');
  const currencyCode = CurrencyCodeSchema.parse(currency);
  const formatter = new Intl.NumberFormat(locale, { style: 'currency', currency: currencyCode });
  const fractionDigits = formatter.resolvedOptions().maximumFractionDigits;
  if (fractionDigits === undefined || !Number.isInteger(fractionDigits)) {
    throw new RangeError('Currency minor-unit precision is unavailable.');
  }
  const minorAmount = BigInt(amountMinor);
  const absoluteMinorAmount = minorAmount < 0n ? -minorAmount : minorAmount;
  const scale = 10n ** BigInt(fractionDigits);
  const majorUnits = absoluteMinorAmount / scale;
  const fractionUnits = absoluteMinorAmount % scale;
  const integerFormatter = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
  });
  const numberParts = integerFormatter.formatToParts(majorUnits);
  if (fractionDigits > 0) {
    const decimalSeparator = formatter.formatToParts(1).find((part) => part.type === 'decimal')?.value;
    if (!decimalSeparator) throw new RangeError('Currency decimal separator is unavailable.');
    const digitFormatter = new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 0 });
    const localizedFraction = fractionUnits.toString().padStart(fractionDigits, '0')
      .split('').map((digit) => digitFormatter.format(Number(digit))).join('');
    numberParts.push({ type: 'decimal', value: decimalSeparator }, { type: 'fraction', value: localizedFraction });
  }

  const numericPartTypes = new Set(['integer', 'group', 'decimal', 'fraction']);
  let insertedNumber = false;
  return formatter.formatToParts(minorAmount < 0n ? -1 : 1)
    .flatMap((part) => {
      if (!numericPartTypes.has(part.type)) return [part];
      if (insertedNumber) return [];
      insertedNumber = true;
      return numberParts;
    })
    .map((part) => part.value)
    .join('');
};

export const formatDateTime = (
  value: Date | number,
  locale: Locale,
  timeZone = 'Africa/Algiers',
): string => {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new RangeError('Date must be valid.');
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(date);
};
