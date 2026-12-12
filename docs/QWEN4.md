# Manual Qwen4 text chat

The experimental `qwen4-35b-a3b-4bit` profile in [the local registry](../profiles/local.json)
comes from the local Qwen4 work at `22ddb9d` and `a3845d2`. Harness includes the 19
artifact pins and the text chat binding. Operators supply a separately managed
provider and tokenizer. Harness does not download weights, start that provider,
or enable automatic routing, worker tools, game decisions or vision with this binding.

## Opt in

Keep existing host configuration and defaults. Add the same profile key under
`profiles` in both owner-only configuration files (mode `0600`, outside Git).

* In `HAPA_HARNESS_CONTEXT_CONFIG`, supply `artifactDirectory` as the absolute
  local directory for the pinned conversion. The configured Python tokenizer
  requires `transformers==5.20.2`. The prepared budget is 8,192 tokens with
  at most 2,048 user tokens.
* In `HAPA_HARNESS_NATIVE_CONFIG`, use the profile key as both `id` and
  `modelId`. Set `baseUrl` to the managed HTTP endpoint on literal
  `127.0.0.1` with path `/v1`, `contextWindow` to 12288, and `maxTokens` to
  512 (allowed range 1–1024). Leave this profile out of `routing` and
  `worker`. Harness refuses those assignments during configuration.

After loading the private configuration, choose the manual profile in
**Talk with Red**. Route preview uses only cached observations. **Check local
models** requests current status within the normal observation cache window.
Sending a message checks the bound origin's `GET /health` before Pi dispatch
and again before forwarding model input. The provider must report the matching
`model`, `revision`, `runtime_commit` and `context_window` with both `verified`
and `loaded` true. Missing or mismatched identity blocks delivery without
substitution. These are local provider declarations. They do not attest the
service or qualify model responses, performance or memory headroom.

Remove both optional entries to withdraw the binding. The offline checks in
`test/qwen4.test.mjs` use synthetic status, owner, tokenizer and worker doubles.
Real provider execution and artifact verification remain separate host checks.
