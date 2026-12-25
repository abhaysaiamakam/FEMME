import type { Prisma } from '../../generated/prisma/client.js';

interface PageItem {
  type: string;
  provenance: { sourceType: string; sourceId: string };
}

/** Adds what she recorded about an episode to its headache on the migraine page, report and export (her rows only). */
export async function withEpisodeDetails<T extends PageItem>(tx: Prisma.TransactionClient, userId: string, items: T[]) {
  const ids = items.filter((item) => item.type === 'SYMPTOM').map((item) => item.provenance.sourceId);
  if (ids.length === 0) return items;
  const episodes = await tx.migraineEpisode.findMany({
    where: { userId, symptomEntryId: { in: ids } },
    include: { medicines: { orderBy: { createdAt: 'asc' }, select: { doseLogId: true, response: true } } },
  });
  const bySymptom = new Map(episodes.map((episode) => [episode.symptomEntryId, episode]));
  return items.map((item) => {
    const episode = item.type === 'SYMPTOM' ? bySymptom.get(item.provenance.sourceId) : undefined;
    if (!episode) return item;
    const { id, nausea, lightSensitivity, soundSensitivity, headAreas, triggers, triggerNote, weather, weatherNote, medicines } = episode;
    return {
      ...item,
      migraineEpisode: {
        id, nausea, lightSensitivity, soundSensitivity, headAreas,
        possibleTriggers: triggers, possibleTriggerNote: triggerNote, weather, weatherNote, medicines,
      },
    };
  });
}
