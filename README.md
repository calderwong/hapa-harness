# Hapa Harness

[Public demo](https://calderwong.github.io/hapa-harness/) · Original prototype front end, offline and without live data.

[Hapa source](https://github.com/calderwong/hapa-harness) ·
[Upstream Pi](https://github.com/earendil-works/pi) by Mario Zechner and contributors.
Hapa owns the orchestration layer; Pi owns its integrated native agent loop.
See [provenance](docs/UPSTREAM_PROVENANCE.md) and [packaging](docs/PACKAGING.md).

Local supervisor for Red with owner-backed memory and experimental local Pi
conversation. It also retains a deterministic fixture workspace for task
admission, steering, Stop, artifact verification and crash recovery. This is
**not the complete v0.2 release**; native worker qualification, game integration, model
benchmarks, optimizer improvements and human acceptance remain open.

Track intention, delivered evidence, blockers and proposed development order on the
[repository work board](https://github.com/calderwong/hapa-harness/tree/hapa-board).
On the owner's Mac, use the [interactive board](http://127.0.0.1:5181/?project=hapa-app-hapa-harness&view=strategy)
to edit or compare strategies. [Board binding and provenance](docs/REPOSITORY_BOARD.md)
explain near-live publication, privacy and portable state.
The board's completed-card percentage is not release acceptance. See
[current build state](docs/BUILD_STATE.md) for the full remaining scope.

## Run

Requires Node 24+ with `node:sqlite` (tested on 25.2.1). No packages to install.

```sh
cd /Users/calderwong/Documents/Codex/2026-11-23/files-mentioned-by-the-user-hapa/outputs/hapa-harness
npm start
```

Open the loopback URL printed at startup. The port is allocated by the OS;
`HAPA_HARNESS_PORT` can select an explicit available port. The browser establishes
its own protected local session. No token copying is needed. Stop the supervisor
with Ctrl-C; restart with the same state directory to recover tasks and replay.

To enable the existing **read-only** Second Brain character owner:

```sh
HAPA_HARNESS_OWNER_CONFIG=/Users/calderwong/.hapa-second-brain/writers-room-characters/service.json npm start
```

The UI's “Read from Second Brain” uses Red’s exact `red-reaper` identity. This is
the installed character-layer contract, not the complete future Avatar namespace
service. The initial probe read revision 6 with four empty layers. That does not
mean Red has no history elsewhere. The fixture identity remains clearly separate.

## CLI and API

The CLI reads its endpoint and private token from `.runtime/`; it sends commands
to the same server/application contract as the UI. It never launches another server.

```sh
node src/cli.mjs health
node src/cli.mjs capabilities
node src/cli.mjs mount '{"avatar_id":"fixture-avatar-red"}'
node src/cli.mjs turn '{"request_id":"example-1","mount_id":"MOUNT_ID","text":"Create a blue fixture result"}'
node src/cli.mjs snapshot
node src/cli.mjs inspect '{"task_id":"TASK_ID"}'
node src/cli.mjs steer '{"request_id":"steer-1","task_id":"TASK_ID","expected_generation":1,"text":"Use green instead"}'
node src/cli.mjs stop '{"request_id":"stop-1","task_id":"TASK_ID"}'
node src/cli.mjs events '{"after":0}'
node src/cli.mjs owner-memory '{"avatar_id":"red-reaper"}'
```

Use a new request ID for a new intent. Identical retries return the original
receipt; changed input with an old request ID conflicts. `GET /health` is public;
`GET /capabilities`, `/v1/harness/*` and the snapshot require authentication.
The API implements the guide’s mount/turn/task/steer/stop routes, bounded SSE/JSON
replay at `/v1/harness/events?after=N`, and `/v1/harness/owner-memory` for the actual
owner read. Token streaming is not claimed; these are meaningful progress events.

## Verification and scope

Run `npm test` and `npm run check`. Tests use disposable fixtures; installed
integration checks report skips when prerequisites are unavailable. Native
backend, full-release benchmarks and human acceptance remain separate gates.
See [current evidence and remaining work](docs/BUILD_STATE.md).

## Ownership and attribution

Owned: Hapa supervisor, journal, fixture receiver, UI/API/CLI and tests authored
for this assignment. Integrated: installed Second Brain `character_memory.py`
(read-only, separately installed), Avatar Builder’s discovered identity reference.
Upstream: Node.js standard library/SQLite; Hapa design tokens and UI conventions.
Source requirements remain unchanged in `/Users/calderwong/Desktop/hapa-harness`.
No model weights, proprietary worker binaries, or private memory corpus are bundled.

## Canonical capture adapter

The separately installed Second Brain owner now provides `harness_capture.py`
(`hapa.harness-capture/v1`). Harness can commit one pending source event per
explicit UI “Sync next event”, API `POST /v1/harness/sync {}`, or CLI
`node src/cli.mjs sync` call. `sync-status` reports source commitment separately
from Overwind acknowledgment. No live capture binding is enabled by default.

Set `HAPA_HARNESS_CAPTURE_CONFIG` to a private mode0600 same-user JSON file with
absolute `python`, `script`, `accessFile`, `db` paths, exact `namespaceId` and
`principalId`, and `integration` (`live-owner` or `disposable-owner`). The owner
access file must separately grant that exact namespace; the existing character
read binding cannot authorize capture. See the owner's `docs/HARNESS_CAPTURE.md`.
Never point a fixture-identity stream at Red's real namespace.

Game participant events (requests, decisions, reviews, chat) are local-only and never queued
for capture. A game host sends one `POST /v1/harness/game-summary` per finished game instead,
queued in the binding's namespace; see `docs/GAME_PARTICIPANT_MODELS.md`.

The actual owner CLI passed disposable-database qualification, including two
SIGKILLs after source commit but before acknowledgment. Native worker and shared-namespace release acceptance remain separate work.
Integration tests use `HAPA_CAPTURE_OWNER_SCRIPT` when the owner is installed
elsewhere; absent owner source is reported as skipped, not a passing integration.

## Owned/shared memory mount

Set `HAPA_HARNESS_AVATAR_CONFIG` to a private same-user mode0600 JSON file with
`python`, `script` (owner `avatar_memory.py`), `accessFile`, `db`, `namespaceId`,
`principalId`, `integration`, `avatarId`, `builderUrl` and `builderOffset`.
The exact Builder compact-index offset is only a locator; the returned ID must
match. Use a loopback Builder URL. The owner binding supplies current read policy.

`node src/cli.mjs mount '{"avatar_id":"red-reaper"}'` returns a source-page mount;
`avatar-memory '{"mount_id":"MOUNT_ID"}'` reads its current owner page. The UI has
the same mount action. This does not provision a namespace, migrate records or
qualify production execution. Model-token budgets and full skill/context assembly
remain open; fixture tasks cannot use this real identity.


See [local model availability](docs/MODEL_AVAILABILITY.md) for residency and queue observations.

## Exact local context preparation

Set `HAPA_HARNESS_CONTEXT_CONFIG` to a private same-user mode0600 JSON binding:
`python` is an absolute installed Python with transformers5.20.2; `profiles` maps
IDs from `profiles/local.json` to `{ "artifactDirectory": "/exact/model/path" }`.
Only tokenizer/template files are read, checked against their pinned SHA256.
No model dependencies are installed and no inference is dispatched by this path.

Use the UI **Prepare Red’s context**, API `POST /v1/harness/compile-context`, or:

```sh
node src/cli.mjs compile-context '{"mount_id":"MOUNT_ID","profile_id":"raon-nano","request":"What are your current commitments?"}'
```

An optional `correction` is retained exactly. Every build rereads current owner
policy and mandatory sources; remount after a policy change. Output carries exact
chat-template token totals, selected dependencies, omissions and cache digest.
Unavailable skills and execution qualification stay explicit. Context preparation
is not a qualified conversation, task execution or F01 benchmark.


## Experimental native Red conversation

The installed Pi0.80.2 SDK retains its own agent loop/checkpoints. Configure
`HAPA_HARNESS_NATIVE_CONFIG` alongside Avatar and context bindings. This private
JSON maps `profiles` to exact `{id, baseUrl, modelId, contextWindow, maxTokens}`
entries matching the pinned local registry. Only loopback servers are admitted;
no provider credentials, installs or model loading occur. File tools are disabled
for real conversation; answers are model-generated, not verified work outcomes.

The UI **Talk with Red**, API `/v1/harness/chat`, and CLI use the same durable
admission contract. Use `/v1/harness/chat-stop` or **Stop reply** for cancellation.

```sh
node src/cli.mjs chat '{"request_id":"red-hello-1","mount_id":"MOUNT_ID","profile_id":"raon-nano","text":"Hello, Red."}'
node src/cli.mjs chat-stop '{"request_id":"stop-red-1","turn_id":"TURN_ID"}'
```

Reuse returned `conversation_id` on later turns or model switches. Complete
conversation history and explicit corrections remain mandatory until the context
budget refuses; there is no silent truncation. Restart preserves answered turns
and holds interrupted runs with native checkpoint references. It does not blindly
repeat a model/tool dispatch. Source capture stays pending until owner sync.

## Experimental native file task

The separately bound worker profile mounts complete pinned Hapa procedures and
current Red owner context. The UI **Native file task**, API
`POST /v1/harness/native-task`, and CLI `native-task` accept
`{request_id,mount_id,text}`. The host config chooses the profile and skills.
Tools can read one assigned source, create one bounded isolated `result.txt`,
and read it back. They expose no arbitrary path, shell, plugin or network.

Use `native-artifact {"turn_id":"TURN_ID"}` to read the verified artifact under
the current owner policy. **Stop file task** uses the same native cancellation
path as conversation. Artifact readback verifies stored bytes; semantic and
human acceptance remain separate. Steering/resume remain experimental; real backend hard-kill containment remains unqualified. No background task is started by configuring this feature.

Context bindings may specify `skillsConfig`, a private `hapa.skill-mount/v1`
manifest with exact Avatar, skill entrypoint/dependency IDs and SHA256-pinned
UTF8 documents. Context preparation accepts optional `skill_ids`; required
procedure bodies are complete or the build refuses. A procedure cannot grant
execution authority. Source changes require explicit host requalification.

### Carry a pinned text skill into Prepare

Copy a text package into a directory you control in each workspace. Its
`skill.json` uses relative document paths. The first document is the entrypoint.
For example, a package with one document can be built using Node:

```sh
mkdir ada-review
cd ada-review
printf '%s\n' 'Compare the two revision receipts.' > SKILL.md
node --input-type=module <<'JS'
import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const pkg = {contract:'hapa.text-skill/v1', owner:'ada', name:'review',
  documents:[{path:'SKILL.md', sha256:sha('SKILL.md')}]};
writeFileSync('skill.json', JSON.stringify(pkg));
console.log(sha('skill.json'));
JS
```

Keep the expected manifest SHA-256 with the reviewed revision. The pin covers
the exact manifest bytes, which pin every document. The author is a declaration.
A digest verifies byte identity. Signer authentication requires separate evidence.

On each host, explicitly add a grant to the private Avatar's `skillsConfig`.
Keep this binding outside the copied package. Use its existing `skills` and
`documents` arrays (empty arrays are valid for a package-only binding).

```json
"packages": [{"owner":"ada","name":"review","root":"/absolute/local/ada-review","sha256":"<reviewed 64-character hex digest>"}]
```

Use the canonical local root. Package files and directories beneath it must
belong to the current OS user and exclude group/other writes. Files must be
regular, singly linked, non-executable UTF-8. Document paths admit ordinary
relative names ending in `.md` or `.txt`. Only declared documents are read.
Each document has a 128 KiB limit, with 32 documents and 256 KiB per selection.

In **Prepare Red’s context**, choose the declared author, revision and scope
in **Text skill**. The selector starts empty. The authenticated CLI
`node src/cli.mjs capabilities` lists the same grants in `model_context.skills`.
Pass the exact `owner/name@<manifest sha256>` ID in `skill_ids` on
`compile-context`. A colliding local project skill has a separate `prepare_id`
(`project/name`). The receipt includes document revisions and a mount digest.
Removing the local grant revokes subsequent selections. Each Prepare rereads
the pins and treats imported text as source data. Native workers use their
existing private bindings. The package format carries text and identifiers only.

Native steering uses `native-steer {"request_id":"ID","turn_id":"TURN_ID","expected_generation":1,"text":"Updated instruction"}` or **Steer file task**.
It queues into the same Pi session and fences obsolete tool calls. Already
completed effects remain history. Steering is bounded by the run’s original
lease/tool limits; it does not authorize another process or reset the budget.

The worker adapts [LM Studio virtual-model configuration](https://lmstudio.ai/docs/app/modelyaml).
Qwen weights/tokenizer and the lmstudio-community4bit conversion remain upstream;
the original model defaults are unchanged. See [provenance](docs/UPSTREAM_PROVENANCE.md).

Explicit checkpoint resume uses `native-resume {"request_id":"ID","turn_id":"TURN_ID","text":"Continue from saved progress"}` or **Resume saved task**. Only settled failed/stopped tasks with qualified checkpoints and unchanged source/owner bindings can resume. Completed effects are retained. Three attempts share12model turns,24tool calls and2700seconds. Inspect interrupted work (native-reconcile) reads retained effect facts; unknown runs stay held. SDK cancellation does not prove model-server quiescence. See [operations](docs/OPERATIONS.md).

Credential capture remains limited: recognized tokens, keys and labelled secrets
refuse before transport/persistence, and native responses are checked before
capture or tool effects. Arbitrary unlabelled secrets remain unqualified.
Credential-bearing required context refuses; original memories are not rewritten.
See [operations](docs/OPERATIONS.md) for the declared capture boundaries.

## Shared memory

Use **Discover namespaces** to list only the namespaces visible through Red's
current Second Brain policy, then **Read permitted records** to inspect a page.
Select up to two other namespaces as sources for the next context build, chat,
or native file task. Shared records retain their owner, author, source IDs and
revisions; they confer no write authority or personal experience on Red.

API/CLI operations `memory-namespaces` and `shared-memory` take `mount_id` and
respect the owner's pagination. Context/chat/native-task accept optional
`shared_namespace_ids`. Policy and each shared source watermark are checked
again before native effects/presentation and artifact readback. Required shared
corrections remain mandatory; oversized required context refuses. [Role-scoped preparation](docs/GAME_CONTEXT.md) is separate from game dispatch.
The current live binding exposes only Red's namespace; cross-Avatar qualification
uses a disposable real-owner fixture until another real namespace is available.

## Direct local routing

**Automatic local route** selects the configured local conversation profile, or
routes an explicit deeper-reasoning request directly to its configured profile.
Known retrieval intent goes directly to the retrieval profile with owner context.
There is no preliminary router-model call or mandatory three-model chain. The
route receipt records the exact decision, policy digest and selected profile;
retries preserve the admitted decision. Manual profile choice remains available.

Host native config may add `routing` with `default_profile`, `retrieval_profile`
and `deep_profile` IDs already present in its `profiles`. Chat accepts `profile_id`
`auto` (or omission) and optional `intent` (`conversation`, `retrieval`, or
`deep_reasoning`). File tasks still use the explicit native-task operation and
its existing tools. Missing routes refuse without substituting a provider.

Automatic fast finals remain disabled pending independent calibration and F01.
The current conservative route uses Mini; deeper reasoning uses the configured
Qwen conversation profile (8,192 prepared-token budget) without file tools.
The file worker retains its separate49,152-token procedure budget. Required
context over either limit refuses; optional source selection is budgeted. Answers
remain experimental.
Routing adds no permissions, remote export, live-state tools, or quality claims.

## Independent optimizer workflow

The UI **Optimizer reviews** panel and API/CLI operations `optimizer-status`,
`optimizer-start`, `optimizer-step`, `optimizer-stop`, and `optimizer-rollback`
share a durable stage engine. A step admits one bounded review or evaluation
unit. HTTP callers cannot submit a score, evaluator, candidate, or canary verdict.
A qualified host must supply the reviewer, immutable independent datasets, and
actual task receipts. The shipped server has no qualified host configured, so
review/model dispatch and automatic promotion remain disabled.

The engine separates proposal, at least200 offline cases, disjoint shadow and
acceptance cases, then deterministic10% canary traffic with50 unique completed
tasks and at least one hour. It retains immutable input/result receipts, rejects
stale dependencies and duplicate evaluations, and restores prior configuration
on rollback. An interrupted or unsettled host call stays held without replay.
A host-bound live selection can affect optional retrieval/selection only; required
persona, history, corrections, skills and authority remain mandatory.

Tests qualify the engine with synthetic receipts and simulated time. A host-enabled
controller implements bounded substantive-turn and daily off-peak triggers using
the existing supervisor timer. The frozen evaluator protects independent oracles
and uses paired task-family uncertainty for the required median improvement.
A local native reviewer can draft bounded settings changes; no-op drafts refuse,
and abstentions remain counted experiments. Automatic reviews remain disabled
without a qualified production host and frozen workload. Actual F06/T31, two
measured improvements, native foreground preemption and full cost/amortization
remain unpassed. See [current delivery state](docs/BUILD_STATE.md).


## Independent local vision

Dreamer backup, local analysis and dreaming use separate durable queues.
See [the preserved operating contract](docs/DREAMER_VISION.md). No worker is
resumed by enabling these local adapters.

Game results survive restarts. See [game recovery](docs/GAME_PARTICIPANT.md) and [explicit post-match review memory](docs/GAME_MEMORY.md), which requires a separate owner write grant.
