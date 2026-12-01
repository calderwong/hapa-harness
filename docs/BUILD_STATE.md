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

## Next executable work

Game recovery delta (November30): durable game decision/review admission and
atomic result+receipt retention are implemented. `game-result` is available in
source UI/API/CLI; identical redispatch stays409, changed input conflicts, unknown
admissions remain held across restarts. Existing receipt-only legacy IDs fence
replay; pre-upgrade in-flight IDs cannot be reconstructed. Same local journal,
1MiB/2event reservations under existing aggregate caps,64KiB transport bound.
140tests pass,0skips,26.543s including two real admission-boundary SIGKILLs with
fixture transport, repeated duplicate refusal, exact saved results across two
restarts, quota/commit failures and HTTP authentication. See GAME_PARTICIPANT.md
and evidence/game-recovery-runtime-tests.txt. Deployed subsequently in404aa38 on61237; the separate61290 Versus service is untouched.

Post-match memory source now connects the saved Red review to canonical capture,
then a separate generated-proposal Avatar record. Exact receipt lookup recovers
lost append acknowledgements without duplicate memory. Current owner policy and
participant admission are rechecked; post-match role restriction excludes opponents.
Actual installed owner/disposable DB proof includes author-context retrieval.
142tests pass,0skip,29.611s. Game HTTP provenance is corrected prospectively to
participant-game:http/v1; historical source events are untouched.

Calder approved scoped Red memory writes in this chat after the explicit grant
question: separate avatar:red-reaper writer, generated post-match proposals only,
no hard canon/other Avatar writes/scheduler/quota expansion, existing32MiB cap.
Standing authorization persists for this same task. Activated separate
.runtime/private/game-memory-access.json and game-memory-service.json; existing
avatar-access.json remained byte-identical. Epoch harness-red-postmatch-memory-20261130-v1,
write_avatar_ids=[red-reaper], canon_write_avatar_ids=[], origin imported. Original
61237 was verified idle; PID25712/session65171 exited0 before404aa38 started as
PID43471/session59044. Capture epochv25 names404aa38. Existing14turns/5fixture tasks
preserved. Game config now admits onlyRed with the existing local Qwen provider;
no extra participants or strategy capsules. Optimizer/schedule remain disabled.

Live proof delivered: one existing-rules headless game, two heuristic controllers,
Red seatB versus a labelled synthetic opponent, seed1/current07profile.49Ticks,
B lost by Commander death; replay recomputation matched exact terminal outcome
and fingerprint. One Qwen review:520input/113output tokens,41076ms, correctly
retained heuristic attribution and insufficient tactical evidence. The review
source committed at capturesequence405. Explicit approved memory append is
sequence1087, digest6d455e575511391dca666732b69f01284c116056b2d3ae0de70d1072c14d825c,
record game-memory:66fb9faad0fcb3b31ac6f21cc9ababb85cddef3b8c1c4112a1fa25df19fcf078.
Exact source/memory readback and author-context retrieval passed. No hard canon.

Actual return conversation: Mini selected that record in7867prepared tokens and
answered with the record/event citation, loss, uncertainty and heuristic/Qwen
reviewer distinction.7867input/206output tokens,59468ms. This is slow experimental
continuity evidence, not F01 or human acceptance.13queued Red source events44885B
committed through capturehead418; unrelated fixture/unassigned events untouched.
Subscriber acknowledgment remainsnot_dispatched. Full retained evidence is once
in work/postmatch-memory-live-v1 (76753B within2MiB); public summaries:
evidence/postmatch-memory-live.json and postmatch-source-sync.json. No media copy.
See GAME_MEMORY.md; no need to repeat the passing source/memory recovery fixtures.

Role-scoped context preparation is deployed as5f350d2: game-context UI/API/CLI
reads the existing owner with an attenuated participant_view, preserves allowed
shared history, and builds fresh tokenizer-measured messages without author
conversation/task/skill/checkpoint carryover. Second Brain checks both current
and cited historical source policy; a later public replacement cannot leak an
old coaching source through a summary/deck/screenshot. No binding/grant changes.
142Harness tests pass32.659s;21owner tests pass. Syntax/deep-health/capabilities
pass; the broader owner dry-run smoke retains its existing Overwind-content
Circular reference detected failure (other7steps pass). See GAME_CONTEXT.md. This source
slice does not dispatch game actions; decisionsv1–v3 remain packet-only.
Live61237 nowPID60222/session52037; old43471 was idle, receivedSIGTERM, its
execsession ended143 and process absence was verified before replacement.
Captureepochv26 names5f350d2.15saved turns/5fixture tasks retained;61290 untouched.
Live Red post-match pack includes the saved review plus13other dependencies,
8175input tokens/1900ms. Opponent excludes it and retains15other dependencies,
8138tokens/691ms. Distinct policy/cache digests, unchanged ordinary read grant,
no model calls. UI control served; rendered/human acceptance remains unverified.
Evidence: role-context-live.json. Source-only T19 pathways and fixture claims
remain distinct from the remaining authoritative game-action journey.

Scoped decisions are deployed as14321f1 on61237/PID72621/session31190,
captureepochv27. Old60222 stopped cleanly before replacement;15turns/5fixture
tasks retained. GameRole persists CAS generations, suppresses stale sources/roles,
and gates saved results without replay. Versus local commit43352c3 connects the
actual ModelDecider through optional roleBinding and legal/state/epoch/consumption
fences;15focused owner tests pass. That owner commit is not pushed. Its normal
browser proxy still uses separate61290, untouched; scoped headless tests explicitly
select61237. Exact three-file platform write grant was turn-only, not persistent.

First live scoped attempt is retained once in work/role-game-live-v1 within2MiB.
The inherited file-worker49152token budget selected48773wire input tokens;
one local dispatch timed out120003ms. ModelDecider recorded deadline-fallback;
no model action was admitted and no Tick/replay completion is claimed. Original
request/result remain durable, never replayed. The task's existing worker loaded
once in8.88s/14.98GiB with65536context/parallel1/TTL900; no new weights or services.
HTTP cancellation alone does not prove backend quiescence.

The supported repair attenuates game context to at most8192tokens, keeping all
mandatory records or refusing overflow and reporting optional omissions. Exact
wire measurement still includes packet/schema. Author/file-task budgets remain
unchanged.148runtime tests pass0skip31.938s, including pinned tokenizer coverage
for mandatory preservation, optional omission and refusal of budget enlargement.
Deployed repaird8a2bf3 on61237/PID78860/session20405, captureepochv28; old72621
and tokenizer exited. Second scoped attempt used8672measured input tokens,
7733context/6mandatory/2selected/12omitted,78308ms. Provider reported8670input,
67output (66reasoning), emptycontent; no model action admitted. Retained once in
work/role-game-live-v2 within2MiB; evidence/role-game-wire-mismatch.json. First
attempt's LMStudio log records disconnect00:44:39 and prediction completion00:44:44.

The measured non-thinking profile initially lacked matching HTTP template fields.
Forwarding those fields alone did not repair provider behavior: thirdattempt,
c6aed20 on61237/PID81559/session88243, captureepochv29,8672measured/8670reported
input,67output including66reasoning,67138ms, emptycontent; action refused.
Old78860/tokenizer exited before replacement. All15turns/5fixture states retained.
Evidence: role-game-template-refusal.json. Three total role attempts, no accepted
model action. This qualification unit is stopped; no further inference admitted.
No source/provider setting change is itself proof that the runtime obeys it.

Substantive local-code diagnosis: the established native Pi profile explicitly
sets supportsReasoningEffort:false, while the game HTTP body still requested
reasoning_effort:medium. New source omits top-level API reasoning effort for a
non-thinking profile, preserves pinned template variables, and records only
finish reason/content-byte/reasoning-byte/tool-count diagnostics. Reasoning text
is neither an action nor retained. This source repair is not yet deployed or
live-qualified. The149-test suite passed148 with one fixture returning a numeric
mutation counter as an HTTP response; that test-only adapter was corrected and
all7affected role tests passed. Unaffected passing evidence is retained. Next executable provider work is qualification of that actual
transport difference, preserving the three consumed requests and their failures;
normal UI attachment and client refusal-label correction are still required.

The existing worker cache is backend-owned and shared; logs observed2214.8MiB
after attempt2, not a Harness media mirror. Full release resource grant is still
pending; no benchmark batch admitted. FullT19/T29 and human acceptance remain
open; no card closed. Do not repeat source/memory recovery tests or relabel these
failed action attempts as a successful game journey.

The original game journey remains larger: live legal/versioned moves, rejected
stale action, role switching and source-linked return to conversation, plus all
other T29 gates. Existing34-Tick full-match evidence is heuristic-controlled;
the later111-Tick model-assisted run is unfinished. Do not relabel either.

1. Continue native interruption/recovery qualification. Source now publishes the
   isolated artifact atomically after durable effect intent, and UI/API/CLI can
   inspect retained effects under current owner/shared policy without replay or
   declaring an unknown backend complete. Two real Pi process SIGKILLs against a
   synthetic transport pass; actual model-server hard-kill containment and safe
   checkpoint reconciliation/resume remain open. Next qualify the installed local
   backend interruption path with exact ownership, bounded calls and no restart.
   Preserve production state and retained effects; never resume an unknown call.
   Reviewer v6 still invented an optional-limit change after explicit semantics;
   stopped after one failed case, five not run. Do not replay prompt-tuning batches
   or qualify Mini from structural success. Independent host work can continue.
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
   host/qualification work, actual profile benchmarks, native hard-kill and
   packaging where independent of the pending grant/namespace/Versus answers.
   Mark complete only after the actual board/release outcomes are fulfilled.

Runtime and current limits are recorded above. Earlier resumed artifact digest
ea9d39fef20740db4130eed5590028fbfad97511e6e86aa820bd8eec0e030fc5 is unchanged;
reuse prior verification. Optimizer/schedule disabled;61290 remains untouched.
Browser visual/human acceptance stays open. Final handoff edits require explicit
re-pinning of the14procedure sources before native file tasks, without a restart
solely for documentation. README remains within16KiB.

Native manifest and Wiki source are registered through the existing Second Brain
owner. Exact native check and3document catalog readback passed. Node identity is
`hapa_node:bf2e3c04b279ddec`; current source revision2 corrects an unresolved Wiki
link. The owner intentionally retains native projection revision1 separately;
its original row still matches genesis. See `registration-discovery.json`.
Front-door Node Map resolves the exact Harness root. Local-only front-door
commitabf19e7 and Wiki commit1abf5cb preserve unrelated edits; neither was pushed.
Front-door syntax, CLI smoke and desktop feature-spine smoke passed. No GUI or
services were launched by those bounded checks. The owner routes
have no service start, model call, grant or broad import side effects. Combined
source metadata<64KiB; registration/catalog growth forecast<2MiB inside existing
owner2GiB WAL/control allowances. One finite Python CLI per operation, no children,
3s lock/15s query deadline, no automatic retry; source/operation IDs stay stable.

Runtime/qualification helpers are in repo`work/`; board helpers are in the chat's
`work/`, one level above`outputs/`. Reuse exact helpers/process handles, no new
Terminal/browser per check. Preserve consumed attempts and existing evidence.

## Delivered implementation and reusable evidence

The [retained milestone evidence](IMPLEMENTATION_EVIDENCE.md) preserves the prior
full handoff section, exact receipts and qualification limits. Reuse its passing
checks unless the relevant source or dependency changed; it is not a claim that
all milestones are deployed or that the complete release is accepted.

- Native crash-safe file publication and guarded effect inspection:a2a66d5;
 120tests passed across the full suite and four separately configured tokenizer
 checks. Two actual Pi process kills used a synthetic provider. Real backend
 containment and unknown checkpoint reconciliation remain unqualified.
- Reviewer v6 failed its unchanged mandatory-overflow oracle; one attempt,
 five not run, batch stopped. Eight events41844B were canonically read back,
 capturehead403, digest2f37f30e83ee74331951f727b172a2f42bb0d2897949759f3809a70a238e3c5c.
 Across17attempts:136547input/1492output tokens,150123ms; no reviewer qualification
 or optimization acceptance. Do not repeat the stopped prompt-tuning batch.
- Frozen independent workload and repaired owner source-reference retrieval are
 retained; actual F06 and two linked improvements remain unexecuted. See benchmarks.
- Canonical capture, Red namespace migration, native worker/settled resume,
 compiled context, shared-memory mechanism, direct routing, model availability,
 optimizer stage engine and registration have evidence at the linked milestone.
 Real second-Avatar access, independent backup and full performance/human gates
 remain open. Unknown values remain unknown, never zero or implicitly accepted.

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
  hard-kill containment/unknown-outcome reconciliation is still unqualified.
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
- hh015: arbitrary-secret boundary, production retention/confinement, real native
  hard-kill, and independent backup/restore remain. Same-volume rollback is not
  independent disaster protection. No full backup recopy or deletion authorized.
- hh016: source packaging is partial; native manifest/Wiki/front-door discovery and scoped
  Second Brain indexing/readback are delivered. Complete installation/migration/
  rollback packaging and linked owner/recovery acceptance remain unfinished.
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
no download or original-model change. Last task reload8.88s; scoped request timed out.
Use exact existingCLI to load only when needed; respect TTL and unrelatedmodels.
Nano8012 (MLX0.32.4/MLX-LM0.32.2/transformers5.20.2), Mini8011 (oMLX0.7.3).
DFlash8013/UI8014/Code2Video8010 are unrelated and untouched.

Context epoch18 retained fresh reads of Shared Grounding→Agent Start, boardkeeper skill,
process/storage/durable gates and canonical storage/durable requirements;
implementation standards were freshly read in this context. Awareness persistence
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
