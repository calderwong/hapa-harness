# Participant-game view (game decisions)

**Stage:** First Pass / Prototype. Added 24 November 2026 for Hapa Versus Milestone C. This is the
Versus owner's answer to hh014: the rules engine is the Hapa Versus checkout, and it
stays the authority.

## Why a separate view

`model-context.mjs` refuses every non-author view (`participant_context_unqualified`). That
refusal protects owner memory, and it is **unchanged**. A game seat does not need Avatar memory. It
needs one bounded choice over facts the game host already holds.

So this view is qualified separately (`hapa.participant-view/v1`, mode `participant-game`). It
does **not** grant:
- memory, shared memory or conversation history;
- skills or tools;
- export, repair or retries.

A participant is never relabelled as an author.

## Operation

Operations: `POST /v1/harness/game-decision`, `/game-decision-cancel` and `/game-status`. They need
a bearer token and are loopback only.

The input is `{ request, deadline_ms }`, where `request` is `hapa.versus.decision-request/v1`:

- **`ref`:** `match_id`, `session_epoch`, `seat`, `controller_binding_revision`, `avatar_id`,
  `avatar_identity_revision`, `tick`, `phase_id`, `kind` (plan or response), `request_id`,
  `choice_id`, `decision_state_hash`, `input_hash`.
- **`view`:** the public board facts at the decision boundary. Any `memory`, `records`, `history`,
  `conversation`, `tools`, `instructions` or `system` field is refused with
  `participant_view_exceeded`.
- **`decisions`:** at most 8. Each has at most 8 options, every one already legal per the host.

The Harness then:
1. recomputes `input_hash = sha256(canonical({view, decisions}))` and refuses a mismatch;
2. refuses an Avatar the private config does not list;
3. consumes the `request_id` once;
4. sends **one** request to the configured loopback model, with a strict JSON schema whose option
   fields are enums of this packet's keys, under `deadline_ms`;
5. journals the receipt as event `game_decision`, with the model as the producer.

The result is `{ proposal | null, receipt }`. The receipt outcome is one of `proposal`,
`deadline`, `invalid_output`, `provider_error`, `provider_unavailable` or `cancelled`.

The host validates and admits. Versus re-checks:
- the epoch, Tick, state fingerprint and consumption;
- the receipt's request ID and digest;
- every choice against its own key map;
- the resulting plan through the shared validator.

Otherwise the host plays its stored heuristic fallback.

## Configuration

The private config file must be mode 0600 and owned by the user; it is set with
`HAPA_HARNESS_GAME_CONFIG`:

Replace each port placeholder with an approved local provider port in a private file.

```json
{"provider":{"kind":"openai-compatible","url":"http://127.0.0.1:${DEFAULT_PORT}/v1/chat/completions","model":"qwen/qwen3.8-27b","reasoning_effort":"none","max_tokens":300},"avatars":["red-reaper"]}
```

- The model is the one Harbor already uses for Red. `reasoning_effort: none` keeps the answer in
  the content channel; with thinking on, the reasoning consumed the budget and the content was empty.
- Versus runs its own supervisor state root, separate from the Harness's production `.runtime`:

```bash
HAPA_HARNESS_STATE="${PRIVATE_GAME_STATE:?Specify an isolated state directory}" \
  HAPA_HARNESS_GAME_CONFIG="${PRIVATE_GAME_CONFIG:?Specify the private game binding}" node src/server.mjs
```

## Evidence and limits

- Test: `test/game-participant.test.mjs` (fixture provider). It covers one request, the strict
  schema, the receipt and no memory; duplicates; deadline; invalid output; memory, foreign Avatar
  and tampered packets; an unavailable provider; cancellation; and the binding checks.
- Live: `hapa-verseUs-prototype/docs/integrations/evidence/milestone-c-model-decisions.json`.
- Not qualified:
  - quality of play;
  - latency beyond the observed runs;
  - any persona or conversation use;
  - non-loopback providers;
  - pre-upgrade interrupted requests without a recorded receipt; see the recovery boundary below.

## v2 — explained decisions and completed-game reviews (28 November 2026)

Added for the Hapa Versus AI competition (Versus issue #9, Addendum 13). This uses the same participant view, with the same refusals, and no memory, tools, author context, export, repair or retries. v1 is unchanged.

- **Admission:** an optional `participants` list in the private config admits competition identities, for example `["versus-competitor"]`, separately from `avatars`. A participant is never relabelled as an author or an Avatar.
- **`hapa.versus.decision-request/v2`:**
  - **Ref:** `run_id`, `participant_id`, `participant_revision`, `agent_instance_id` and `agent_config_hash`. These replace the two Avatar fields.
  - **Output:** the strict schema adds a declared `why`/`expect`/`risk` per choice, a plan `summary` and one `alternative`, written with the choice. Option fields remain enums of the packet's own keys.
  - **Receipt `hapa.game-decision-receipt/v2`:** carries that identity, `policy_hash`, `output_schema_hash`, `sampling`, and `served` (the provider-reported model, system fingerprint and finish reason).
  - **Limits:** deadline ≤ 120 s; `explained_max_tokens` is optional, default 900.
- **`game-review`** (`POST /v1/harness/game-review`, `hapa.versus.game-review-request/v1`): one completed-game post-mortem per request.
  - **Evidence:** a host-supplied pack of at most 24 KB, bound by `evidence_hash`, with memory/history/tools fields refused. `review_id` is consumed once.
  - **Output:** a strict schema whose every reference is an enum of the pack's own `citations` (≤ 160). The Harness re-checks the references, so an out-of-pack reference is `invalid_output`, never repaired.
  - **Receipt:** `hapa.game-review-receipt/v1` with `match_authority: 'none'`; journal event `game_review`.
  - **Limits:** deadline ≤ 300 s; `review_max_tokens` is optional, default 2400.
- **`game-status`:** now lists `participants` and an `operations` map (schemas, limits, policy hashes) that the game host negotiates from.

**Tests:** `test/game-competition.test.mjs` (fixture provider), covering:
- v2 identity, strict schema and receipt;
- refusals: unadmitted participant, memory in the view, deadline bound;
- review citations constrained, and an out-of-pack reference counted as invalid output;
- duplicate review, evidence hash mismatch, memory in the pack, foreign participant and size limit.

**Not qualified by these tests:** quality of play or reviews, latency, or live backend quiescence. Durable consumption is covered separately below; the game host still owns match admission.

## v3 decisions (strategy capsule) and v2 reviews (structured claims) — 28 November 2026

Added for Versus AI competition assignment 02 (issue #10). CJ approved changing this repository. This uses the same bounded view; v1/v2 decisions and v1 reviews are unchanged.

- **`hapa.versus.decision-request/v3`:** v2 plus one `capsule` {id, revision, text ≤ 600 chars, hash}.
  - **Admission:** the capsule is admitted only when `hash = sha256(text)` and that hash is on the private config's optional `approved_capsules` list. Otherwise the request is refused with `capsule_not_admitted` (403) or `decision_capsule_invalid`, before any model call.
  - **What the model sees:** the capsule text under `strategy_capsule`, plus a short policy clause. The capsule is a hypothesis to apply where its conditions hold; it adds no options or authority.
  - **Output:** the schema is unchanged; option keys stay enums of the packet.
  - **Receipt:** names the capsule (id, revision, hash) and the v3 policy hash.
  - **Status:** `game-status` lists the approved hashes.
- **`hapa.versus.game-review-request/v2`:** returns `claims`, each with kind, statement, subject, owner (A/B), producer (model, heuristic, heuristic-fallback, rule-forced or rules), action (an enum) and 1–4 refs drawn from the pack's own citations.
  - **Interpretations:** returned separately, with optional refs.
  - **Changes and axioms:** each names its action kind, including `outside_model_scope`.
  - **Validation:** the Harness re-checks that every ref is in the pack, and the receipt names the request schema and policy hash. The game host, not this owner, validates the claims against the recorded game.

**Tests:** `test/game-claims-capsules.test.mjs` (fixture provider). `npm test` 133/133.


## Durable requests and result recovery — 30 November 2026

Decision and review admission now commits to the existing supervisor journal before
any model transport starts. A namespaced request ID binds the complete input
(including deadline) by `sha256(canonical(input))`; no game packet body is copied
at admission. The ID remains consumed across restarts. Identical dispatch retries
retain the existing `decision_duplicate` / `review_duplicate` HTTP409 behavior;
changed input conflicts. No model retry, repair or automatic resume is added.

The complete bounded proposal/review and receipt commit atomically with the final
event before acknowledgment. Receipts include `request_digest`. Use the UI
**Saved game results**, API `POST /v1/harness/game-result`, or CLI:

```sh
node src/cli.mjs game-result '{"kind":"decision","request_id":"ID","request_digest":"SHA256_OF_ORIGINAL_COMPLETE_INPUT"}'
```

The authenticated lookup is read-only and returns the original saved result,
`in_progress`, `outcome_unknown`, or a missing/conflicting-request error. It checks
the configured participant and capsule allowlists. An unknown admission keeps its
storage reservation and forbids replay. `completed` means a response was retained,
not that play was accepted or a cancelled/deadline backend is proven quiescent.
The host must still enforce epoch, Tick, state and consumption before admission.
Compute the digest from the retained original input when acknowledgment was lost.

Pre-upgrade `game_decision` / `game_review` events fence their recorded IDs against
new calls. Their missing bodies cannot be recovered: lookup reports
`legacy_receipt_only`. Pre-upgrade in-flight IDs without receipts were never
persisted and cannot be reconstructed. Keep the host's epoch fences in force.
No destructive journal migration or historical rewrite occurs.

Storage stays in the same local `.runtime/journal.db` and its WAL/SHM under the
existing aggregate256MiB/10000pending-event quota; no new store, media mirror or
quota increase. Each admission reserves1MiB/2events including metadata, result,
SQLite/WAL overhead and commit allowance. Transport JSON is capped at64KiB,
retained result at128KiB. Settled commits release unused reservation; unknown
calls retain theirs across recovery. At capacity, refuse before dispatch.
There is no automatic pruning, sync, independent-backup or backend-stop claim.
Fixture proof uses bounded temporary roots removed after owned children exit;
this change adds no inference, service launch, polling or process path in production.

Recovery tests cover exact results after two restarts, real SIGKILL after durable
admission for decision and review, repeated duplicate refusals, quota and commit
failures, current participant revocation, digest conflicts, legacy receipt fences,
oversized provider output and authenticated HTTP lookup. The child proof is serial,
depth1, explicit Node file/role/environment with no inherited execution flags,
5s watchdog and observed exit/ESRCH before continuation. No real model is invoked.
The existing loopback fixture transport tests remain separate from live Versus
play. HTTP serves the lookup form; actual browser visual acceptance remains open.
