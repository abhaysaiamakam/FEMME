
import type { CyclePredictionType } from '../../../generated/prisma/client.js';

export interface CreateCyclePredictionInput {
  type: CyclePredictionType;

  predictedDate: string;

  cycleRecordId?: string | null;

  /**
   * Probability-like confidence score in the range 0 to 1.
   * Maximum four decimal places, matching Decimal(5,4).
   */
  confidence?: number | null;

  /**
   * Version identifier of the algorithm that generated the prediction.
   */
  algorithmVersion: string;

  /**
   * Optional structured generation metadata.
   * Must not contain unnecessary sensitive information.
   */
  metadata?: Record<string, unknown> | null;
}
