/**
 * The rules of a woman's stage history (M12.1 frozen plan §4), kept free of the database so they can be tested on their own.
 *
 * Her rows are one history in the order she confirmed them (`position`). A row's effective day is optional. A row without one
 * has no effective start or end date and is skipped when neighbours are compared. A row's effective end date is the effective
 * day of the next row that has one; it is read, never stored, so it cannot drift.
 */
export interface StageRow {
  position: number;
  /** YYYY-MM-DD, or null. */
  effectiveOn: string | null;
}

export type ChronologyProblem = 'BEFORE_EARLIER_STAGE' | 'AFTER_LATER_STAGE';

/** The effective day of the nearest dated row before `position`, and of the nearest dated row after it. */
export function datedNeighbours(rows: readonly StageRow[], position: number): { before: string | null; after: string | null } {
  let before: { position: number; day: string } | null = null;
  let after: { position: number; day: string } | null = null;
  for (const row of rows) {
    if (row.effectiveOn === null || row.position === position) continue;
    if (row.position < position && (before === null || row.position > before.position)) before = { position: row.position, day: row.effectiveOn };
    if (row.position > position && (after === null || row.position < after.position)) after = { position: row.position, day: row.effectiveOn };
  }
  return { before: before?.day ?? null, after: after?.day ?? null };
}

/**
 * Whether `day` may be the effective day of the row at `position`: not earlier than the nearest earlier dated row and not
 * later than the nearest later dated row. The same day is allowed (a stage can last a day). With no day there is nothing to
 * compare. For a new row, `position` is one past the last, so only the earlier rows matter.
 */
export function chronologyProblem(rows: readonly StageRow[], position: number, day: string | null): ChronologyProblem | null {
  if (day === null) return null;
  const { before, after } = datedNeighbours(rows, position);
  if (before !== null && day < before) return 'BEFORE_EARLIER_STAGE';
  if (after !== null && day > after) return 'AFTER_LATER_STAGE';
  return null;
}

/** Each row's effective end date: the effective day of the next row that has one. A row without a day has none. */
export function effectiveEnds(rows: readonly StageRow[]): Map<number, string | null> {
  const ordered = [...rows].sort((a, b) => a.position - b.position);
  const ends = new Map<number, string | null>();
  for (const row of ordered) ends.set(row.position, row.effectiveOn === null ? null : (datedNeighbours(ordered, row.position).after));
  return ends;
}

/** The history is consistent when no two dated rows are in the wrong order. Used to prove a write left it so. */
export function isConsistent(rows: readonly StageRow[]): boolean {
  const dated = [...rows].filter((row) => row.effectiveOn !== null).sort((a, b) => a.position - b.position);
  return dated.every((row, index) => index === 0 || dated[index - 1].effectiveOn! <= row.effectiveOn!);
}
