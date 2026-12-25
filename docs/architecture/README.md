# FEMME Technical Architecture

Architecture describes **how** the product requirements in [docs/product](../product/README.md) are realised. Every statement is labelled **[V]** verified in the repository, **[P]** proposed, or **[O]** open decision. A proposal is not evidence of implementation; implementation status lives in the [traceability matrix](../engineering/TRACEABILITY.md) and the [milestone tracker](../roadmap/MILESTONE-TRACKER.md).

| Doc | Covers (prompt subsystems 1–25) | Mermaid diagrams |
|---|---|---|
| [01-system-overview.md](01-system-overview.md) | 1 system context & overview; index of subsystems | overall architecture; unified input flow |
| [02-backend-data.md](02-backend-data.md) | 3 backend modules · 4 database · 5 health-record model · 6 identity & permissions · 7 consent & audit · 8 timeline | health-record ER; consent & access-control sequence; core record flow |
| [03-documents-jobs-storage.md](03-documents-jobs-storage.md) | 14 document pipeline · 15 jobs & events · 16 notifications · 19 storage · PDF reports | document processing sequence; notification flow |
| [04-intelligence.md](04-intelligence.md) | 9 intelligence service · 10 hybrid orchestration · 11 FEMME AI · 12 PAHE · 13 cross-condition engine · behaviour engine | orchestration; AI interaction; PAHE lifecycle; cross-condition analysis |
| [05-clients-integrations-offline.md](05-clients-integrations-offline.md) | 2 frontend (web & mobile) · 17 integrations · 18 offline & sync | integration flow; offline sync |
| [06-security-governance-operations.md](06-security-governance-operations.md) | 20 security · 21 clinical governance · 22 observability · 23 deployment · 24 backup/DR · 25 scalability | governance lifecycle; deployment & infrastructure |

Architecture decisions are recorded in [engineering/DECISIONS.md](../engineering/DECISIONS.md). Open decisions are in [roadmap/DEFERRED-DECISIONS.md](../roadmap/DEFERRED-DECISIONS.md).
