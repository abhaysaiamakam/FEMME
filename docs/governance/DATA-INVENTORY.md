# Data inventory

Generated from `backend/src/modules/data-rights/data-rights.registry.ts`; do not edit by hand. A test fails when this file differs.

Export, deletion and the retention purge follow these columns (M2.7). Periods per category are in `backend/src/modules/data-rights/retention/retention.policies.ts`; they are **owner-approved placeholders, not legally reviewed**, and no legal basis is established (R-27, M6.4). Backups would keep erased data until they expire; none exist yet (M6.2). Uploaded files and export archives are unencrypted until M5.1 (R-06). **No data owner is named per table** (GOV-015, owner to decide).

Erasure: CASCADE removed with the account row; ANONYMISE row kept, her identifier cleared; EXPLICIT the deletion workflow must remove it; RETAIN kept on purpose; NOT_HERS holds nothing about a patient.

Tables: 155. Categories of DAT-031 for which nothing is collected yet: VOICE_RECORDINGS, TRANSCRIPTS, AI_CONVERSATIONS, BEHAVIOURAL_TELEMETRY.

The AI conversation, message, memory and setting tables exist since M13.1 and are in her export and her deletion, but nothing in production writes a conversation until the assistant is built (M13.4); AI conversations therefore stay listed above as not yet collected.

| Table | Holds | Sensitivity | In her export | Erasure | Retention category |
|---|---|---|---|---|---|
| AccountReactivationToken | links that reactivate a deactivated account | SECURITY | no: credentials, tokens and sessions are never exported (D5) | CASCADE | SECURITY_CREDENTIALS |
| ActivityEntry | activity | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| AdaptationFeedback | her answers to "was this change helpful?" about changes to her experience | PERSONAL | yes | CASCADE | ACCOUNT |
| AdaptationOutcome | what became of each change to her experience: the setting, how it changed, the day and whole percentages (counts only; no value and no health data) | PERSONAL | yes | CASCADE | ADAPTATION_OUTCOMES |
| AiActionToken | a short-lived, single-use confirmation for one action FEMME AI prepared (M13.6): only a hash of the token, which draft and revision and content it was for, and whether it was used; never the token | SECURITY | no: a confirmation token is a credential: only its hash is stored, and credentials are never exported (D5) | CASCADE | AI_CONVERSATIONS |
| AiConversation | her conversations with FEMME AI (title and times; the words are in the messages) | HEALTH | yes | CASCADE | AI_CONVERSATIONS |
| AiMemoryItem | what she asked FEMME AI to remember (preferences and context, never health details) | PERSONAL | yes | CASCADE | AI_CONVERSATIONS |
| AiMessage | the words of her conversations with FEMME AI | HEALTH | yes | CASCADE | AI_CONVERSATIONS |
| AiMessageFeedback | what she said about one of FEMME AI's answers: one code (helpful, not helpful, unsafe, wrong record, other) and when; never free text | PERSONAL | yes | CASCADE | AI_CONVERSATIONS |
| AiRecordDraft | entries FEMME AI prepared from her own words for her to confirm, and has not saved: the kind, the values she said, the words they came from and whether she confirmed, discarded or let it expire (24 hours); not a health record until she confirms it | HEALTH | yes | CASCADE | AI_CONVERSATIONS |
| AiSetting | how long her AI conversations are kept | PERSONAL | yes | CASCADE | AI_CONVERSATIONS |
| AiTrace | what FEMME AI was given for each of her questions, by reference: kinds used, record references, rule versions and timings, and how each answer was made safe: what the urgent-symptom screen found, whether a model answer was used or replaced and why and which records and reviewed content an answer cited (tokens and keys; codes and counts only; never the question, the answer or any text) | PERSONAL | yes | CASCADE | AI_CONVERSATIONS |
| AiVendorRequest | a pointer to each request held by an AI provider that keeps data, so its deletion can be asked for (no content; empty unless such a provider is used) | SECURITY | no: an internal pointer used to delete what a provider holds; it holds none of her information | CASCADE | AI_CONVERSATIONS |
| Allergy | allergies | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| Appointment | her appointments | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| AppointmentNote | her notes about her appointments | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| AttemptDay | her optional attempts log | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| AuditEvent | who did what and when, ids only; may hold IP address, user agent and ids in resourceId | PERSONAL | yes | ANONYMISE | AUDIT_LOGS |
| AuthSession | sign-in sessions with IP address and user agent | SECURITY | no: credentials, tokens and sessions are never exported (D5) | CASCADE | SECURITY_CREDENTIALS |
| BehaviourDay | daily totals from her phone for the signals she switched on: a number a day, never an app name or content | PERSONAL | yes | CASCADE | ACCOUNT |
| BehaviourSetting | the phone signals she switched on | PERSONAL | yes | CASCADE | ACCOUNT |
| BleedingDay | bleeding days | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| CheckInOccurrence | check-in times planned from her schedules (times only) | HEALTH | yes | CASCADE | NOTIFICATION_HISTORY |
| CheckInPreference | her choices for check-in follow-ups | PERSONAL | yes | CASCADE | ACCOUNT |
| CheckInSchedule | check-ins and tracking reminders she chose (kind, days, time) | HEALTH | yes | CASCADE | ACCOUNT |
| ConditionPromptRefusal | conditions she asked not to be asked about | PERSONAL | yes | CASCADE | ACCOUNT |
| ConsentEvidence | consent decisions of erased accounts: purpose, policy version and hash, decision, times, a hash of the id | PERSONAL | no: exists only after the account is erased | RETAIN | CONSENT_EVIDENCE |
| ConsentPolicy | consent policy texts and versions | REFERENCE | no: platform reference content, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| ContentItem | governed content items | REFERENCE | no: platform reference content, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| ContentReview | review decisions and comments on content, with the sources as reviewed | STAFF | no: staff data, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| ContentVersion | governed content versions | REFERENCE | no: platform reference content, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| ContentVersionEvidence | evidence behind content | REFERENCE | no: platform reference content, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| ContentVersionRule | rules content relies on | REFERENCE | no: platform reference content, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| ContraceptionPeriod | contraception periods | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| Contraction | the contractions she timed | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| CyclePrediction | cycle estimates | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| CycleRecord | periods, including those set aside as duplicates | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| DeletionRequest | erasure ledger; her id and notice address only until it completes, then a hash of the id | PERSONAL | no: operational ledger | ANONYMISE | DATA_RIGHTS_LEDGER |
| DocumentConditionMention | conditions named in her documents, with the sentence and her answer | HEALTH | yes | CASCADE | MEDICAL_DOCUMENTS |
| DocumentEvent | the history of each of her documents (event names, times and ids only) | HEALTH | yes | CASCADE | MEDICAL_DOCUMENTS |
| DocumentExtraction | text extraction runs of a document | HEALTH | yes | CASCADE | MEDICAL_DOCUMENTS |
| DocumentObservation | values read from a document | HEALTH | yes | CASCADE | MEDICAL_DOCUMENTS |
| DocumentObservationReview | her reviews of those values | HEALTH | yes | CASCADE | MEDICAL_DOCUMENTS |
| DocumentProcessingOutbox | pending processing messages (ids only) | OPERATIONAL | no: internal queueing, no content of hers | CASCADE | TEMPORARY_PROCESSING |
| DocumentTag | her filing labels for documents | HEALTH | yes | CASCADE | MEDICAL_DOCUMENTS |
| DocumentTagLink | which documents carry which labels | HEALTH | yes | CASCADE | MEDICAL_DOCUMENTS |
| DuplicateDecision | her decisions about possible duplicates | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| EmailVerificationToken | email verification tokens | SECURITY | no: credentials, tokens and sessions are never exported (D5) | CASCADE | SECURITY_CREDENTIALS |
| EngagementDay | daily counts of which features and input methods she used (counts only; no content and no health value) | PERSONAL | yes | CASCADE | ENGAGEMENT_COUNTS |
| EvidenceSource | evidence sources | REFERENCE | no: platform reference content, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| EvidenceSourceRevision | earlier states of evidence sources | REFERENCE | no: platform reference content, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| ExportRequest | exports she asked for | OPERATIONAL | no: the exports themselves | CASCADE | DATA_RIGHTS_LEDGER |
| ExtractionCorrectionCount | daily counts of reviewed values per pipeline version, with no person, document or value | OPERATIONAL | no: counts only, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| FamilyHistoryEntry | family history | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| FeedingEntry | her feeding log | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| FertilityDocument | documents she linked to the fertility journey | HEALTH | yes | CASCADE | MEDICAL_DOCUMENTS |
| FertilityLogSetting | whether her attempts log is on | PERSONAL | yes | CASCADE | ACCOUNT |
| Finding | calculated findings about her records | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| FindingDeletionGeneration | which kinds of calculated summary you have deleted, and how often | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| FindingEvidence | which records each finding counted or left out | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| FindingEvidenceSet | that the records behind a finding were recorded | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| FindingInput | which records each finding used | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| FindingRulePin | which rule versions each finding used | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| FoodEntry | food | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| GovernanceDigest | that a weekly review reminder was sent, counts only | REFERENCE | no: platform reference content, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| GovernanceReview | periodic reviews of clinical knowledge | STAFF | no: staff data, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| HealthConsent | her consent decisions | PERSONAL | yes | CASCADE | CONSENT_EVIDENCE |
| HealthEvent | health events and healthcare interactions | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| HealthGoal | goals | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| HealthProfile | identity details of her health profile, including frozen legacy columns | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| HydrationEntry | drinks | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| IdempotencyRecord | hashes that stop a repeated request creating twice | OPERATIONAL | no: hashes only | CASCADE | TEMPORARY_PROCESSING |
| JournalEntry | journal text | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| JourneySelection | journeys she chose | PERSONAL | yes | CASCADE | ACCOUNT |
| KnownDevice | hashes of sign-in signatures seen lately, to report a new device | SECURITY | no: credentials, tokens and sessions are never exported (D5) | CASCADE | SECURITY_CREDENTIALS |
| LabFollowUpReminder | reminders she asked for after reviewing a document (ids and times only) | HEALTH | yes | CASCADE | NOTIFICATION_HISTORY |
| LaboratoryResult | laboratory results, including those set aside as duplicates | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| LegalHold | holds placed on an account, with a reason | PERSONAL | no: may be legally restricted; for legal review (M6.4) | ANONYMISE | DATA_RIGHTS_LEDGER |
| LifeStageEntry | the life stages she confirmed | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| LifestyleProfile | lifestyle profile | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| LoggingReminder | reminders she turned on to log what a finding still needs (which finding, what time) | HEALTH | yes | CASCADE | ACCOUNT |
| Measurement | measurements, including those set aside as duplicates | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| MedicalCondition | conditions | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| MedicalDocument | documents she uploaded (the files are in private storage) | HEALTH | yes | CASCADE | MEDICAL_DOCUMENTS |
| Medication | medications | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| MedicationDoseLog | doses taken, skipped or missed | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| MedicationReaction | medication reactions | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| MedicationReminder | reminders planned from her schedules (times only) | HEALTH | yes | CASCADE | NOTIFICATION_HISTORY |
| MedicationReminderPreference | her choices for all medication reminders | PERSONAL | yes | CASCADE | ACCOUNT |
| MedicationReminderSetting | which medications she wants reminding about | PERSONAL | yes | CASCADE | ACCOUNT |
| MedicationSchedule | medication schedules | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| MfaLoginChallenge | second-factor sign-in challenges | SECURITY | no: credentials, tokens and sessions are never exported (D5) | CASCADE | SECURITY_CREDENTIALS |
| MfaRecoveryCode | recovery code hashes | SECURITY | no: credentials, tokens and sessions are never exported (D5) | CASCADE | SECURITY_CREDENTIALS |
| MfaTotpFactor | second-factor secret | SECURITY | no: credentials, tokens and sessions are never exported (D5) | CASCADE | SECURITY_CREDENTIALS |
| MigraineEpisode | what came with headaches she marked as migraine episodes | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| MigraineEpisodeMedicine | doses she linked to a migraine episode and what she said about them | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| ModuleSelection | modules she switched on or off | PERSONAL | yes | CASCADE | ACCOUNT |
| MovementSession | the sessions in which she counted her baby's movements | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| NoHormonalMedicinesStatement | her statement that she does not use hormonal medicines | HEALTH | yes | CASCADE | ACCOUNT |
| Notification | notifications to her: a type code, ids and times; no text and no health content | PERSONAL | yes | CASCADE | NOTIFICATION_HISTORY |
| NotificationCategoryControl | paused and snoozed notification categories | PERSONAL | yes | CASCADE | ACCOUNT |
| NotificationDelivery | where each channel of a notification stands | PERSONAL | yes | CASCADE | NOTIFICATION_HISTORY |
| NotificationPreference | notification settings | PERSONAL | yes | CASCADE | ACCOUNT |
| NotificationSettings | quiet hours and daily limit for notifications | PERSONAL | yes | CASCADE | ACCOUNT |
| OnboardingState | onboarding progress | PERSONAL | yes | CASCADE | ACCOUNT |
| OnboardingStepControl | onboarding steps she postponed or dismissed | PERSONAL | yes | CASCADE | ACCOUNT |
| OutboxEvent | queued recalculation messages; some name her account id | OPERATIONAL | no: internal queueing, no content of hers | EXPLICIT | TEMPORARY_PROCESSING |
| PainDetail | what her pelvic pain or cramps were like, including answers only she can read | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| PainDetailMedicine | doses she linked to a pain record and what she said about them | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| PasswordResetToken | password reset tokens | SECURITY | no: credentials, tokens and sessions are never exported (D5) | CASCADE | SECURITY_CREDENTIALS |
| PatternSearchSetting | that she turned on the search of her own records for patterns | HEALTH | yes | CASCADE | ACCOUNT |
| PeriodsStoppedStatement | her statement that her periods have stopped, and the date of the last one | HEALTH | yes | CASCADE | ACCOUNT |
| PersonalisationControl | whether she paused the counting of how she uses the app | PERSONAL | yes | CASCADE | ACCOUNT |
| PersonalisationMetricDay | one aggregate number per day for the evaluation of personalisation; names no woman and keeps no group under five | OPERATIONAL | no: aggregate across women, not hers | NOT_HERS | ADAPTATION_OUTCOMES |
| PlanItem | her hospital bag checklist and birth plan | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| PmddDay | her private daily PMDD entries | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| PreferenceChange | the last changes to each of her experience preferences, so she can undo one | PERSONAL | yes | CASCADE | ACCOUNT |
| PreferenceEntry | her experience preferences: the ones she set and the suggestions she was shown | PERSONAL | yes | CASCADE | ACCOUNT |
| Pregnancy | pregnancies | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| PregnancyBodyChange | how she noted her body changing in her pregnancies | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| PregnancyDating | the bases she gave for dating her pregnancies | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| PregnancyMilestone | the milestones she noted in her pregnancies | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| PregnancyPhoto | the photographs she kept in her pregnancies (the files are exported too) | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| PregnancyTest | pregnancy tests she recorded | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| ProactiveDecision | why the proactive engine said or held back something for her, as reason codes | PERSONAL | yes | CASCADE | PROACTIVE_ITEMS |
| ProactiveKindStat | what she did with each kind of proactive item, as counts | PERSONAL | yes | CASCADE | ACCOUNT |
| ProactiveObservation | what FEMME noticed and offered to look at with her: references to her own records, a wording key and whole numbers and dates (no health value) | PERSONAL | yes | CASCADE | PROACTIVE_ITEMS |
| ProactiveRun | counts of one pass of the proactive scheduler; names no woman | OPERATIONAL | no: aggregate across women, not hers | NOT_HERS | PROACTIVE_ITEMS |
| ProfileLegacyData | legacy profile values kept unreviewed | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| ProfileSectionAssertion | statements such as "none known" for a profile section | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| RecordRevision | earlier versions of her records | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| ReportArtefact | the facts about a report she approved (when, how many pages, its checksum); the encrypted file is removed with it | HEALTH | yes | CASCADE | REPORTS |
| ReportDraft | a doctor-ready report she is preparing: her choices, her own words for the reason and questions, and a snapshot of what the report will say until it is rendered or expires | HEALTH | yes | CASCADE | REPORTS |
| ReproductiveHistory | reproductive history | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| ReproductiveObservation | cycle and fertility observations | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| RetentionRun | how many rows each purge removed | OPERATIONAL | no: counts only, not hers | NOT_HERS | DATA_RIGHTS_LEDGER |
| RuleDefinition | rules | REFERENCE | no: platform reference content, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| RuleUsage | where rule versions are used | REFERENCE | no: platform reference content, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| RuleVersion | rule versions | REFERENCE | no: platform reference content, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| RuleVersionEvidence | evidence behind rules | REFERENCE | no: platform reference content, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| SafetyNotice | which safety rule matched which of her records | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| SharePermission | access she granted or received (her export omits who the other person is, D5) | PERSONAL | yes | CASCADE | ACCOUNT |
| SkinHairDetail | where on her body she recorded acne, hair growth or hair loss | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| SleepEntry | sleep | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| StaffAccessGrant | break-glass requests: which account, why, what was accessed | STAFF | no: staff data (D5); her access history comes from audit events | ANONYMISE | AUDIT_LOGS |
| StaffAccessReview | periodic reviews of staff access | STAFF | no: staff data, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| StaffAccount | staff accounts | STAFF | no: staff data, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| StaffInvitation | staff invitations | STAFF | no: staff data, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| StaffRoleAssignment | staff roles | STAFF | no: staff data, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| StaffSession | staff sessions | STAFF | no: staff data, not hers | NOT_HERS | STAFF_AND_GOVERNANCE |
| SymptomEntry | symptoms, including those set aside as duplicates | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| TryingPeriod | when she was trying to conceive | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
| User | her account: email, password hash, status and security timestamps (the export leaves out the hash) | PERSONAL | yes | CASCADE | ACCOUNT |
| UserPreferences | time zone, language, units and interaction settings | PERSONAL | yes | CASCADE | ACCOUNT |
| WellbeingCheckIn | mood and stress check-ins | HEALTH | yes | CASCADE | MEDICAL_RECORDS |
