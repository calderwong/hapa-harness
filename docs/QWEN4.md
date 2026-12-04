# Qwen4 on Silicon Nexus

Select `qwen4-35b-a3b-4bit` explicitly. The ID is identical in Harness, the OpenAI-compatible endpoint, the Pi fragment and the separate Harness vision registry. The chat binding rejects automatic routing and file-worker assignment. Keep current defaults. This integration has no cloud fallback, model auto-loader, fleet change or background installer.

## What is pinned

[Qwen’s Apache-2.0 release](https://huggingface.co/Qwen/Qwen4-35B-A3B/tree/c06f0c19d9411aba77f8d5948f69ae825c7161cb) uses Qwen4MoeForConditionalGeneration, model type qwen4_moe. The 35B name describes the main model with roughly 3B active per token, eight routed experts of 256 plus one shared. The release adds roughly 20B n-gram embeddings and 2B multi-token prediction (MTP). The official index reports 56,823,261,808 BF16 elements plus 35 integers across 33 shards. The 113,646,722,552-byte original was never fetched. Its 1,048,576-token architecture limit is not a local qualification.

[The MLX conversion](https://huggingface.co/mlx-community/Qwen4-35B-A3B-4bit/tree/8f55c0174eea7d6ee46ccaefdc1b59b219800209) retains the vision tower and routers in BF16, uses group-64 affine four-bit weights, and omits MTP and video support. All 19 sizes and SHA-256 values are in profiles/local.json. Seven shards use 32,154,957,785 bytes. The complete directory uses 32,179,115,760 logical bytes. One real directory serves all clients. No six-bit, GGUF, draft checkpoint or duplicate cache.

The conversion uses the compatibility BPE tokenizer and Jinja template. Qwen’s reference processor distinguishes control-token IDs and requires model-repository Python. No such code runs here. Token counts apply to the compatibility template. Harness hashes its three tokenizer inputs on each compilation. The provider verifies the entire directory before serving, requires local files and rejects other IDs. Do not point a second downloader at this manually pinned snapshot. There is no floating main reference.

MLX-LM 0.32.2 lacks the architecture. The inspected MLX-VLM 0.8.2 wheel contains qwen4_exp without a qwen4_moe mapping. The conversion author references [MLX-LM PR 2141](https://github.com/ml-explore/mlx-lm/pull/2141). Its [pinned implementation](https://github.com/ml-explore/mlx-lm/tree/9e1accb772d078c8702a5173b0ba4dfc3d50d030) maps the exact type and adds the image processor. This is experimental PR code with a local build label. MLX-LM is MIT licensed. No installed production engine was upgraded. The local oMLX 0.7.0 development source lacks the new type. [Newer oMLX discovery](https://github.com/jundot/omlx/blob/4acaf21817382d7956dc38de81693b6e9877ce1b/omlx/model_discovery.py) directs it through VLM even for text. Existing Flash-Next settings and MTP results cannot be transferred by name.

## Reproduce in an isolated checkout

Use Python 3.12.11 on Apple Silicon. The supplied lock pins installed runtime versions. Verify the source archive before building. The local version suffix identifies the experimental build. Commands assume the repository root and an empty work directory for installation.

```sh
mkdir -p work
uv venv --python 3.12.11 work/env
rev=9e1accb772d078c8702a5173b0ba4dfc3d50d030
curl -fL "https://codeload.github.com/ml-explore/mlx-lm/zip/$rev" -o work/mlx.zip
echo '3ba53cd5dc071472ad8f3187fa4302813bbc83962f5d15d92ad29d07d1c1e2ba  work/mlx.zip' | shasum -a 256 -c - || exit 1
unzip -q work/mlx.zip -d work
SETUPTOOLS_SCM_PRETEND_VERSION=0.32.2+qwen4.9e1accb uv --no-cache pip install --python work/env/bin/python -r profiles/qwen4-requirements.txt "./work/mlx-lm-$rev"
py=work/env/bin/python
$py -I -B scripts/qwen4.py bindings
$py -I -B scripts/qwen4.py fetch
$py -I -B scripts/qwen4.py serve
```

Before a new fetch, check the actual target and available capacity. Reserve 32.19 GB for one checkpoint and 3 GB combined for environment, scratch, control files, test journals and logs. Keep 25 GB strictly free. No media corpus is ingested. The fetcher checks remaining space per range, uses one writer, one 128 MiB range at a time, 1 MiB memory blocks, a 65-second socket timeout and a four-hour admission window. A failed transfer stops. Run fetch again to continue the same partial and verify completed files. Corruption requires inspection. Never overwrite a mismatched file. The final link shares the inode during promotion. No scheduled retry. Use verify for an independent full read if needed.

## Opt in

Run the host in the foreground. Its fixed loopback default is http://127.0.0.1:18044/v1. Use the same explicit --port for bindings and serve if needed. One request runs at a time. No browser origins, external image URLs, redirects to other providers, remote model selection or prompt logging. Other processes on this Mac can access this unauthenticated listener. Stop it with Ctrl-C when finished. A slow generation checks its deadline between tokens and a closed client can leave prefill running until the next write.

Merge context_entry and native_entry from bindings into the respective private profiles maps. Keep the existing Python with transformers 5.20.2, or use the isolated interpreter. Keep private JSON mode 0600. Use a separate preview state and the existing read-only Avatar owner binding. Preserve the original conversation journal. The preview starts with separate conversation history. Use Check local models and choose Qwen4 manually in Talk with Red. The same operations are available through authenticated model-status, compile-context and chat. A new chat checks exact live model, revision, runtime and window before sending owner text. The health response is a local assertion, not cryptographic remote attestation.

For Pi, merge only the generated providers entry into a separately selected configuration. For plain clients use GET /v1/models and POST /v1/chat/completions with the exact model ID and temperature 0. The host also accepts streamed requests. Harness conversation stays text-only, with thinking off, no file tools and an 8,192-token context preparation budget inside a 12,288-token ceiling. Output is capped at 1,024 tokens, with 512 in the example binding. No maximum-length performance claim.

For vision, append vision_entry to the private vision.json profiles array only. Leave selected and qualified_profiles untouched. Use vision-models and explicitly select the ID for vision-analyze. Dreamer uses this same registry. No Dreamer work is resumed. MLX Station is a media generator, Hapa Chat manages agent jobs, the Dev Proto llama.cpp loader needs GGUF, and Wisdom Studio checks provider-specific contracts. None should advertise this checkpoint through an incompatible backend. No global Pi config or existing server binding is edited.

Rollback consists of stopping the preview and model host and returning to the existing checkout, bindings and state. If manually merged later, remove only the added entries with the services stopped. Retain the pinned snapshot for reuse. No deletion, publication or owner sync is part of rollback.

## Hapa replication on December 3, 2026

Apple M3 Ultra, 512 GiB unified memory, macOS 26.2, MLX 0.32.5, Transformers 5.20.2 and Python 3.12.11. Benchmark source is captured at 22ddb9dcf6534a5cca2e8d669cba7ccf55258be5. The comparison uses the installed fl0rm Qwen3.6 Fallen Fabulist 35B A3B heretic 8-bit derivative. It has different weights, quantization and tokenization. Other services stayed running. These short sequential trials support a local configuration choice, with no general quality or throughput guarantee.

| Model and run | Input tokens | Prefill tokens/s | Decode tokens/s | First visible seconds | Peak MLX GB |
|---|---:|---:|---:|---:|---:|
| Qwen4 first request | 2,048 | 1,074 | 50.8 | 2.00 | 34.32 |
| Qwen4 warm | 2,048 | 2,485 | 53.4 | 0.83 | 34.32 |
| Qwen4 warm | 8,192 | 2,562 | 52.9 | 3.21 | 35.66 |
| Qwen3.6 first request | 2,048 | 950 | 83.5 | 2.29 | 38.74 |
| Qwen3.6 warm | 2,048 | 3,185 | 83.9 | 0.65 | 38.77 |
| Qwen3.6 warm | 8,192 | 3,086 | 80.5 | 2.67 | 39.21 |

First request means a fresh process with OS file caches left intact. Model load took 4.74 s for Qwen4 and 6.15 s for Qwen3.6. From script start to visible text the respective times were 7.88 s and 9.60 s. Table latency starts before constructing the exact-length synthetic prompt and ends at the first nonblank decoded segment. It excludes host startup, full checkpoint verification, HTTP, owner retrieval and UI rendering. Rates are MLX-LM generation counters. Peak MLX allocation and peak process RSS overlap. Qwen4 process peak RSS was 32,675,758,080 bytes in the sweep. Qwen3.6 peaked at 37,461,016,576 bytes RSS. The table uses the final warm trial at each length and selected step. Inspect every trial in evidence/qwen4-mlx.jsonl and evidence/qwen4-baseline.jsonl.

Both models received the same code-word and ordered-number task, padded per tokenizer to exactly 2,048 or 8,192 tokens. Greedy decoding, thinking off, 64 output tokens, native KV precision, no draft and a 2 GiB MLX allocator cache limit. Qwen3.6 finished in 54 tokens. Qwen4 reached the limit after 18 of 20 numbers. At 128 allowed tokens the real provider completed both lengths correctly in 73 tokens each, with prompt counts matching the independent tokenizer. The generic Transformers architecture warning appeared on load. Native MLX dispatch, generation and the image check succeeded despite it.

### Tuning decision

Use 4,096-token prefill chunks. At 8K the two visible latencies were 3.19 and 3.21 s versus 3.48 and 3.23 s at 2,048, or 3.42 and 3.45 s at 1,024. The selected setting costs about 1.25 GB more peak allocation than 2,048. At 2K both larger settings process the same short prefill. No decode speedup is claimed. Keep the existing default route. Qwen3.6 decoded faster and Qwen4 used less memory here.

An exact 7,168-token prefix took 2.91 s to build. Continuing its complete in-memory recurrent and attention state with 1,024 new tokens took 0.50 s to first visible text and reproduced the same truncated result. There is no saving for a one-off request including the build. Cross-request retention remains off because real hit rates and safe owner isolation were not established. No disk KV cache. The hybrid cache includes recurrent and n-gram state. Generic truncation or KV quantization was not qualified. No MTP head exists in this conversion. No speculative speedup or million-token deployment is claimed.

### Real integration checks

The isolated preview exposed the ID in both rendered selectors, authenticated CLI/API status matched the loaded revision, and unknown model selection returned HTTP 400. The installed Pi 0.80.2 provider loaded the standalone fragment and streamed a correct arithmetic answer. Through Harness Conversation, real context compilation and Pi dispatch reached the model using a synthetic owner. Qwen4 declined the ungrounded instruction to repeat ORBIT. A separate grounded retrieval case correctly returned ORBIT from the supplied fictional record. This is not live Avatar or task-worker acceptance.

Harness Vision correctly described a synthetic red circle left of a blue square and returned complete structured fields. Only one inline PNG/JPEG is supported, up to 2 MiB and 4,194,304 pixels. No video, URL fetch, production media or corpus qualification. The conversation capability flags refer only to ordinary Harness chat. For the direct provider, chat_template_kwargs.enable_thinking=true uses low effort, discards the reasoning before presentation and counts discarded chunks. One arithmetic test returned only 42. A separate flat function schema produced lookup with integer ticket 73. This path buffers tool output, admits one validated call with primitive fields and never executes a tool. General agent tool loops, parallel calls, arbitrary schemas and combined thinking/tools are unsupported. Use tool-free Pi chat. See evidence/qwen4-integration.json.

### Commands and storage evidence

With the isolated interpreter as $py, run scripts/qwen4-bench.py against the exact directory shown by bindings with --steps 2048 1024 4096 --prefix-test. For the baseline use the installed directory recorded in its JSONL and default arguments. Each completed row is flushed independently. Preserve earlier rows after interruption and select only missing sizes and steps with --sizes, --steps and --runs. A new process changes cold state. The smoke command is node scripts/qwen4-smoke.mjs BINDINGS_JSON ABSOLUTE_CONTEXT_PYTHON SYNTHETIC_PNG with the host already running. It uses a disposable journal, one compiler child and no live owner writes. The standalone Python checks run with the isolated interpreter and test/qwen4_provider.py.

Installed path on this Mac is /Users/calderwong/.cache/huggingface/hub/models--mlx-community--Qwen4-35B-A3B-4bit/snapshots/8f55c0174eea7d6ee46ccaefdc1b59b219800209. All 19 pins matched. Transfer took approximately 522 seconds plus final hashing. The observed task working directory was about 0.52 GB including runtime and scratch. One checkpoint plus that observed footprint was about 32.70 GB. Transient installer high-water usage was not instrumented. The aggregate planned ceiling was 35.19 GB. No duplicate weight cache or external-volume writes. Before transfer strict_free_bytes was 64219697152 and macos_available_bytes was 750539268160. After testing they were 31637344256 and 717957087296. Finder availability includes reclaimable capacity. Concurrent unrelated writes affect the volume delta.
