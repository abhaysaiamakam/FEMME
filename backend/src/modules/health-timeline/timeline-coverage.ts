/**
 * Health-record tables that have no timeline branch, and why (M2.5, TML-001). A test requires every health-record table to
 * be either in the timeline query or here, so a new record type cannot be left off by accident.
 */
export const NOT_ON_THE_TIMELINE: Readonly<Record<string, string>> = {
  HealthProfile: 'who she is, not something that happened',
  PregnancyPhoto: 'private photographs, kept off the timeline (M12.2, D7)',
  PregnancyBodyChange: 'her private notes on how her body is changing, kept off the timeline (M12.2, D6)',
  PregnancyDating: 'a basis for working out a date, not something that happened; the pregnancy itself is on the timeline (M12.2)',
  TryingPeriod: 'private conception records, kept off the timeline so that no shared view can reach them (M7.5, R1)',
  PregnancyTest: 'private conception records (M7.5, R1)',
  AttemptDay: 'the private attempts log (M7.5, D6)',
  PmddDay: 'private daily entries, kept off the timeline so that no shared view can reach them (M10.8, P2)',
  PainDetail: 'shown on its pain record’s item on the module page (M10.6/M10.7)',
  PainDetailMedicine: 'the dose has its own item; her answer is shown on the module page',
  SkinHairDetail: 'shown on its symptom’s item on the PCOS page (M10.4)',
  MigraineEpisodeMedicine: 'the dose has its own item; her answer is shown on the migraine page (M10.3)',
  FamilyHistoryEntry: 'a relative’s history, not an event in hers',
  LifestyleProfile: 'her typical habits, not an event',
  HealthGoal: 'an intention, not an event',
  ProfileSectionAssertion: 'a statement about whether a section is complete',
  PeriodsStoppedStatement: 'a statement for her pattern search, not something that happened on a date she is shown (M11.6)',
  MovementSession: 'a private baby-movement count, kept off the timeline like her other private pregnancy records (H3)',
  Contraction: 'a private contraction timer, kept off the timeline (H3)',
  FeedingEntry: 'a private log of feeds, several a day: kept off the timeline like her other private logs; its daily totals are in the postpartum overview (H3 stage D)',
  AppointmentNote: 'a line of her own notes about a visit, shown with that visit and not as an event of its own (H4)',
  PlanItem: 'a line of her hospital bag checklist or birth plan, a list and not an event (H3)',
  NoHormonalMedicinesStatement: 'a statement for her pattern search, not something that happened on a date she is shown (M11.6)',
};
