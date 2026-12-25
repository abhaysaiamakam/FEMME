import type { INestApplication } from '@nestjs/common';

import { PrismaService } from '../../src/database/prisma/prisma.service.js';
import { deletionGeneration } from '../../src/modules/findings/deletion-generation.js';
import { FindingsComputeService, type ComputeSlot } from '../../src/modules/findings/findings-compute.service.js';

/**
 * A calculation that starts now, for tests. Production code reads the deletion generation when the calculation is asked
 * for and passes it in (M11.4 Amendment 2, B3), which is why the service itself has no form without it.
 */
export function computingNow(app: INestApplication) {
  return {
    compute: async (userId: string, analysisKey: string, slot: ComputeSlot) =>
      app.get(FindingsComputeService).compute(userId, analysisKey, slot, await deletionGeneration(app.get(PrismaService), userId, analysisKey)),
  };
}
