import type { Response } from 'express';

/** The cursor of the next page travels in a header, so the list bodies keep the shape they had (TD-70). */
export const NEXT_CURSOR_HEADER = 'X-Next-Cursor';

export function paged<T extends { id: string } | { versionId: string }>(response: Response, rows: T[], limit: number): T[] {
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  if (rows.length > limit && last) response.setHeader(NEXT_CURSOR_HEADER, 'id' in last ? last.id : last.versionId);
  return page;
}
