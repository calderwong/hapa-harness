## Dreamer local vision addition — 2026-11-30

Added tool-free `vision-models`/`vision-analyze` CLI and API source, private local
profiles, saved-result reuse and bounded model calls. One-photo comparison
selected Ornith Vision/oMLX provisionally; Qwen27 LM Studio native and Flash/oMLX
are alternatives. Unsupported host controls and malformed responses retained.
135tests passed; focused vision checks and one real Raw Library queue publication
from cache passed. No bulk jobs, cloud inference or model-server restart. Existing
Harness HTTP server is unchanged; source routes need normal owner deployment.
Benchmark report: /Users/calderwong/Documents/Codex/2026-06-29/can/outputs/hapa-dreamer/local-vision-benchmark-20261130/REPORT.md
This does not complete the separate Harness release goal.

# Hapa Harness current handoff — 2026-11-23

## Objective and scope

Active user goal: drain the complete v0.2 Overwatch board, then check back when
complete. The goal is active; this is an unfinished release. Ordinary reversible
implementation, configured local integration and private Harness GitHub pushes
are authorized by the pasted assignment and subsequent requests. No paid calls,
model downloads/upgrades, fleet boot, unrelated repository pushes, pause overrides,
recurring automation or expanded identity grants are authorized by this handoff.

Repo: `/Users/calderwong/Documents/Codex/2026-11-23/files-mentioned-by-the-user-hapa/outputs/hapa-harness`.
Source originals: `/Users/calderwong/Desktop/hapa-harness`; preserve them.
Private publication: https://github.com/calderwong/hapa-harness .
Board: http://127.0.0.1:5181/?project=hapa-app-hapa-harness .
Board owner: `/Users/calderwong/Documents/Codex/2026-05-27/can-you-generate-me-some-concept/hapa-overwatch-kanban`.
Append board events through its owner; do not rewrite history or close unproved
outcomes. No subagents are active. The Versus owner is now resolved by its integration handoff below. A pending
question asks for an existing permitted Avatar namespace/read grant beyond Red.
A third asks for the exact bounded release storage allocation in
RELEASE_RESOURCE_PLAN.md. It is prepared, not approved/applied.

This file is the current working handoff. Earlier implementation history and
superseded observations remain in Git at
[the prior complete build history](https://github.com/calderwong/hapa-harness/blob/18ae8dd/docs/BUILD_STATE.md)
and in the append-only board and evidence files. Do not preload that history as
mandatory model instructions. This removes stale introductory claims and growing
historical context without deleting source evidence or canonical memories.

## Current coach, opponent and memory journey — 2026-12-01

Live owner remains original61237, PID18339/session1338, same authoritative.runtime,
21saved turns/5fixture tasks, optimizer/schedule disabled,61290untouched. Runtime
source is the same58-file work/runtime-source,492704B under4MiB: base1f3af9e,
UI1e3ca9a, role modules1f14c02, native accounting eafb434 and transport627be39/gamee43bf42 plus recovery55608f0, diagnostics1e3ca9a and storage37a3b3b. source-revision.json records this overlay;
concurrent vision parsing remains source-only here; the shared writer guard is deployed. Captureepoch
harness-red-storage-scan-20261201-v42. Reuse start-reviewed-supervisor.mjs;
prefer the authenticated lease-backed quiesce path for future backup maintenance.

Versus5199 provides human coaching, confirmed closure and a fresh opponent role,
then post-match review and explicit Red proposal memory. The31Tick normal-browser
journey and its exact source462/proposal1089 are retained in role-coach-live.json
and role-coach-memory-live.json. One coach call6968input/43output and one opponent
call8667input/42output preceded heuristic remaining play; the review retained that
attribution. Return-to-conversation retrieval is separately proven in
role-return-ui-live.json. Existing249Versus tests/replay/peer/build evidence remains
valid; no Versus push or61290restart. FullT19/T29, desktop and human acceptance
remain open. Reuse these receipts; do not replay this delivered journey.

## Native endpoint and capability enforcement — 2026-12-01

3885198/627be39/e43bf42 repair an observed installed-SDK307 prompt leak and SDK
header-timeout failure. One-use payload transport permits only exact configured
IP/port/path, rechecks authority/deadline, rejects redirects/proxies and bounds
socket cleanup. Authorized SSE headers plus15s comments preserve the900s lease;
no additional inference or retry. Not an OS sandbox for hostile host code.
Installed SDK rejects shell/network/MCP/delegation/arbitrary paths, allows assigned
source. Game/CLI redirects also refuse.174runtime tests passed0skip.

First real cold49.5K task failed300939ms,0effects,usageunknown;16events235309B
committed through531. Explicit saved-checkpoint continuation then succeeded:
147905ms,4requests3tools,exact80Bartifact fb28b811d05133b94185e3014bba8abd9229987f5ccff3a7ed97eb6d67da99fc.
All transport payload digests match actual requests; provider209602input194output
versus host209618input are separately retained. Lifetime448844ms/2attempts;
44events390614B committed through575, subscriber not_dispatched. Evidence:
native-transport-{live,resumed,source-sync,resume-source-sync,final-runtime-tests}.
Private work/native-transport-live consumed; do not rerun. Shared backend
quiescence remains unqualified; the older failed result's response-completed
label is not proof. Current failed paths explicitly report unknown.

## Versioned state recovery and retention — 2026-12-01

403d4e2/55608f0/f67849e deliver frozen CAS backups, interrupted-copy reuse,
recovery-only restore, current-owner receipt lookup and fenced activation.
Historical grants quarantine; source64MiB/store128MiB/restore64MiB stays within
20GiB task allocation. No ownerDB/model/media copies. See STATE_RECOVERY.md.

Actual live restore:705files/14,240,066B,21turns,5tasks,all mounts,4native+4fixture
artifacts preserved. One maintenance event deliberately lost its local receipt;
restored/original both reconciled canonical576,0duplicate effects. Red pending0;
78other obligations retained. Current owner read;0models, no activation, subscriber
not_dispatched. state-backup-live.json; work/state-recovery-live is consumed.
Digest458e78b80505b25413812908e89230272c03dffa02cbb533e789512e9f6aabb0.
Same-volume restoration is not independent disk-failure protection.

Initial signal stop left a stale lock and a Vision writer race; qualifier refused
before effects. Authenticated lease-backed quiesce fixed the handoff:PID37912
exited0 and released its lock before copying. Source preflight permits owned0755
SDK subdirectories; offline capture still rejects unsettled WAL/SHM/locks. No
Vision stop/resume. Restore check returned61237 toPID39065/session75958 (current owner above); optimizer disabled,61290unchanged. Full183tests passed0skip;
installed-owner revocation/regrant and4actual backup/restore SIGKILLs passed.

New explicit retire-plan/retire verifies the replacement's actual restore proof,
protects shared objects and unfinished plans, excludes readers under one store
lease, and tombstones old request IDs before payload removal. A durable intent
resumes exact remaining deletions; latest verified generation survives. No live
backup/owner snapshot deleted.189runtime tests pass0skip, including2additional
actual retirement SIGKILLs; state-retention-runtime-tests.txt. Read STATE_RECOVERY
for reviewed CLI usage. Existing frozen installer predates both recovery additions;
its2slots remain untouched. hh015/hh016 and full release gates remain open.
T12 explicitly requires a clean separate restore, not a second physical disk;
that backup portion is proven. Do not invent a disaster-replica release blocker.
R43 diagnostic export is now delivered below; system memory pressure remains unknown.

## Diagnostic export and concurrent storage — 2026-12-01

1e3ca9a delivers R43 bounded metadata export through normal UI/API/CLI. Actual
browser prepared/downloaded91,782B report; displayed SHA matched saved payload,
CLI matched build and preserved21turns/5tasks,78pending sync. Evidence:
diagnostic-live.json,192passing runtime tests. Bodies, memories, credentials,
absolute paths and host/user identity excluded; IDs/reasons hashed,100rows/kind
and100recent events with explicit omissions. Source/UI manifests and historical
build/context/policy/model digests retained. No model/owner probe or upload.
System pressure remains null; process RSS and stale residency are not substitutes.
See DIAGNOSTICS.md. Browser download-event tool disconnected; supported link
retrieval succeeded. No need to repeat that tool wait or download.

Live UI exposed a Vision atomic-rename race in Journal.bytes.37a3b3b retries one
whole scan; repeated failure yields typed503, never a partial count/zero/raw path.
Timer retains bounded normal progression after a transient measurement hold.
194tests passed0skip; storage-scan-runtime-tests.txt. Graceful deployment closed
PID50489/session40376 with exit0, nowPID18339/session1338 on61237,58files492704B,
no models/reviews restarted. Browser report/UI code unchanged; use existing proof.
Next: qualify the missing actual memory-pressure observation and remaining
capture/lifecycle gates; full benchmarks still need the pending resource decision.

## Reusable post-match and role evidence

Calder approved the separate avatar:red-reaper writer in this chat: explicit
source-linked generated post-match proposals only, no hard canon/other Avatar
writes/scheduler/quota expansion;32MiB cap. Private game-memory bindings are active;
ordinary Avatar binding remains read-only. Epoch harness-red-postmatch-memory-20261130-v1.
This approval is persistent task authority, not a recurring permission request.

Prior headless review/return evidence remains in postmatch-memory-live.json and
postmatch-source-sync.json (source405/proposal1087); normal browser coach/opponent/
review/return evidence is above. Consumed private units must not rerun inference.
Second Brain local8ac50b4 attenuates current/historical/transitive role reads;
Harness persists role generations, checks current source/provider/wire, bounds
mandatory game context to8192tokens, fences late work and preserves receipts.
FullT19/T29/persona/human gates remain open. See GAME_INTEGRATION_HISTORY.md,
GAME_PARTICIPANT.md, GAME_CONTEXT.md and retained role-* evidence for exact history.
142Harness/21owner prior checks remain reusable; unrelated owner broad smoke's
Circular reference detected remains distinct from its7passing steps.

1. Earlier native outcomes remain reusable: actual publication SIGKILL retained
   published_receipt_missing/native_outcome_unknown with0owned descendants;
   do not replay work/native-live-kill-v1. See native-live-kill-{timeout,resumed}.
   Real normal-UI steering fenced obsolete generation1 and verified generation2's
   103Bartifact,3calls/1effect,192399ms;35events293935B committed through499.
   Independent queued Stop used0calls. UI66aff8e preserves saved selection/artifact
   across Refresh; evidence native-task-selection-browser.json. Actual prefill
   Stop fenced in7.165ms, settled1877ms,0effects,usageunknown;16events231471B
   committed through515. One sample is not p95 or backend-quiescence proof.
   native-steering-live/source-sync and native-prefill-stop-live/source-sync are
   consumed, no replay.164tests remain valid for those changes; reviewer v6 stopped.
2. Workload is now frozen:200offline,9shadow,10acceptance,772canary cases, plus
   one ordinary-evidence proposal case. Private exact corpus/receipt are retained
   once in development work/release-workload-frozen. See benchmarks/README.md and
   evidence/release-workload-freeze.json. This designed mix is not real traffic.
   Source-reference retrieval is repaired and input-preflight verified; actual
   model quality, first improvement and stronger linked second loop remain open.
3. Full release resource grant remains pending. Prior267events used4,702,416B
   of32MiB. Existing14,014-call scenario forecasts710,769,778B before omissions;
   it is a scenario, not a measured cohort. RELEASE_RESOURCE_PLAN.md proposes
   2GiB canonical/4GiB Harness/32GiB whole task including existing recovery.
   Keep current caps; no full benchmark dispatch is admitted. Continue bounded
   host/qualification work, actual profile benchmarks, native confinement and
   remaining implementation where independent of the pending grant/namespace/Versus answers.
   Mark complete only after the actual board/release outcomes are fulfilled.

Runtime and current limits are recorded above. Earlier resumed artifact digest
ea9d39fef20740db4130eed5590028fbfad97511e6e86aa820bd8eec0e030fc5 is unchanged;
reuse prior verification. Optimizer/schedule disabled;61290 remains untouched.
Browser visual/human acceptance stays open. Final handoff edits require explicit
re-pinning of the14procedure sources before native file tasks, without a restart
solely for documentation. README remains within16KiB.

Native identity hapa_node:bf2e3c04b279ddec is registered; revision2 preserves
genesis1. See registration-discovery.json. Front-door abf19e7/Wiki1abf5cb remain
local-only. Catalog:3docs≤64KiB,3slock/15squery,no retry/inference. Reuse exact
work/helpers/process handles; repin native sources after final handoff edits.

## Delivered implementation and reusable evidence

[IMPLEMENTATION_EVIDENCE.md](IMPLEMENTATION_EVIDENCE.md) retains exact older
milestones and limits. Native fixture crash proofa2a66d5/120tests remains reusable;
actual worker publication evidence is above. Canonical capture, namespace migration,
context, routing, optimizer engine and registration remain delivered with their
stated qualification limits. No broad acceptance follows from those milestones.

Reviewer v6 failed mandatory-overflow:1attempt,5notrun, batch stopped.8events41844B
committed through403. Across17attempts136547input/1492output/150123ms; no reviewer
qualification or optimizer acceptance. Do not repeat stopped prompt tuning.
Frozen independent workload/source-reference retrieval are retained; actualF06
and2linked improvements remain open. Real second-Avatar access, full performance
and human acceptance remain outstanding; unknown values never become zero.

## Source installation and rollback — 2026-12-01

cf8e724 adds reviewed source-only pack/install/inspect/run/rollback/recover via
scripts/release.mjs. Same state root, atomic publication, exclusive locks, explicit
dead-manager recovery; no dependency/model install, GUI or implicit migration.
Two slots/64receipts,4MiB source/8MiB bundle/16MiB install.167tests proved UI
upgrade/rollback preserving task/private binding and2serial SIGKILLs with file
reuse and0survivors. Hash/path/symlink guards remain. See PACKAGING.md.

Latest frozen transport package:work/release-package-v2/hapa-harness-transport.package.json;
receipt transport-package-receipt.json, evidence/native-transport-package.json.
Both slots occupied, prior edition retained. Preparation≤16MiB; no third package,
state copy or production package cutover. The frozen bundle predates recovery,
retention and diagnostics. Current61237 uses the reviewed source overlay. Full
hh016 acceptance still depends on models/confinement and configured production
installation; do not repeat packaging as proof of those outcomes.

## Remaining release outcomes and honest blockers

Board after owner resolution:9done,6in_progress,1backlog,2blocked. Done001–008,018.
Active011,012,013,014,015,016; backlog017.009shared namespace and010native lifecycle
remain blocked.014Versus owner is resolved and durable game recovery is implemented. Historical descriptions
may predate later comments; current evidence above supersedes stale claims.

- hh009: real owned/shared journey needs a second permitted live namespace.
  Existing binding discovers only`avatar:red-reaper`; no Blue is invented and no
  grant expanded. Owner migration is complete; full contract acceptance is not.
- hh010: installed Bionic1.1.7+7 differs from specified1.2.1/1.2.2. Native contract
  is unsupported. The spec permits a qualified native local alternative; Pi's
  publication hard-kill boundary now has real evidence; remaining lifecycle,
  confinement and unknown-outcome reconciliation are unqualified.
- hh011/012: three-profile persona rubric, actual residency/readiness and complete
  F01/F02/F03/F05 remain unpassed. F01 requires3runs×2000distinct randomized
  short-answer requests with production8192context; no fake padding/ack metric.
  F02 needs30/cell across cache/residency/context modes. F03 requires four≥1hour,
  ≥500foreground-request contention profiles, including real game/voice owners.
  F05 requires≥100matched pairs and a genuine serial-chain baseline.
- hh013: qualified actual reviewers, execution of frozen200-case offline dataset, F06 live/test
  canary (10%,50tasks,1hour), measured first improvement and stronger-reviewer
  second improvement on fresh matched families remain. Independent oracle,
  holdouts, grants and resource caps cannot be changed by proposals. Regret,
  failed calls, first-use/cache and amortization costs must be retained.
- hh014: Versus owner and participant adapters resolved; inspect current owner
  live receipts and complete the original role-boundary/legal-action/match-memory
  journey. Full game acceptance remains open; missing-owner blocker is stale.
- hh015: T22 declared credential/policy-exclusion coverage, production confinement
  and remaining native lifecycle cases remain. T12 clean-backup restore and safe
  generation-retention are now proven; separate disk protection is not claimed.
  No existing live backup deletion or new replica is authorized.
- hh016: source packaging, installation with state reuse and rollback are now
  implemented/verified above; native manifest/Wiki/front-door discovery and owner
  indexing are delivered. Linked model/confinement/independent-recovery dependencies
  and configured production cutover remain separate, unfulfilled release gates.
- hh017: G0–G4 unpassed; M01–M25 remain null/unqualified, not zero. The current passing runtime tests are supporting evidence, not complete v0.2 or human acceptance.
  Original acceptance JSON/Markdown editions were absent; DOCX specs preserved.

## Exact owner/runtime pointers and limits

Harness uses the existing61237loopback service and same`.runtime` journal/token/
lock/private config. Its source/runtime are separate from original Desktop specs.
Private configs: avatar-service.json, capture-service.json, context-service.json,
worker-skills.json, native-service.json under`.runtime/private`. Never print tokens
or commit these files. The future capture binding should name each new deployed
source revision; preserve historical events and their original bindings.

Avatar Builder root:
`/Users/calderwong/Documents/Codex/2026-06-10/files-mentioned-by-the-user-screenshot/outputs/hapa-avatar-builder`.
Owner APIs8797/8798,UI8807. Task local commit9b38aa414e46b09bc6deae4ff5171c55069a12ac
is not pushed. Preserve unrelated dirtydocs/MESH_AVATAR_AUTHORING.md and untracked
public-static/campfire-symbols. Second Brain root:
`/Users/calderwong/Documents/Codex/2026-05-25/can-you-grab-my-1-amazon/hapa_second_brain`.
Task local owner commit8ac50b4 (role attenuation/historical-source checks) is not pushed; preserve
its unrelated AGENTS/README/MESH/PROTOCOL_CATALOG edits. Use owner CLIs, no rawDB
mutation. Source captures await Overwind acknowledgment separately.

Existing recovery point: chat`work/harness-owner-recovery/owner-prechange.sqlite`,
15,351,787,520bytes, SHA01afb32b7cb035307f2465534ad5d08643cd93ffccb1f5c156a05609cb0e14f4.
Builder recovery336,588,357bytes SHA68a7462b3ba8d7940cf6437f5c1621da6aad5aa333ca04953fea9336e6d4b7ef.
One generation,16GiB checkpoint/20GiB aggregate task ceiling,2GiB ownerWAL,
32MiB control. Reuse it; no new full mirror or deletion.

Operational shared cap256MiB/10000pending events plus1MiB/128control reserve.
Native attempt reserves32MiB/160events; unknown interruption retains the hold.
Optimizer job reserves128MiB/1024events, bounded2candidates/350cases per candidate;
no production optimizer job currently exists. See OPERATIONS for exact boundaries.
Native resume lifetime3attempts/12turns/24tools/2700s; each lease≤4turns/8tools.
Conversation60s; fileworker900s; no implicit retry. Checkpoints≤1MiB.

Installed Pi0.80.2:`/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent`.
LMStudio0.4.13+1 on1234; SDK1.5.0 in its installed rag-v1 plugin. Task model key
`hapa/qwen27-worker`, serving ID`hapa-harness-qwen27-worker-64k`,65536context,
parallel1,TTL900s,14.98GiB measured resident. Same upstream installed4bit weights;
no download or original-model change. Last task reload8.30s; normal UI scoped request succeeded.
Use exact existingCLI to load only when needed; respect TTL and unrelatedmodels.
Nano8012 (MLX0.32.4/MLX-LM0.32.2/transformers5.20.2), Mini8011 (oMLX0.7.3).
DFlash8013/UI8014/Code2Video8010 are unrelated and untouched.

Context epoch24 freshly read Shared Grounding→Agent Start, implementation
standards, boardkeeper skill and applicable process/storage/durable gates with
canonical storage/durable requirements. Awareness persistence
remains pending, not an internalization claim. Tool escalation grants are only
as durable as the client confirms; reuse the exact reviewed helper prefixes.

## Versus integration — current owner resolved

Authoritative owner: `/Users/calderwong/Desktop/hapa-verseUs-prototype`.
Existing participant-game decision/review adapters and owner-approved strategy
capsules are source-built; separate Versus supervisor uses61290 and its own state.
See [preserved integration history](GAME_INTEGRATION_HISTORY.md) and
[participant contract](GAME_PARTICIPANT.md). Owner fixture reports126/130/133tests
are implementation evidence; live receipts are retained by Versus. hh014 requires
fresh owner evidence against the original game journey; do not close from these
fixture counts or reuse the stale missing-owner blocker. Do not restart61290.

## Dreamer Ornith format repair — December 1, 2026

Nine of ten held outputs exhausted 512 tokens before closing JSON; one used a
string-list description. Vision now requests concise typed JSON, preserves the
old prompt cache identity for reuse, normalizes string lists without changing
raw evidence, and records the provider finish reason. No model-server/worker
restart, media replay, paid call or changed token ceiling.

181 fixture tests passed, zero skips (41.18s). The unchanged live Dreamer worker
loaded the new source naturally: result at 12:54:45Z was valid, stopped normally,
117 output tokens in 13.89s, zero paid calls. This is one production result, not a
claimed corpus-wide speed/quality benchmark. Existing ten holds remain for the
consolidated saved-output review. This does not complete Dreamer or Harness.

Follow-up: some naturally occurring complete responses escaped structural JSON
quotes partway through the object. Validation v4 can remove that single quote
escape layer only when the entire object then parses; raw text is preserved and
normalization is labeled. It never closes truncated objects or invents fields.
183 fixture tests passed, zero skips (41.85s); live worker result at 13:01:04Z
used v4 and completed with119outputtokens,15.26s,paidAPI0. Saved exceptions remain
held for consolidated review; this is not full-corpus quality acceptance.

## Compact prompt withdrawn after live results — December 1

The original364-character prompt is again the default for new requests. The
compact666-character prompt yielded16valid/29outputs versus556valid/566under
the original (excluding one older receipt without validation metadata). Its
shorter responses did not justify the malformed-output regression. No further
prompt experiment is part of this catch-up.

Preserve both prompt cache identities and all results; no accepted item is
reprocessed because of rollback. Validationv4 and provider finish reasons remain.
Six affected vision fixtures passed after rollback; unchanged broader183-test
parser evidence is retained. This does not claim the malformed backlog resolved.
