import { BadRequestException } from '@nestjs/common';

const CALENDAR_DATE_PATTERN =
  /^(?!0000)\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function parseCalendarDate(
  value: unknown,
  fieldName = 'date',
): Date {
  if (
    typeof value !== 'string' ||
    !CALENDAR_DATE_PATTERN.test(value)
  ) {
    throw new BadRequestException(
      `${fieldName} must use the YYYY-MM-DD calendar date format`,
    );
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);

  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value
  ) {
    throw new BadRequestException(
      `${fieldName} must be a valid calendar date`,
    );
  }

  return parsed;
}

export function serializeCalendarDate(
  value: Date | null,
): string | null {
  if (value === null) {
    return null;
  }

  if (
    !(value instanceof Date) ||
    Number.isNaN(value.getTime())
  ) {
    throw new Error(
      'Invalid calendar date returned by persistence layer',
    );
  }

  return value.toISOString().slice(0, 10);
}
