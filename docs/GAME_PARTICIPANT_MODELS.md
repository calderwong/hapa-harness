# One local model per game participant

December 5, 2026 · Claude Code, at Calder's request ("Yes, build it")

Until now the participant-game operations (`game-decision`, `game-review`, `game-chat`) sent every request to one local model, `provider` in the private config. The Hapa Versus demo offers three opponents — Red, Thor and Leo — that were the same agent with different figures. Each can now be bound to its own local model.

This change is additive and opt-in. A config without `providers` behaves exactly as before; a test proves this.

## Config

In the private game participant config (`HAPA_HARNESS_GAME_CONFIG`, mode 0600):

```json
{
  "provider": { "kind": "openai-compatible", "url": "http://127.0.0.1:1234/v1/chat/completions", "model": "qwen/qwen3.8-27b", "reasoning_effort": "none", "max_tokens": 300, "explained_max_tokens": 700, "review_max_tokens": 4000 },
  "providers": {
    "qwen4":   { "kind": "openai-compatible", "url": "http://127.0.0.1:18051/v1/chat/completions", "model": "qwen4-35b-a3b-4bit",      "reasoning_effort": "none", "max_tokens": 300, "explained_max_tokens": 700 },
    "ornith":  { "kind": "openai-compatible", "url": "http://127.0.0.1:18052/v1/chat/completions", "model": "ornith-1.5-35b-a3b-4bit", "reasoning_effort": "none", "max_tokens": 300, "explained_max_tokens": 700 },
    "inkling": { "kind": "openai-compatible", "url": "http://127.0.0.1:18053/v1/chat/completions", "model": "inkling-2-mini-4bit",     "reasoning_effort": "none", "max_tokens": 300, "explained_max_tokens": 1024 }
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
- **Decoding:** greedy. Thinking is off: Qwen-family templates use `enable_thinking=False`, and Inkling uses `reasoning_effort="none"` with only its visible message segments returned.
- **Structured replies:** MLX has no grammar-constrained decoding here, so a `json_schema` response format is honoured by instruction (the schema is appended to the system message) and by extraction (the first complete JSON object is returned). The Harness still validates every reply strictly. An invalid reply becomes `invalid_output`, and the game plays its stored heuristic fallback. The reply's `hapa_json` field (`parsed`/`unparsed`) makes this visible.
- **Inkling's budget:** Inkling reasons before visible text even at effort none, so its host raises small client budgets to 1,024 tokens. Its decisions take about 20 s; the others take 2–5 s.

First smoke test, one schema-bound move per model on this Mac (Dec 5):

| Model | Time | Reply | Choice |
| --- | --- | --- | --- |
| Qwen4 | 4.5 s | valid JSON | advance |
| Ornith 1.5 | 1.9 s | valid JSON | sideways (kept flexibility) |
| Inkling 2 Mini | 19.7 s | valid JSON | advance |

## Tests

`test/game-participant-models.test.mjs` (fixture providers, no model) covers:
- routing per participant, each model's own token budget, and receipts and status naming the model;
- refusal of an unadmitted ID, an unknown provider, a non-loopback model, and a redefined `default`;
- an unchanged single-model config.

All `test/game-*.test.mjs`: 45/45.

## Limits

- Constrained decoding is not available. Replies are schema-checked, not schema-generated.
- The host serves one request at a time per model. The Versus Nexus host queues decisions first in, first out.
- Memory: Qwen4 holds about 35 GB, Ornith about 23 GB and Inkling about 23 GB at peak, out of 512 GiB on Silicon Nexus.
