## 2026-11-24 — participant-game view (hh014 answer from the Versus owner)

Added by the Hapa Versus integration (Claude Code). The authoritative Versus rules engine is
`~/Desktop/hapa-verseUs-prototype`, which stays the authority for admission.

- New `src/game-participant.mjs`, wired as the `game-decision`, `game-decision-cancel` and
  `game-status` operations. It needs `HAPA_HARNESS_GAME_CONFIG` (private 0600).
- It is a separate `participant-game` view: no owner or shared memory, history, skills or tools.
- It makes one loopback model request per decision, under a deadline, and journals receipts as
  `game_decision` events. It refuses duplicates, tampered packets, foreign Avatars and any memory
  in the view.
- `model-context.mjs` is unchanged: the `participant_context_unqualified` author-only refusal
  stands.
- Test: `test/game-participant.test.mjs`, fixture provider. `npm test` passes 126/126.
- Live use ran in a **separate** supervisor, state root `~/.hapa-harness-versus`, port 61290. The
  production `.runtime` was not touched. Evidence is in Versus,
  `docs/integrations/evidence/milestone-c-model-decisions.json`.
- Not qualified: play quality, latency beyond the observed runs, and persona or conversation use.
  hh014 full-game acceptance stays with CJ.

## 2026-11-28 — participant-game v2 and game reviews (Versus AI competition, issue #9)

- **Why:** the Versus owner requested per-choice explanations, an exact agent/profile identity and a completed-game review operation for Addendum 13. CJ approved changing this repository for it in the Versus session.
- **What:**
  - `src/game-participant.mjs`: v2 explained decisions; `game-review` with a pack-bound citation enum; optional `participants` admission; `game-status.operations`.
  - `src/application.mjs` and `src/server.mjs`: the `game-review` route.
  - v1 and all memory/author boundaries are unchanged.
- **Evidence:** `npm test` 130/130, including the new `test/game-competition.test.mjs` (fixture provider, no model).
- **Live use:** the Versus supervisor root `~/.hapa-harness-versus` on 61290, with the existing loopback `qwen/qwen3.8-27b`. Results are recorded by Versus (its competition journal), not claimed here.
- **Not claimed:** review quality, play strength, throughput, or ingestion into any memory owner.

## 2026-11-28 — decision v3 (capsule) and review v2 (structured claims)

- **Why:** Versus AI competition assignment 02 (issue #10) needs structured post-mortem claims the host can validate deterministically, and a single owner-approved strategy capsule for a controlled lesson experiment. CJ approved this repository change.
- **What:** `src/game-participant.mjs` adds `decision-request/v3`, with capsule admission by exact hash from the private `approved_capsules` list, and `game-review-request/v2`, with structured claims, separate interpretations and action-kinded axioms. Status lists both.
- **Unchanged:** the participant view's memory, tool and author boundaries, and every earlier schema.
- **Evidence:** `npm test` 133/133, fixture provider only. Live use and results are recorded by Versus; quality is not claimed here.
