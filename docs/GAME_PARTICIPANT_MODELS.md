# One local model per game participant

December 5, 2026 · Claude Code, at Calder's request ("Yes, build it")

Until now the participant-game operations (`game-decision`, `game-review`, `game-chat`) sent every request to one local model, `provider` in the private config. The Hapa Versus demo offers three opponents — Red, Thor and Leo — that were the same agent with different figures. Each can now be bound to its own local model.

This change is additive and opt-in. A config without `providers` behaves exactly as before; a test proves this.

The optional game launcher requires the operator to supply the reviewed
toolchain directory in `LAB` and the selected provider port in `QWEN_PORT`,
`ORNITH_PORT` or `INKLING_PORT`. It does not discover the operator installation.
The separate native qualification script uses `HAPA_PI_SDK_ROOT` and
`HAPA_PI_QUALIFICATION_PORT` and requires explicit approval to run.

## Config

In the private game participant config (`HAPA_HARNESS_GAME_CONFIG`, mode 0600):

Replace each port placeholder with an approved local provider port in a private file.

```json
{
  "provider": { "kind": "openai-compatible", "url": "http://127.0.0.1:${DEFAULT_PORT}/v1/chat/completions", "model": "qwen/qwen3.8-27b", "reasoning_effort": "none", "max_tokens": 300, "explained_max_tokens": 700, "review_max_tokens": 4000 },
  "providers": {
    "qwen4":   { "kind": "openai-compatible", "url": "http://127.0.0.1:${QWEN_PORT}/v1/chat/completions", "model": "qwen4-35b-a3b-4bit",      "reasoning_effort": "none", "max_tokens": 300, "explained_max_tokens": 700 },
    "ornith":  { "kind": "openai-compatible", "url": "http://127.0.0.1:${ORNITH_PORT}/v1/chat/completions", "model": "ornith-1.5-35b-a3b-4bit", "reasoning_effort": "none", "max_tokens": 300, "explained_max_tokens": 700 },
    "inkling": { "kind": "openai-compatible", "url": "http://127.0.0.1:${INKLING_PORT}/v1/chat/completions", "model": "inkling-2-mini-4bit",     "reasoning_effort": "none", "max_tokens": 300, "explained_max_tokens": 1024 }
  },
  "participant_providers": { "versus-red": "qwen4", "versus-thor": "ornith", "versus-leo": "inkling" },
  "avatars": ["red-reaper"],
  "participants": ["versus-competitor", "versus-red", "versus-thor", "versus-leo"]
}
```

**`provider`** remains the default model for any participant without a binding.

**`providers`** holds named extra models. Each follows the same rules as `provider`:
- an OpenAI-compatible endpoint on loopback `127.0.0.1` only;
- `max_tokens` between 16 and 1024;
- optional `explained_max_tokens` (64–2048) and `review_max_tokens` (256–4096);
- the name `default` is reserved.

**`participant_providers`** maps an admitted participant or avatar ID to a provider name. A binding to an unadmitted ID or an unknown name refuses to start (`game_provider_invalid`).

## Behaviour

- `game-decision`, `game-review` and `game-chat` resolve the model from the request's participant (or, for v1 decisions, its avatar). Each uses that model's own token budgets. There is still one model request per decision, with no repair and no retry.
- Every receipt's `provider` now carries `{kind, model, digest, name}` for the model actually used. Durable results record the matching profile digest.
- `game-status` adds:
  - `providers`: each named model with its digest;
  - `participant_models`: each admitted ID with its provider, model and digest.

  - `provider_health`: whether each model endpoint answers now (a 1.5 s GET of its `/models` list, cached 5 s; never a prompt). A client maps a participant to its entry through `participant_models[id].provider`. The Versus Nexus host uses it to stop offering an avatar whose model host is down.

  `provider` still reports the default model.
- Admission, durable request IDs, `game-result` recovery, capsules, cancellation and deadlines are unchanged.

## Local MLX model hosts

[`scripts/mlx-game-host.py`](../scripts/mlx-game-host.py) serves one local MLX model with the small OpenAI-compatible surface these operations use. [`scripts/start-mlx-game-host.sh`](../scripts/start-mlx-game-host.sh) `qwen4|ornith|inkling` starts it with the December 3 local-model lab's isolated Python (MLX 0.32.5) and the already-installed model files. Nothing is downloaded.

| Name | Model | Port | Source |
| --- | --- | --- | --- |
| `qwen4` | `qwen4-35b-a3b-4bit` | 18051 | `mlx-community/Qwen4-35B-A3B-4bit` @ `8f55c01…` |
| `ornith` | `ornith-1.5-35b-a3b-4bit` | 18052 | Ornith 1.5 35B-A3B MTPLX 4-bit, through the lab's `orn-text` symlinks |
| `inkling` | `inkling-2-mini-4bit` | 18053 | `mlx-community/Inkling-2-Mini-4bit` @ `9c0e296…`, loaded with the lab's mlx-lm PR build `de9a97b…` |

How the host behaves:
- **Isolation:** it binds 127.0.0.1 only, refuses browser origins and foreign Host headers, and answers one request at a time. Each process holds one model.
- **Decoding:** greedy. Thinking is off. Qwen-family templates use `enable_thinking=False`. Inkling uses `reasoning_effort="none"`, and its turn is opened directly in its visible text segment (`<|message_model|><|content_text|>`), because effort 0 alone still lets it think at length (see below). Only visible message segments are returned.
- **Structured replies:** a `json_schema` response format is honoured in three ways.
  - **By instruction:** the system message gets a key-by-key outline of the reply derived from the schema, one sentence that lists keep their nesting, and the full schema.
  - **By constrained decoding** ([`scripts/mlx_json_constraint.py`](../scripts/mlx_json_constraint.py)): at each step the host keeps the model's most likely token only if the reply stays a valid prefix of the schema. That means keys in schema order, no extra or skipped required keys, array lengths within `minItems`/`maxItems`, strings within `minLength`/`maxLength` and enums, and no ending until the reply is complete. When the top token would break the schema, the next most likely valid token is taken. This shapes what the model writes; it never edits a finished reply. Schemas outside objects, arrays and strings run unconstrained, and `--no-constrain-json` turns the constraint off.
  - **By extraction:** the host returns the first complete JSON object.

  The Harness still validates every reply strictly and never repairs or retries. An invalid reply becomes `invalid_output`, and the game plays its stored heuristic fallback. The reply's `hapa_json` field (`constrained`, `parsed` or `unparsed`) shows which path was taken.
- **Budgets:** all three models use the same budgets (300 tokens for plain decisions, 700 for explained ones, 4,000 for reviews).

First smoke test, one schema-bound move per model on this Mac (Dec 5):

| Model | Time | Reply | Choice |
| --- | --- | --- | --- |
| Qwen4 | 4.5 s | valid JSON | advance |
| Ornith 1.5 | 1.9 s | valid JSON | sideways (kept flexibility) |
| Inkling 2 Mini | 19.7 s | valid JSON | advance |

## Invalid replies: diagnosis and fixes (Dec 5)

The first live games accepted only some model decisions: Red/Qwen4 4 of 4, Thor/Ornith 2 of 4, Leo/Inkling 1 of 5. Every rejection was the Harness's `invalid_output: not the schema object`. Each cause was found by replaying the exact decision packet against the host. A packet rebuilt from the game record matched the receipt's `input_hash`, and greedy decoding reproduced the same reply.

| Model | Cause | Fix in the host |
| --- | --- | --- |
| Inkling 2 Mini | At effort 0 it still opened a `content_thinking` segment and spent the whole budget there (1,024 tokens, `finish_reason` length, no visible text; a test run reached 1,500 tokens still thinking). | Its turn starts in the visible text segment. Replies became 150–190 tokens in 7–8 s, and the raised 1,024-token budget was dropped. |
| Inkling 2 Mini | Given only the schema, it copied schema keywords (`"type"`, `"required"`, `"maxLength"`) into the reply instead of `summary`. | A key-by-key outline of the expected reply comes before the schema. |
| Qwen4 | On one Tick it moved the single choice's fields to the top level instead of keeping them in a one-item `choices` array. | One general sentence: a list stays a JSON array of objects even with one item. The same packet then gave a valid reply. |

None of these is a repair: the Harness check is unchanged, and an invalid reply is still rejected.

## Live results (Dec 5, Silicon Nexus)

Six Ticks per avatar through the public demo's own path (Nexus host → Harness → model host), the visitor seat played by the heuristic:

| Avatar · model | Model decisions accepted | Time per decision |
| --- | --- | --- |
| Red · Qwen4 35B-A3B | 5 of 6 before the nesting fix (the 6th is the case above, fixed and replayed) | 3.5–6.5 s |
| Thor · Ornith 1.5 35B-A3B | 6 of 6 | 1.9–2.3 s |
| Leo · Inkling 2 Mini | 6 of 6 | 7.0–11.3 s |

A capped Versus round-robin (Dec 5; run `run-3eff1a37-ff2d-454e-83b7-4526e41ccfe1`, 12 games, 289 decision calls, 38 minutes) measured the following:

| Model | Model decisions | Rejected `invalid_output` | Median / p95 time |
| --- | --- | --- | --- |
| Qwen4 | 92 | 0 | 4.6 / 6.7 s |
| Ornith 1.5 | 110 | 10 (9%) | 2.2 / 3.4 s |
| Inkling 2 Mini | 87 | 1 | 8.1 / 14.4 s |

**Reviews** (`game-review`, after the guard fix below, latest attempt per game and seat):
- Qwen4: 5 flagged, 1 rejected.
- Ornith: 2 accepted, 4 rejected.
- Inkling: 1 accepted, 4 flagged, 1 rejected (it reached the 4,000-token cap).

**Ornith diagnosed (Dec 5, later):** receipts keep only an output hash, so the failures were reproduced instead. A sweep played heuristic games on seeds 3, 5, 7 and 11 and sent each of the 65 real move packets to Ornith exactly as the Harness does. 4 of the 65 failed the Harness shape check, all stopping on their own (not truncated). Every failure was in the nested `choices` list:

| Reply | Count |
| --- | --- |
| Only the choice object (`{"decision":"d1","option":…}`), with no `summary` and no list | 2 |
| `choices` left out, leaving `"…",,"alternative"` | 1 |
| Two choices run together in one object with repeated keys | 1 |

Instruction alone could not prevent these: the outline and nesting rule were already in place. With constrained decoding the same 65 packets give 65 valid replies (Qwen4 65/65, Inkling 33/33 on two seeds); the sweep took 2:53 against 2:22, about 20% slower. A check run through the full Harness path (`run-2a547ead-813f-4999-83f6-170c954d8973`, seed 5: Thor against Red and against the stock bot, 4 games, all replays verified) accepted Ornith 82 of 82 and Qwen4 49 of 49 move decisions. It received all 6 reviews (4 flagged by claims-check, 2 accepted). The four Ornith reviews still rejected in the round-robin were retried with constrained decoding: all four were received (3 flagged, 1 accepted). `scripts/test-mlx-json-constraint.py` keeps the four rejected Ornith replies as fixtures and checks that each is refused at the character where it went wrong.

**Review guard fix:** the host first refused every review in about 12 ms. Its 12,288-token context guard (the lab's test setting) and 1,024-token output cap were below a review's needs: up to 24 KB of evidence, a schema listing every citation, and up to 4,000 output tokens. The guards are now 32,768 and 4,096, and a refusal's reason goes to stderr. The Versus write-up: `docs/integrations/nexus-avatar-models.md` in `calderwong/hapa-verseUs-prototype`.

Quality is checked only for shape. Qwen4's Tick-2 summary named R8C7 while its chosen option moved to R8C9. A schema cannot catch an explanation that contradicts the choice; the decision played is the option.

## Benchmark (Dec 5)

A pre-registered Versus benchmark played 72 games over seeds 31–36: all pairs, both seat orders, and each model against the stock heuristic bot.
- **Head-to-head:** Inkling 2 Mini > Qwen4 > Ornith 1.5, with Inkling against Ornith not separated.
- **Against the stock bot:** no model was better.
- **Reliability:** no infrastructure failures, and no shape rejections with constrained decoding.

Report: `docs/reviews/2026-12-05-avatar-model-benchmark.md` in `calderwong/hapa-verseUs-prototype`.

**12 more seeds (Dec 6, pre-registered, seeds 37–48):**
- **Ornith 1.5 vs Qwen4:** Qwen4 > Ornith 1.5 replicated.
- **Inkling 2 Mini vs Qwen4:** Inkling's lead did not replicate on the new seeds, and over 18 seeds it holds only narrowly.
- **Against the stock bot:** still no model is better.
- **The outage:** one Harness outage occurred during the run. The Versus state's Second Brain outbox reached `maxPending` (10,000) and every request got 503 `spool_full`, because nothing drains that outbox in the Versus supervisor.

Report: `docs/reviews/2026-12-06-avatar-model-benchmark-extension.md` in `calderwong/hapa-verseUs-prototype`.

## Second Brain game capture (Dec 11)

Use **Check game capture capacity**, `game-summary-status '{}'` or authenticated
`POST /v1/harness/game-summary-status`. Add `match_id` to check one delivery.
This reads the local journal. Counts cover reservations, held and unassigned
events, and remaining local slots and bytes. A missing game binding leaves
owner-specific counts unknown. It never triggers delivery.

The exact `game:<name>` binding accepts a single summary per match. Seat labels
and free-form reasons stay out of the queued projection. Model names require an
exact provider pin. Missing usage stays unknown. Legacy raw events and unassigned
history never acquire a destination. Older summaries without a verified projection
stay held. Explicit sync reconciles an uncertain acknowledgment before another
delivery. This route grants no Avatar memory access.

Calder chose this after the `spool_full` outage ("Summary per game").

**Raw game events stay local:**
- `game_request_admitted`, `game_decision`, `game_review` and `game_chat` events are still journaled.
- New requests reserve local journal bytes without reserving capture slots. They get no outbox row and are never sent.
- They stay in the local journal for `game-result`, recovery and audit.

**One summary per game:** `POST /v1/harness/game-summary` (`src/game-summary.mjs`).
- **Request:** a game host sends one bounded request, schema `hapa.game-summary-request/1`, of at most 8 KiB. It holds:
  - game and revision, run and match IDs;
  - seed, profile and Tick limit;
  - both seats, a participant ID or `null` for a non-Harness seat;
  - result: `A`, `B`, `draw` or `unfinished`, with reason and Tick;
  - replay: verified, final fingerprint and replay hash.
- **What the Harness adds:** from its local journal, what it answered for that match, per participant. That is decisions and reviews, with their models, outcomes and tokens.
- **The event:** one `game_summary` event in the capture namespace, labelled `result_authority: host-supplied; the Harness did not play or verify this game`.
- **Idempotent per match:** the same request returns the same event; a different one for the same match is refused with 409.
- **Refused when:**
  - no capture binding is configured (503);
  - neither seat is a Harness participant;
  - a participant isn't admitted.
- **Delivery:** still the explicit `sync` call, one event per call, now made by the game host right after each summary. There is no timer.

### Historical Versus binding and observations (Dec 6)
- **Private files:** the private game installation (`HAPA_HARNESS_CAPTURE_CONFIG`, `live-owner`) and its access grant `second-brain-capture-access.json`. Both are mode 0600 and hold no secret.
- **Namespace:** `game:hapa-versus`. Its owner ID `hapa-versus` is the game host, not an avatar; summaries name no acting avatar.
- **Producer kind:** `imported`.
- **Cap:** 64 MiB, the owner's maximum.
- **Size:** a summary stores about 12 KB (event plus receipt), about 5,000 games in all. One 12-seed benchmark is 144 games.

**Not sendable:** the 6,666 events queued before this change on the current state root, and the 10,000 in the private game installation.
- They carry no namespace, so a live owner never receives them. Events are immutable, so they cannot be tagged now.
- They stay as local evidence. They still count as pending, leaving about 3,300 events of room. Only summaries use it, and each is acknowledged when it is delivered.

**Live check:** run `run-94d6d1e5…` (Versus), Red/Qwen4 against the stock bot, seed 99, 20 Ticks.
- The summary was delivered as `game:hapa-versus` sequence 1, with 17 Qwen4 decisions and 1 review observed.
- The Harness's pending count stayed at 6,666.

## Tests

- `python3 scripts/test-mlx-json-constraint.py` (no model, no MLX): 15 checks, including the four real Ornith rejections.


`test/game-participant-models.test.mjs` (fixture providers, no model) covers:
- routing per participant, each model's own token budget, and receipts and status naming the model;
- refusal of an unadmitted ID, an unknown provider, a non-loopback model, and a redefined `default`;
- an unchanged single-model config.

`test/game-summary.test.mjs` (fixture provider, real Second Brain capture CLI on a disposable database) covers:
- game events journaled with no outbox row;
- one summary per match, with only that match's observed counts, idempotent, a changed summary refused, and delivery by one `sync`;
- refusals: no binding, no Harness seat, an unadmitted participant, bad fields.

`test/game-memory.test.mjs` now expects one queued event (the memory source) before the review memory, not three.

Full suite: 253/253 (Dec 6).

## Limits

- **Constrained decoding** guarantees the shape, not the content. A reply can still run out of tokens before it is complete (for example, a long review at the 4,000-token cap), and an explanation can still contradict its chosen option. The Harness check and the review claims check are unchanged.
- Inkling's thinking is skipped, not shortened. Its decisions are made without the reasoning it would do at higher effort.
- The host serves one request at a time per model. The Versus Nexus host queues decisions first in, first out.
- Memory: Qwen4 holds about 35 GB, Ornith about 23 GB and Inkling about 23 GB at peak, out of 512 GiB on Silicon Nexus.
