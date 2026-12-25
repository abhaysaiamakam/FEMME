# Phase and Milestone Dependencies

Edges mean "must be complete (Tested or better) before". Phase numbers are an ordering, not a strict timeline: independent tracks can run in parallel when capacity allows. Milestone-level dependencies are in the [tracker](MILESTONE-TRACKER.md#summary).

```mermaid
flowchart TB
  P0["P0 Engineering baseline"] --> P1["P1 Identity, security & consent"]
  P0 --> P2["P2 Health data foundation & data rights"]
  P1 --> P2
  P1 --> P3["P3 Clinical governance & safety"]
  P1 --> P4["P4 Web app v1"]
  P2 --> P4
  P2 --> P5["P5 Secure documents & labs"]
  P4 --> P5
  P1 --> P6["P6 Real-data readiness (G2)"]
  P2 --> P6
  P3 --> P6
  P5 --> P6
  P2 --> P7["P7 Deterministic & reproductive"]
  P3 --> P7
  P4 --> P7
  P0 --> P8["P8 Notifications"]
  P3 --> P8
  P1 --> P9["P9 Clinical connection"]
  P2 --> P9
  P2 --> P10["P10 Lifestyle & conditions"]
  P3 --> P10
  P5 --> P10
  P7 --> P10
  P7 --> P11["P11 Cross-condition engine"]
  P10 --> P11
  P3 --> P12["P12 Life stages"]
  P8 --> P12
  P10 --> P12
  P6 --> P13["P13 FEMME AI"]
  P7 --> P13
  P11 --> P13
  P4 --> P14["P14 PAHE & proactive"]
  P8 --> P14
  P11 --> P14
  P13 --> P14
  P2 --> P15["P15 Mobile, offline, multimodal"]
  P4 --> P15
  P13 --> P15
  P2 --> P16["P16 Integrations"]
  P15 --> P16
  P15 --> P17["P17 Behaviour & wellness"]
  P11 --> P17
  P1 --> P18["P18 Community"]
  P3 --> P18
  P9 --> P18
  P11 --> P19["P19 Validated ML"]
  P13 --> P19
  P6 --> P20["P20 Scale & assurance (G3)"]
```

## Parallel tracks

| Track | Phases | Can start when |
|---|---|---|
| Platform & data | P0 → P1 → P2 → P6 | immediately |
| Governance | P3 | M1.4 done (reviewer roles); **reviewer sourcing DD-047 is the critical path** |
| Web | P4 | M1.1 + M2.6 done |
| Documents | P5 | M2.3 (labs) / ADR-013 (storage) |
| Intelligence | P7 → P11 → P19 | M2.1 + M3.3 |
| Engagement | P8 → P14 | M0.5 |
| Clinical | P9 | M1.3 + M2.6 |
| Conditions & life stages | P10 → P12 | governance packs signed |
| AI | P13 | Gate G2 + M7.1 (assistant v1 can begin with education/records; pattern explanations wait for M11.4) |
| Mobile | P15 | M2.6 + ADR-012; voice/image wait for M13.5/M13.3 |
| Ecosystem | P16, P17, P18 | per table above |

## Critical path to first real users (Gate G2)

`M0.2 → M0.3 → M1.1 → M1.2 → M1.4 → M1.3 → M2.1 → M2.2 → M2.7 → M3.1 → M3.3 → M3.4 → M5.1 → M6.1 → M6.2 → M6.4 → M6.5 → G2`

The web track (P4, Gate G1) and P5 extraction quality run alongside this path.

## Known cross-phase orderings

Phase numbers group work by theme, so a few milestones must run *after* a milestone of a higher-numbered phase. They are intentional, enforced by the tracker's "Depends on" column, and listed here so nobody plans from phase numbers alone:

| Milestone | Must follow | Why |
|---|---|---|
| M1.5 Health profile completion | M2.1, M2.2 | typed profile sections need the provenance taxonomy and revision history |
| M1.3 Consent bootstrap (activation) | M1.4 RBAC, or an audited interim CLI | policy activation is an admin action |
| M7.4 Cycle-linked logging, M7.5 Fertility | M10.1 Lifestyle records + shared pain model | mood/energy/pain/sleep records are shared foundation records scheduled in M10.1 |
| M6.3 Incident response | M6.4 DPDP review | breach-notification templates need the legal review |

The generated consistency audit (2026-12-04) found no other case where a requirement completes before something it depends on starts, apart from dependencies that are already Tested.

## Owner rulings on the graph

| Date | Ruling |
|---|---|
| 2026-12-06 | **P3 follows its milestone dependency.** The governance track (M3.1, M3.3 and the later P3 milestones) starts when its milestone dependencies are met: M3.1 depends on M1.4 (Tested), as the tracker, the P3 row of the master roadmap and the parallel-tracks table above say. The `P1 → P3` phase edge in the diagram does not hold P3 back. This changes nothing about P1's own closure: P1's exit criterion, including R-08 (legally reviewed consent text, M6.4), is unaffected. The ruling covers P3 only; it does not extend to P7's `P4 → P7` edge, and the P0 exception for P3 work still needs the owner's separate approval |

