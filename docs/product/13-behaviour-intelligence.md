# 13 — Digital Behaviour, Device and Lifestyle Intelligence

Source: FEMME AI addendum §7 (L3403–L3454) and the Digital Behaviour & Device Intelligence addendum (L3536–L3642).
Related: consent [02](02-consent-access-sharing.md) (CON-006), cross-condition [10](10-intelligence.md), PAHE [12](12-pahe-proactive.md), integrations [16](16-integrations-platform.md), wellness records [14](14-community-wellness.md).
Architecture: [04-intelligence.md §Behaviour](../architecture/04-intelligence.md), [05-clients-integrations-offline.md](../architecture/05-clients-integrations-offline.md).

## 1. Principles

- **Opt-in only**, with a separate permission per signal family (CON-006). Revocation stops collection and removes the signals from AI context.
- **Observation ≠ health information.** Increased screen time is an observation. Stress is something she reports, never something FEMME concludes (L3609).
- **No covert monitoring.** FEMME never reads messages, keystrokes, private app content or communications (L3621).
- **Platform reality** (L3610–L3619): Android usage stats require granted usage access. iOS Screen Time is entitlement-restricted, with no promise of app-wise data. Battery and charging data is limited. Health data comes via HealthKit or Health Connect.
- **Minimise.** Collect aggregated daily summaries, not raw event streams, unless DD-035 approves otherwise. Retention follows DAT-030.

## 2. Requirements — behaviour and wellness intelligence (FEMME AI §7)

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| BEH-001 | Personal Behaviour and Wellness Intelligence understands relevant daily routines and wellness patterns to give more contextual, personalised experiences. | L3403-3406 | Component exists with consent gating | CON-006 | M17.2 | PL |
| BEH-002 | With explicit permission and within platform limits, it may use: sleep duration and patterns; daily activity; screen-time summaries; charging/battery patterns as limited routine indicators; FEMME interaction patterns; recording frequency/consistency; self-reported mood, stress and energy; user-defined goals and routines. | L3408-3424 | Each signal maps to a consent purpose and platform capability matrix | BEH-010 | M17.1 | PL |
| BEH-003 | Signals are considered alongside what she voluntarily records. | L3426 | Behaviour observations stored separately; joined only in analysis with provenance | HDF-010 | M17.2 | PL |
| BEH-004 | Behavioural pattern understanding: analyse routine changes over time to contextualise health observations. E.g. more migraines during reduced sleep, higher self-reported stress and lower activity are offered as "overlapping patterns worth exploring" with an invitation to explore. | L3427-3436 | Golden scenario produces association wording with records, no causal claim | CXI-030 | M17.2 | PL |
| BEH-005 | Adaptive use: personalise the dashboard by selected goals, offer convenient logging methods, adjust reminders to user-selected schedules, identify when simpler tracking may help, provide wellness information based on chosen interests, help maintain recording habits. | L3437-3452 | Adaptations flow through PAHE controls (PAH-030) | PAH-023 | M17.2 | PL |
| BEH-006 | Behavioural signals are never used to infer sensitive medical conditions or psychological states without appropriate clinical evidence. Device activity, screen time and charging are not medical measurements or reliable health indicators. | L3454 | No finding type maps behaviour → condition/psych state; copy review; eval | GOV-030 | M17.2 | PL |

## 3. Requirements — signal collection (addendum §1, §4)

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| BEH-010 | Selected phone and integration information is collected only with explicit permission. | L3536-3538 | Collection disabled by default; enable flow explains purpose | CON-006 | M17.1 | PL |
| BEH-011 | Total daily screen time → overall usage patterns. | L3540-3542 | Android: UsageStats daily total; iOS: per DD-036 | BEH-050, BEH-051 | M17.1 | PL |
| BEH-012 | App-wise screen time → time by app category, where platform access permits. | L3543 | Category-level aggregation only; no app content | BEH-050 | M17.1 | PL |
| BEH-013 | Phone pickup frequency, where available. | L3544 | Platform-capability gated | BEH-050 | M17.1 | PL |
| BEH-014 | Phone usage at night → late-night activity patterns. | L3545 | Night window defined by her sleep schedule | BEH-011 | M17.1 | PL |
| BEH-015 | Sleep and wake-up patterns from supported health signals. | L3546 | From HealthKit/Health Connect sleep data (IOP) | BEH-053 | M17.1 | PL |
| BEH-016 | Charging times → regularity of charging routines. | L3547 | Limited, on-device aggregated | BEH-052 | M17.1 | PL |
| BEH-017 | Charging duration → broad charging habits. | L3548 | Same | BEH-052 | M17.1 | PL |
| BEH-018 | Battery usage patterns → device-use trends. | L3549 | Same | BEH-052 | M17.1 | PL |
| BEH-019 | Physical activity → daily movement/inactivity via authorised health data. | L3550 | From IOP sources | BEH-053 | M17.1 | PL |
| BEH-020 | Notification interaction → general engagement patterns, where permitted. | L3551 | Only FEMME's own notification interactions unless platform permits more | BEH-010 | M17.1 | PL |
| BEH-021 | FEMME app usage → feature-use frequency. | L3552 | Privacy-conscious product analytics (ANL-040) | ANL-040 | M17.1 | PL |
| BEH-022 | Daily routine changes → changes in patterns over time. | L3553 | Derived from the above by the engine | BEH-042 | M17.2 | PL |
| BEH-050 | Android: usage statistics including app usage via supported APIs with user-granted usage access. | L3610-3613 | Android implementation behind usage-access grant | M15.1 | M17.1 | PL |
| BEH-051 | iOS: Screen Time / Device Activity are entitlement-restricted, so unrestricted app-wise screen time or interaction history is never promised. | L3615 | iOS feature set documented per DD-036; UI never claims unavailable data | M15.1 | M17.1 | PL |
| BEH-052 | Charging and battery: limited device information, not unrestricted historical telemetry. | L3617 | Only foreground-observable/permitted signals | M15.1 | M17.1 | PL |
| BEH-053 | Health data via Apple HealthKit and Android Health Connect with user permission. | L3619 | = IOP-010/IOP-011 | IOP-010 | M16.2 | PL |
| BEH-054 | FEMME must not secretly monitor messages, keystrokes, private app content or personal communications. | L3621 | No permissions requested for these; app-store privacy review; code audit | — | M17.1 | IM — no such collection exists |

## 4. Requirements — analysis and engine (addendum §2, §3, §5)

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| BEH-030 | The value is in analysing changes over time, not in simply collecting data. | L3554-3557 | Engine outputs change findings, not raw dashboards of telemetry | BEH-042 | M17.2 | PL |
| BEH-031 | Example A: late-night phone use rises over two weeks. If wellness check-ins are enabled, FEMME asks whether her sleep or routine has changed. | L3559-3565 | Check-in only when enabled; neutral wording | PRO-030 | M17.2 | PL |
| BEH-032 | Example B: recorded sleep decreases while migraines increase. FEMME presents the association and asks whether she noticed the same. | L3567-3573 | Uses approved relationship CXI-055 | CXI-055 | M17.2 | PL |
| BEH-033 | Example C: activity declines vs her usual routine. FEMME asks about energy, activity or wellbeing. | L3575-3579 | Baseline-deviation finding + optional check-in | BEH-042 | M17.2 | PL |
| BEH-034 | Example D: charging and phone-routine changes inform device-habit understanding only, never as a health or emotional indicator. | L3581-3585 | No proactive health message from charging data alone (test) | BEH-006 | M17.2 | PL |
| BEH-040 | Digital Behaviour & Lifestyle Intelligence Engine, responsibility 1: collect authorised device and behavioural signals. | L3586-3593 | Collector respects per-signal consent | BEH-010 | M17.1 | PL |
| BEH-041 | Responsibility 2: build a historical picture of her usual routines (baseline). | L3595 | Baseline per signal with minimum-data rule | INT-003 | M17.2 | PL |
| BEH-042 | Responsibility 3: identify significant changes from her personal baseline. | L3597 | Deterministic change detection with thresholds from rule registry | GOV-030 | M17.2 | PL |
| BEH-043 | Responsibility 4: compare behavioural patterns with user-reported health information. | L3599 | Comparisons only via approved relationships | CXI-050 | M17.2 | PL |
| BEH-044 | Responsibility 5: identify potential relationships worth exploring (as questions, not conclusions). | L3601 | Output type "worth exploring" with evidence | CXI-030 | M17.2 | PL |
| BEH-045 | Responsibility 6: ask appropriate follow-up questions. | L3603 | Via proactive engine controls | PRO-045 | M17.2 | PL |
| BEH-046 | Responsibility 7: provide personalised wellness observations. | L3605 | Observations reference reviewed wellness content | GOV-010 | M17.2 | PL |
| BEH-047 | Responsibility 8: feed relevant, permissioned insights into FEMME AI and the Cross-Condition engine. | L3607 | AI/CXI receive behaviour findings only with CON-006 consent | CON-006 | M17.2 | PL |
| BEH-048 | Distinguish observed device behaviour from health information. | L3609 | Separate record class `BEHAVIOUR_OBSERVATION`; never in health-record tables | HDF-010 | M17.1 | PL |
| BEH-060 | Fit: phone/device signals → behaviour intelligence (baseline, changes, trends, routines) → cross-condition comparison with authorised records → FEMME AI (contextual observations, questions, support). | L3622-3638 | Data-flow implemented as in [architecture](../architecture/04-intelligence.md) | BEH-047 | M17.2 | PL |
| BEH-061 | FEMME understands selected daily-life patterns she chooses to share, without pretending a phone reveals everything about her health or private life. | L3640-3642 | Product copy states limitations; no over-claiming | GOV-020 | M17.2 | PL |

## 5. Open questions

DD-035 raw vs aggregated signal storage · DD-036 iOS capability set (Screen Time / DeviceActivity entitlement feasibility).
