import type { Prisma } from '../../generated/prisma/client.js';

interface PageItem {
  type: string;
  provenance: { sourceType: string; sourceId: string };
}

/** Adds where on her body a skin or hair symptom is, on the PCOS page, report and export (her rows only). */
export async function withBodyAreas<T extends PageItem>(tx: Prisma.TransactionClient, userId: string, items: T[]) {
  const ids = items.filter((item) => item.type === 'SYMPTOM').map((item) => item.provenance.sourceId);
  if (ids.length === 0) return items;
  const rows = await tx.skinHairDetail.findMany({ where: { userId, symptomEntryId: { in: ids } }, select: { id: true, symptomEntryId: true, areas: true } });
  const bySymptom = new Map(rows.map((row) => [row.symptomEntryId, row]));
  return items.map((item) => {
    const row = item.type === 'SYMPTOM' ? bySymptom.get(item.provenance.sourceId) : undefined;
    return row ? { ...item, bodyAreas: { id: row.id, areas: row.areas } } : item;
  });
}
