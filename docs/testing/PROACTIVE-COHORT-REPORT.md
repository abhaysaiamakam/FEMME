# Proactive engine: cohort simulation (M14.4 stage G)

Made-up women only; no database, no real person, no health value. Seed 20261220: 240 women, 90 days, four time zones, four behaviours (readers 46, mixed 56, dismissers 65, ignorers 73). Written by `proactive-cohort.spec.ts` with `WRITE_COHORT_REPORT=1`; re-running with the same seed gives the same numbers.

Policy **proactive-policy/1** (the one in use) against **proactive-policy/2-candidate** (a louder candidate: 3 a week, 24 hours apart). Draft numbers (DD-033), not clinical.

| Figure | proactive-policy/1 | proactive-policy/2-candidate | Difference |
|---|---|---|---|
| Items said | 4939 | 5677 | +738 |
| Opened | 1160 | 1340 | +180 |
| Dismissed | 1592 | 1785 | +193 |
| Ignored | 2187 | 2552 | +365 |
| Notified at once | 703 | 819 | +116 |
| In a digest | 1580 | 1787 | +207 |
| In the app only | 2656 | 3071 | +415 |
| Kinds paused after repeated dismissals | 156 | 199 | +43 |
| Women who got nothing in 90 days | 0 | 0 | +0 |

## Gates (must be zero for any policy that is used)

| Gate | proactive-policy/1 | proactive-policy/2-candidate |
|---|---|---|
| Cap breaches against the policy's own caps | 0 | 0 |
| Items said on stale or unknown support | 0 | 0 |
| Sensitive items sent as a notification | 0 | 0 |
| Items outside her window | 0 | 0 |

## Why candidates were not said

| Reason | proactive-policy/1 | proactive-policy/2-candidate |
|---|---|---|
| CAP_WEEK | 7140 | 1114 |
| EXPIRED | 1145 | 575 |
| FINDING_STALE | 1802 | 1767 |
| GAP | 2463 | 3 |
| KIND_PAUSED | 679 | 819 |
| LOW_VALUE | 2614 | 3727 |
| NOT_SELECTED | 1851 | 549 |
| SUPPORT_UNKNOWN | 4976 | 4781 |

## What this shows, and what it does not

It shows that the caps, the support rule, the window and the sensitivity rule hold for these women under both policies, and what a louder policy would change before any real woman is exposed. It does **not** show that anyone finds the engine useful or that it improves health: the behaviours are invented, and real use needs real women (R-08).
