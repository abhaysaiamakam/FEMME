# Life stage as one input to the adaptive experience (M12.1, clarification 9)

The adaptive experience is built from **several independent inputs**: her primary life stage, her conditions, goals, preferences, enabled journeys and modules, and any other current context (a condition while pregnant, migraine with perimenopause). Each stays in its own authoritative place. None is copied into the stage and none is derived from it.

M12.1 adds the stage (`LifeStageEntry`) and a read interface (`LifeStageService.current(userId)` and `GET /life-stage`). It adds no combined "experience" object, no adaptive dashboard, content or reminders, and no frontend.

**Rules for every later milestone that combines these inputs (M14.1 to M14.5, M12.2 to M12.5, M13):**
1. Read each input separately, from where it lives.
2. A stage never hides, suppresses, disables or replaces a condition, journey, module, goal or preference, and nothing removes one because of the stage.
3. A stage is only what she confirmed. No code infers or changes it: from a record, a statement, her age, a cycle or how she uses the app. Suggestions are computed on request, never stored or sent.
4. `UNSET` is not a stage and not `TRACKING`. Every feature works while she is `UNSET`; none may require, prompt for or fall back on a stage.
5. The catalogue (`GET /life-stage/catalogue`) states availability only. A stage change never activates a module, journey, consent, share or notification.
6. Respect consent and her personalisation preferences (pause, reset, reverse). Engagement is never evidence of a health state.
7. Pregnancy notifications follow the **pregnancy record**, never the stage ([note](../api/M12.1-PREGNANCY-NOTIFICATIONS.md)).
