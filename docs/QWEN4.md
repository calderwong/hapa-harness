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
