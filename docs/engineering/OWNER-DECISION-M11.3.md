# M11.3 Analytical methods library: acceptance record

**Decided by the owner on 2026-12-12:** "Accept M11.3", answering "Do you accept M11.3, with CXI-025 and CXI-027 left open?". The work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database was not touched.

Milestone: M11.3 (P11, wave W6). Plan: [M11.3-PLAN](M11.3-PLAN.md) (SHA-256 `3ec4943c0ac3d29a149173f5fe2b006dd73b4e6d24f20b683b5b49e3536af6e7`), with owner decisions D11 and the revised D12 ([validation](M11.3-D12-VALIDATION.md)). Stage records [A](M11.3-STAGE-A.md), [B](M11.3-STAGE-B.md), [C](M11.3-STAGE-C.md), [D](M11.3-STAGE-D.md). Design: [ADR-084](DECISIONS.md).

Code at acceptance: uncommitted on `feat/m0.4-m2.2-foundation`, after `1059c15`. Code-tree fingerprint `deaeeaba55e0c0fd7743c4f42297860124f832bdfe90ae19d5382920951a78a7`, that of the all-green verification run (unit 1952, e2e 2229, Python 1357).

## 1. Status changes
| Item | Now |
|---|---|
| M11.3 | **Accepted** (synthetic data and synthetic relationships) |
| CXI-023, CXI-024, CXI-026, CXI-028, CXI-029, INT-003 | **AC** |
| ADR-084 | **Accepted** |

## 2. Left open
| Item | Why |
|---|---|
| CXI-025 trend | Trends are described, never named (D12) |
| CXI-027 correlation | Strength only, no interval or test (D12) |

## 3. Not decided by this acceptance
R-56 (accepted M7.3 cycle-length trend false alarms); DD-028, DD-047 and DD-016; TD-120, TD-121, TD-122; the draft relationship documents (not written); committing this work.

## 4. What this acceptance does not mean
**No relationship is approved**, so production computes nothing. Nothing is shown to anyone (M11.4, screens). The timing test can mislead when a weekly rhythm lines up with a regular cycle, or when logging is heavier on some cycle days; at 6 cycles it finds a doubling of risk only about 15% of the time ([Stage D](M11.3-STAGE-D.md)). Nothing is clinically or statistically reviewed. Synthetic data only: **not ready for real health data**.
