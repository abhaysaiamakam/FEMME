import { BadRequestException, Injectable, type ArgumentMetadata, type CanActivate, type ExecutionContext, type PipeTransform } from '@nestjs/common';

/**
 * One refusal of the NUL character (U+0000) in anything a client sends (TD-83, owner decision 2026-12-07). PostgreSQL
 * cannot store it, so without this a request carrying one ends in a server error. It is refused with a 400 before any
 * handler runs; every other character, including newlines, tabs, emoji and a literal backslash-zero, is unchanged.
 */
export const NUL_REFUSAL_MESSAGE = 'Text must not contain the NUL character';

const NUL = '\u0000';

/** A parsed upload: only its names are text; its bytes are a file and may contain any value. */
const isUploadedFile = (value: object): value is { originalname: string; fieldname?: string } =>
  typeof (value as { originalname?: unknown }).originalname === 'string' && ('buffer' in value || 'path' in value || 'size' in value);

/** Whether any string, or any object key, anywhere in the value holds a NUL. Walked without recursion, so depth cannot exhaust the stack. */
export function containsNul(value: unknown): boolean {
  const pending: unknown[] = [value];
  const seen = new Set<object>();

  while (pending.length > 0) {
    const item = pending.pop();

    if (typeof item === 'string') {
      if (item.includes(NUL)) return true;
      continue;
    }

    if (item === null || typeof item !== 'object' || ArrayBuffer.isView(item) || item instanceof ArrayBuffer || seen.has(item)) continue;
    seen.add(item);

    if (Array.isArray(item)) {
      for (const entry of item) pending.push(entry);
    } else if (isUploadedFile(item)) {
      pending.push(item.originalname, item.fieldname);
    } else {
      for (const key of Object.keys(item)) {
        if (key.includes(NUL)) return true;
        pending.push((item as Record<string, unknown>)[key]);
      }
    }
  }

  return false;
}

const refuse = (): never => {
  throw new BadRequestException(NUL_REFUSAL_MESSAGE);
};

/**
 * Checks the body, query, path parameters and cookies before any route guard runs, so no part of a request carrying a NUL
 * reaches authorisation or the database.
 */
@Injectable()
export class NulRefusalGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest<{ body?: unknown; query?: unknown; params?: unknown; cookies?: unknown }>();
    if (containsNul(request.body) || containsNul(request.query) || containsNul(request.params) || containsNul(request.cookies)) refuse();
    return true;
  }
}

/** The same refusal for what is parsed only after the guards: multipart fields and uploaded file names. */
@Injectable()
export class NulRefusalPipe implements PipeTransform {
  transform(value: unknown, _metadata: ArgumentMetadata): unknown {
    if (containsNul(value)) refuse();
    return value;
  }
}
