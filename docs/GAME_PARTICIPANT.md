# Participant-game view (game decisions)

**Stage:** First Pass / Prototype. Added 24 November 2026 for Hapa Versus Milestone C. This is the
Versus owner's answer to hh014: the rules engine is `~/Desktop/hapa-verseUs-prototype`, and it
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

```json
{"provider":{"kind":"openai-compatible","url":"http://127.0.0.1:1234/v1/chat/completions","model":"qwen/qwen3.8-27b","reasoning_effort":"none","max_tokens":300},"avatars":["red-reaper"]}
```

- The model is the one Harbor already uses for Red. `reasoning_effort: none` keeps the answer in
  the content channel; with thinking on, the reasoning consumed the budget and the content was empty.
- Versus runs its own supervisor state root, separate from the Harness's production `.runtime`:

```bash
HAPA_HARNESS_STATE=~/.hapa-harness-versus HAPA_HARNESS_PORT=61290 \
  HAPA_HARNESS_GAME_CONFIG=~/.hapa-harness-versus/private/game-participant.json node src/server.mjs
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
  - persistence of consumed request IDs across supervisor restarts (the game host also fences by
    epoch and state).
