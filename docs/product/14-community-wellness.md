# 14 — FEMME Friends (Community) and Lifestyle & Wellness

Source: FEMME.md §16 (L1170–L1223), §17 (L1224–L1277). The medical-access rule (L1221) is specified as CON-030 in [02](02-consent-access-sharing.md). Moderation operations are in [17](17-safety-governance-admin.md).
Architecture: [01-system-overview.md](../architecture/01-system-overview.md) (social graph kept apart from the health authorisation path).

## 1. Community principles

- The social graph (friends, follows, communities, partners) is a **separate domain**. It never appears in the health authorisation path (CON-030).
- **Anonymous participation** uses a separate pseudonymous identity that is never displayed alongside her real profile. Re-identification risk is reduced through minimal profile data, no location and no metadata leakage (L1223).
- **Moderation:** reporting, review queues, sanctions, and escalation of self-harm or crisis content using SAF-005.
- **Health claims** posted by users are labelled as personal experience, not medical advice.

## 2. Requirements — community

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| COM-001 | FEMME Friends supports connection, education and shared experiences, creating a supportive environment around women's health. | L1170-1181 | Community module live behind its own consent and settings | CON-030 | M18.1 | PL |
| COM-010 | Social user profiles, separate from the health profile. | L1182-1183 | Social profile entity with only user-chosen fields | — | M18.1 | PL |
| COM-011 | Friends (mutual connections). | L1185 | Request/accept/remove; no health access (CON-030 tests) | CON-030 | M18.1 | PL |
| COM-012 | Following (one-way). | L1187 | Follow/unfollow; block | — | M18.1 | PL |
| COM-013 | Privacy settings (visibility of profile, posts, connections). | L1189 | Settings enforced in feed and search | — | M18.1 | PL |
| COM-014 | User-controlled profile information. | L1191 | Every field optional and editable | — | M18.1 | PL |
| COM-020 | Health-related feed. | L1192-1193 | Feed from followed people/communities; reviewed educational posts labelled | GOV-010 | M18.2 | PL |
| COM-021 | Anonymous community discussions with re-identification protection. | L1195, L1223 | Pseudonymous identity; no cross-linking in API responses; privacy review | SEC-030 | M18.2 | PL |
| COM-022 | Condition-specific communities. | L1197 | Communities per condition/life stage; joining never adds health data | — | M18.2 | PL |
| COM-023 | Shared experiences (posts, comments). | L1199 | Post/comment CRUD with moderation hooks | COM-042 | M18.2 | PL |
| COM-024 | Peer support. | L1201 | Support-request post type; crisis content routed to SAF-005 | SAF-005 | M18.2 | PL |
| COM-025 | Educational discussions (expert-led or reviewed content). | L1203 | Educational posts link reviewed content | GOV-010 | M18.2 | PL |
| COM-026 | Messaging (direct messages) with blocking and reporting; messages never auto-include health records. | L1205 | DM e2e; block/report; sharing health data in chat requires explicit share flow | CON-020 | M18.3 | PL |
| COM-030 | Partner mode: she may involve a partner in parts of her journey, with each part explicitly granted. | L1206-1209 | Partner link + per-item grants via share model | CON-020 | M18.4 | PL |
| COM-031 | Partner mode: pregnancy updates. | L1211 | Opt-in update stream | PRG-001 | M18.4 | PL |
| COM-032 | Partner mode: selected milestones. | L1213 | Milestone-level sharing | PRG-014 | M18.4 | PL |
| COM-033 | Partner mode: shared reminders. | L1215 | Reminder duplicated to partner only when she chooses | NOT-001 | M18.4 | PL |
| COM-034 | Partner mode: support information (reviewed guidance for partners). | L1217 | Reviewed content | GOV-010 | M18.4 | PL |
| COM-040 | Trusted-person sharing: share selected information with a trusted person or caregiver. | L1218-1219 | Uses scoped, expiring, revocable shares (CON-020..CON-028) | CON-020 | M18.4 | PL |
| COM-042 | Community participation protects privacy, provides moderation and reporting, and reduces identification risk for anonymous users. | L1223 | Report flow, moderator queue (GOV-050), anonymisation review | GOV-050 | M18.2 | PL |

## 3. Requirements — lifestyle and wellness

Wellness records (food, hydration, activity, sleep, stress, mood/energy) are **shared foundation records**. Conditions, fertility, pregnancy and the cross-condition engine reuse them. Their basic logging is therefore scheduled early (M10.1), while suggestions and resources come later (M17.3).

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| WEL-009 | Support everyday wellbeing beyond medical conditions. Kept as the original source requirement; split on 2026-12-07 (owner-approved M10.1 plan, ADR-032). Parent of WEL-044, WEL-045. | L1224-1233 | Wellness area in navigation | WEL-044, WEL-045 | M10.1 | PL — original acceptance criterion unchanged: met only when WEL-044, WEL-045 are TS |
| WEL-044 | Wellbeing records are usable by a woman with no condition recorded (server). Derived from WEL-009 on 2026-12-07. | L1224-1233 | Create and read every M10.1 record with no condition | — | M10.1 | AC — accepted 2026-12-07 (owner, M10.1; [record](../engineering/OWNER-DECISION-M10.1.md)); every M10.1 record is created and read with no condition recorded (e2e M10.1 suites) |
| WEL-045 | A wellness area in the application navigation (screen). Derived from WEL-009 on 2026-12-07. | L1224-1233 | Wellness area in navigation | WEL-044 | M4.5 | PL |
| WEL-001 | Food tracking (meals, simple categories; detailed nutrition per DD-037). | L1234-1235 | Food log CRUD; timeline branch | TML-004 | M10.1 | AC — accepted 2026-12-07 (owner, M10.1; [record](../engineering/OWNER-DECISION-M10.1.md)); meals in her words with optional food groups; edit, history, timeline; no calories or targets (e2e `food-hydration`) |
| WEL-002 | Hydration tracking. | L1237 | Hydration entries with units | HDF-031 | M10.1 | AC — accepted 2026-12-07 (owner, M10.1; [record](../engineering/OWNER-DECISION-M10.1.md)); drinks with a registry volume unit (e2e `food-hydration`) |
| WEL-003 | Personalised meal suggestions from reviewed nutrition content and her preferences, avoiding harmful dieting messaging (governance). | L1239 | Suggestions only from approved content; no calorie targets without governance approval | GOV-010 | M17.3 | PL |
| WEL-004 | Cycle-aware nutrition education. | L1241 | Reviewed content keyed by phase (estimated) | GOV-010 | M17.3 | PL |
| WEL-005 | PCOS-related nutrition information. | L1243 | Reviewed PCOS content | CND-PCOS-022 | M17.3 | PL |
| WEL-006 | Pregnancy nutrition guidance. | L1245 | = PRG-051 | PRG-051 | M12.4 | PL |
| WEL-007 | Relevant lifestyle observations (from her records, evidence-linked). | L1247 | Observations are findings with records | INT-020 | M17.3 | PL |
| WEL-020 | Physical activity tracking (manual + imported). Kept as the original source requirement; split on 2026-12-07 (owner-approved M10.1 plan, ADR-032). Parent of WEL-038, WEL-039. | L1248-1249 | Activity entries; import from IOP | WEL-038, WEL-039 | M10.1 | PL — original acceptance criterion unchanged: met only when WEL-038, WEL-039 are TS |
| WEL-038 | Manual physical activity entries. Derived from WEL-020 on 2026-12-07. | L1248-1249 | Activity entries with provenance and revisions | — | M10.1 | AC — accepted 2026-12-07 (owner, M10.1; [record](../engineering/OWNER-DECISION-M10.1.md)); manual activity entries with provenance and revisions (e2e `sleep-activity`) |
| WEL-039 | Imported physical activity with its source. Derived from WEL-020 on 2026-12-07. | L1248-1249 | Import from IOP with provenance | WEL-038 | M16.2 | PL |
| WEL-021 | Personalised workout suggestions (reviewed, condition/life-stage aware). | L1251 | Approved content only; pregnancy-safe filter | GOV-010 | M17.3 | PL |
| WEL-022 | Cycle-aware exercise education. | L1253 | Reviewed content | GOV-010 | M17.3 | PL |
| WEL-023 | Pregnancy-safe exercise education. | L1255 | = PRG-052 | PRG-052 | M12.4 | PL |
| WEL-024 | Exercise consistency. | L1257 | Consistency metric (deterministic) | INT-003 | M17.3 | PL |
| WEL-025 | Progress tracking against her goals. | L1259 | Goal progress view | IDN-013 | M17.3 | PL |
| WEL-030 | Sleep tracking (manual + imported). Kept as the original source requirement; split on 2026-12-07 (owner-approved M10.1 plan, ADR-032). Parent of WEL-040, WEL-041. | L1260-1261 | Sleep entries (duration, quality) with source | WEL-040, WEL-041 | M10.1 | PL — original acceptance criterion unchanged: met only when WEL-040, WEL-041 are TS |
| WEL-040 | Manual sleep entries. Derived from WEL-030 on 2026-12-07. | L1260-1261 | Sleep entries (duration, quality) with source | — | M10.1 | AC — accepted 2026-12-07 (owner, M10.1; [record](../engineering/OWNER-DECISION-M10.1.md)); manual sleep entries with duration and quality (e2e `sleep-activity`) |
| WEL-041 | Imported sleep with its source. Derived from WEL-030 on 2026-12-07. | L1260-1261 | Import from IOP with provenance | WEL-040 | M16.2 | PL |
| WEL-031 | Stress monitoring: self-reported stress levels, never inferred from device signals. | L1263 | Stress entries user-reported only (BEH-006) | — | M10.1 | AC — accepted 2026-12-07 (owner, M10.1; [record](../engineering/OWNER-DECISION-M10.1.md)); self-reported stress check-ins only; no writer takes stress from any signal (e2e `wellbeing`) |
| WEL-010 | Mood journal, plus daily mood, energy and fatigue entries. Kept as the original source requirement; split on 2026-12-07 (owner-approved M10.1 plan, ADR-032). Parent of WEL-042, WEL-043. | L1265, L90 | Mood/energy/fatigue entries; private journal with AI exclusion by default | CON-005, WEL-042, WEL-043 | M10.1 | PL — original acceptance criterion unchanged: met only when WEL-042, WEL-043 are TS |
| WEL-042 | Daily mood, energy and fatigue entries and a private journal that is never shared. Derived from WEL-010 on 2026-12-07. | L1265, L90 | Entries and journal owner-only; the journal has no share scope and is marked excluded from AI | HDF-014 | M10.1 | AC — accepted 2026-12-07 (owner, M10.1; [record](../engineering/OWNER-DECISION-M10.1.md)); mood, energy and fatigue entries written only by her, readable by others only through her explicit `WELLBEING` share (owner-confirmed reading of "owner-only"); the journal has no share and is excluded from findings and, by declaration until M13.2, from AI (e2e `wellbeing`) |
| WEL-043 | AI retrieval excludes the journal unless she consents. Derived from WEL-010 on 2026-12-07. | L1265, L90 | AI retrieval excludes the category without consent (AI-020 test) | WEL-042, CON-042 | M13.2 | AC — accepted 2026-12-18 (owner, M13.2; [record](../engineering/OWNER-DECISION-M13.2.md)); within scope: synthetic data, no model, no screens |
| WEL-032 | Relaxation exercises. | L1267 | Reviewed content | GOV-010 | M17.3 | PL |
| WEL-033 | Meditation. | L1269 | Reviewed content | GOV-010 | M17.3 | PL |
| WEL-034 | Breathing resources. | L1271 | Reviewed content | GOV-010 | M17.3 | PL |
| WEL-035 | Mental wellbeing resources (region-aware, including crisis lines). | L1273 | Reviewed, region-filtered | SAF-005 | M17.3 | PL |
| WEL-036 | Wellbeing check-ins (user-selected). | L1275 | = PRO-030 | PRO-030 | M8.3 | AC — accepted 2026-12-11 (owner, M8.3; [record](../engineering/OWNER-DECISION-M8.3.md)); wellbeing check-ins she chooses; an answer makes one record; e2e `check-in-responses`; synthetic data only |
| WEL-037 | Wellness features are educational and supportive, not substitutes for medical treatment or professional mental-health care. | L1277 | Disclaimer + professional-help links on wellness screens | SAF-011 | M17.3 | PL |

## 4. Open questions

DD-037 nutrition depth (food database, macros) and eating-disorder safeguards.
