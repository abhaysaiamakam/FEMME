import { Prisma } from '../../generated/prisma/client.js';

/**
 * Splits a reported laboratory value into the numeric column (DECIMAL(14,5))
 * or, when it is not a plain number or exceeds that precision, the text
 * column. The reported text is kept exactly; nothing is rounded.
 */
export function toLaboratoryValue(rawValue: string): {
  value: Prisma.Decimal | null;
  textValue: string | null;
} {
  const normalized = rawValue.trim();

  const decimalPattern = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;

  if (!decimalPattern.test(normalized)) {
    return { value: null, textValue: normalized };
  }

  const unsigned = normalized.replace(/^[+-]/, '');
  const [integerPart, fractionPart = ''] = unsigned.split('.');
  const integerDigits = integerPart.replace(/^0+/, '') || '0';

  // Preserve values that exceed DECIMAL(14,5) as text.
  if (integerDigits.length > 9 || fractionPart.length > 5) {
    return { value: null, textValue: normalized };
  }

  return { value: new Prisma.Decimal(normalized), textValue: null };
}
