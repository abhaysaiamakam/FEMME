/**
 * The rating scales of M10.1 (D4). A rating is her own word in a number. The platform **stores and shows it and gives it no
 * meaning**: no threshold, band, average, comparison, warning or advice. Not clinically reviewed (DD-047).
 */
export interface RatingScale {
  key: 'mood' | 'energy' | 'fatigue' | 'pain';
  min: number;
  max: number;
  /** Words for the two ends only; the steps between have none. */
  lowest: string;
  highest: string;
  reviewStatus: 'NOT_CLINICALLY_REVIEWED';
}

const scale = (key: RatingScale['key'], min: number, max: number, lowest: string, highest: string): RatingScale => ({ key, min, max, lowest, highest, reviewStatus: 'NOT_CLINICALLY_REVIEWED' });

export const RATING_SCALES: Readonly<Record<RatingScale['key'], RatingScale>> = {
  mood: scale('mood', 1, 5, 'Very low', 'Very good'),
  energy: scale('energy', 1, 5, 'No energy', 'Full of energy'),
  fatigue: scale('fatigue', 1, 5, 'Not tired', 'Exhausted'),
  pain: scale('pain', 0, 10, 'No pain', 'Worst pain imaginable'),
};

/** Stress and sleep quality use the levels the profile already has (`StressLevel`, `SleepQuality`). */
export const LEVELLED_RATINGS = { stress: 'StressLevel', sleepQuality: 'SleepQuality' } as const;
