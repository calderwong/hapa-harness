# Upstream provenance

[Hapa Harness publication](https://github.com/calderwong/hapa-harness) is an
orchestration and integration project. [Pi](https://github.com/earendil-works/pi),
by Mario Zechner and contributors, supplies the native agent loop and checkpoints.
Hapa did not develop that loop or the integrated model weights/inference engines.

| Relationship | Component and owner | Exact scope and evidence |
| --- | --- | --- |
| Owned | Hapa Harness | Supervisor, application contract, journal/outbox, presentation, context selection, bounded host tools, adapters and tests in this repository. AGPL-3.0-or-later with additional terms since December 27, 2026, MIT before; see [licensing scope](../LICENSING.md). |
| Adapted | LM Studio virtual-model template | `profiles/qwen27-worker-model.yaml` adjusts the local Qwen worker's template/thinking settings. It does not change or claim authorship of Qwen weights. The original installed model profile remains separate. |
| Integrated | Pi by Mario Zechner/contributors | Installed `@earendil-works/pi-coding-agent`0.80.2; native SDK loop retained. [Versioned package](https://github.com/earendil-works/pi/blob/v0.80.2/packages/coding-agent/package.json), [versioned MIT license](https://github.com/earendil-works/pi/blob/v0.80.2/LICENSE). License preserved in `licenses/pi-MIT.txt`. Pi/runtime code is not vendored. |
| Integrated | Second Brain and Avatar Builder | Separately installed owners of canonical memory and identity/assets. Harness adapters and reversible owner patches do not transfer ownership to Harness. No private corpus or assets are bundled. |
| Upstream | KRAFTON Raon1Nano MLX | Repository revision81e25155d3332c261ba503c0ae63eb65ad868398, installedGPTQ4. Exact Apache2.0 license and NOTICE copied from installed revision; Apple MLX MIT notice also retained. Model/runtime remain external. |
| Upstream | KRAFTON Raon1MiniPreview MLX | Revisionc65b3bc2a14d7ff9c46d8d47d7483322d50ed1b7, installedNVFP4. Its retained NOTICE identifies Apache2.0 and Apple MLX/MLX-LM and vLLM sources. The installed root lacks a LICENSE file; the notice points to the model card and `dflash2/LICENSE`. No missing file is fabricated. |
| Upstream | Qwen and lmstudio-community | [Installed conversion's model card](https://huggingface.co/lmstudio-community/Qwen3.8-27B-MLX-4bit) identifies Apache2.0. Qwen owns the base model; lmstudio-community provides the MLX4bit conversion. The local model directory lacks a license/notice file; no claim of complete redistribution packaging. |
| Integrated | LM Studio / MLX / oMLX | Existing local inference services; no redistribution of binaries, plugins or weights. Observed LM Studio0.4.13+1, Nano MLX0.32.4/MLX-LM0.32.2, Mini oMLX0.7.3. Exact local profiles and retained qualification evidence govern execution. |
| Integrated | XGrammar / Apache TVM FFI | [XGrammar0.2.8 by MLC Team](https://pypi.org/project/xgrammar/0.2.8/) and [Apache TVM FFI0.1.11](https://pypi.org/project/apache-tvm-ffi/0.1.11/) supply grammar matching and native FFI in the separately installed oMLX environment. Hapa owns the bounded schema/transport adapter, not those algorithms. Exact official wheel hashes are in `profiles/omlx-grammar-lock.json`; no binaries are bundled. |
| Upstream | Node.js / SQLite / Transformers | Node25.2.1 standard library and embedded SQLite; Transformers5.20.2 tokenizer runtime. These remain separately installed. Their dependency notices remain with those distributions; this repository is not a bundled runtime distribution. |
| Integrated, disabled | Bionic | Installed1.1.7+7; exact requested native lifecycle is unresolved. No Bionic binary, source or license grant is republished. |

`evidence/upstream-notices.json` pins every retained notice's bytes/hash, source
revision and acquisition method. All five notices total16,847bytes. No weights,
private memory, provider credentials, native binaries or dependency trees are
copied into this publication. A version/notice match does not prove an installed
binary corresponds byte-for-byte to an upstream release build.

Benchmark claims are Hapa measurements only when accompanied by Hapa's actual
configuration, command and raw evidence. The native worker/resume tests are
bounded integration results, not inherited Pi/Raon/Qwen performance claims or
passing F01–F06. Upstream benchmarks are not rebranded as Hapa achievements.
