# Runtime boundaries and recovery

The November 23 implementation scope covered reversible local changes and
was later extended to private source publication. Harness is now public.
The [historical board and publication hold](REPOSITORY_BOARD.md) describe
what readers can access. The earlier grant covers neither public board
updates nor paid dispatch, upgrades, fleet startup or worker resumption.

Placement: this repository contains source and compact evidence. `.runtime/`
contains operational journals, fixture-only tiny JSON artifacts, token and lock.
Canonical memory remains in Second Brain. No media/model artifacts are copied.
One instance: 256 MiB aggregate operational directory budget, including both
SQLite databases, WAL/SHM, fixture artifacts and control files; 1 MiB control
reserve. Pending outbox cap 10,000 plus 128 control events. Each ordinary admission
reserves 128 KiB / 16 events conservatively against current use. No log files,
checkpoints, external exports or implicit backup copies. Full-spool admission
holds rather than evicting history. There is not yet a canonical-sync compactor;
this is a finite prototype, not an unattended retention implementation.

New process path: Node server -> no children; one 150 ms timer, one synchronous
fixture unit per tick, no nested dispatch. UI has one 1.5 s timer, pauses hidden,
stops after 3 failed observations, and resumes with explicit Refresh or visibility.
No GUI launch, OS prompt, credential prompt or automatic process restart.
The CLI issues one HTTP request with 5 s timeout and does not start services.

Test runner uses Node --test-isolation=none (one parent). Crash proof uses one
file-based Node child at a time, depth one, 100 total attempts, no retries,
empty exec flags and an explicit minimal environment/role. Each child is killed
at a named durable boundary by itself; parent owns timeout (5 s), waits for exit,
and removes only its disposable test directory in finally. A second interrupted
resume uses the same database/operation IDs. No shell or inherited NODE_OPTIONS.
Test scratch budget is 32 MiB at concurrency one. Expected unit duration <1 s;
full suite forecast <30 s before measurement, including cleanup. No user overall
deadline was imposed. Server work is interrupted at bounded steps; completed
admissions and artifacts intentionally have zero replay/loss. Fixture receiver
supports idempotent admission; this property is not assumed for native adapters.

Stop fences dispatch before acknowledgment. A receipt committed by the receiver
before Stop remains in the journal. Terminal unknown outcomes never auto-retry.
Startup reuses persisted tasks and receiver IDs. A live PID lock prevents a
second supervisor; a dead PID lock is reclaimed. State survives process death,
not loss of the disk. Independent backup/restore qualification remains not_run.

Run `npm test` after a coherent change; never use a test pass as full-release
acceptance. A service stopped by the user must stay stopped. Startup never opens
a browser/Terminal. Reuse the printed URL and process handle for observation.

Explicit model availability reads use the same application/API/CLI contract;
see [owner contracts and bounded lifecycle](MODEL_AVAILABILITY.md). No auto-probe,
model loading or inference is added. Stale/unknown residency, backend allocation,
queue counts and unqualified foreground capacity stay distinct. Four live GETs
observed Nano/Mini loaded and Qwen absent from loaded instances;84tests pass20.079s.

Real owner read path: supervisor/probe -> one `/usr/bin/python3 -E -s -B`
`character_memory.py read` child, depth one, max concurrency one, no retry;
explicit PATH/LANG/role environment, stdin request ≤4 KiB, stdout ≤256 KiB,
stderr ≤64 KiB, 15 s transport/work deadline, 750 ms termination grace then
SIGKILL. Await close; no shell, database writes, sync, model or GUI. Credentials
remain in existing private owner files. Preserve owner errors as unavailable.
The read-only adapter uses the installed Writer Room access binding without
impersonating an allowed author. It cannot invoke save/provision/checkpoint-save.

Harness capture path (separate explicit binding): supervisor -> one finite
Python owner child at a time, max three sequential owner operations for one event
(lookup/head/append), no timer, retry loop or GUI. The application excludes a
concurrent character-owner read. Each child has15s transport deadline,750ms
termination grace, bounded256KiB request/512KiB response/64KiB diagnostics,
empty execution hooks and explicit PATH/LANG/role environment. CLI sync deadline
50s includes all three calls plus durable commit/cleanup. An ordinary request
does one event; source commit and Overwind acknowledgment remain distinct.

Prepared requests and attempts persist before dispatch. At most3 explicit append
attempts per event; every attempt first reconciles the owner's original receipt.
CAS conflicts hold for explicit reconciliation, never automatic rebasing.
Owner receipts do not generate more capture events. Reads/errors do not erase
pending source. Existing256MiB journal/control boundaries still apply; source
copy retention and whole-owner reservations remain pending release work.

New capture intents pin the immutable local event ID and SHA256 instead of
embedding its body again. Dispatch reconstructs exact bytes from that source;
original CAS head, lookup-before-append and attempt limits remain unchanged.
Legacy embedded intents stay readable and are not migrated. Reference/body
mismatch holds before append.89tests passed22.064s with0skips, including exact
large-body readback, legacy retry and corrupt-reference hold; existing repeated
SIGKILL acknowledgment-loss coverage also passed. This avoids future duplication,
not old-data reclamation or proof that the full optimizer cohort fits its caps.

New effective-input captures use lossless gzip only when it saves at least128B.
Exact canonical UTF8 length/hash and encoded length/hash accompany bounded chunks;
restore validates both and limits expansion to the declared≤512KiB input size.
Credential refusal runs before encoding. Legacy raw base64 remains readable;
retained sources are not rewritten. No child, model call or dependency is added.
Two retained real Mini contexts35973/35972B compress to10614/10612B before base64;
this is a sample, not a workload maximum.94runtime tests passed22.633s,0skips;
one additional disposable real-owner test passed1.179s for canonical compressed
readback through compact intents. Initial targeted conversation tests hit sandbox
loopback EPERM; the permitted full suite passed. Evidence:input-compression-*.

Integration proof uses the actual owner CLI with disposable owner-schema DBs,
not the live corpus or a fake owner response. Four serial tests; peak scratch
32MiB including journal/WAL/DB/config, forecast<20s total. Parent Node -> one
file-based Node crash child -> one Python owner child: depth2,concurrency1.
The crash seam occurs only after the Python child has closed; two actual SIGKILLs
exercise successive commit-before-ack interruptions. Parent awaits every child;
20s child deadline plus750ms grace, no retry. Temporary roots are cleaned after
handles close. Existing100 crash proofs retain their separate scope/evidence.


Live migration milestone (2026-11-23): one owner rollback point and Harness
journals are retained privately under the chat work/harness-owner-recovery root.
16GiB owner checkpoint ceiling,20GiB aggregate migration footprint allowance,
including rollback DB, live owner table growth/WAL allowance2GiB, operational256MiB
and compact source/plan/intent artifacts≤32MiB. Measured checkpoint15.35GB; source
mind3.85MB and plan4.32MB. No media/model duplication or prior backup deletion.
Checkpoint uses read-only SQLite online backup,180s deadline, one process/no
children or retry;46.365s measured. Harness journal backups use its Node SQLite
owner runtime. Same-volume rollback is not independent disk protection.

Importer: one foreground Python process, no children, network, model, retry or
GUI;≤2,000 records/180s,≤2MiB durable compact intents,32MiB namespace cap. Each
owner append is a bounded transaction, exact operations reconcile prior commits.
Legacy private or unspecified visibility stays private, explicit shared remains
shared, original IDs are preserved, tombstones remain unreadable. Imported source
is data, never execution authority. Temporary write/canon grants were revoked
after complete readback; live runtime has read-only Avatar binding and separate
exact-Red capture grant. Live capture refuses unassigned/fixture namespaces.

Native Pi development boundary (not yet deployed): installed Pi0.80.2 SDK runs
inside the existing supervisor. No fork/spawn or built-in shell/fs/delegation
capabilities, packages, extensions or inherited provider credentials. Exact
loopback OpenAI-compatible profile only; same native SDK loop/checkpoint. One
session,4 turns,8 tool calls,100 captured terminal events,16KiB result artifact,
1,024-token output bound,60s execution timeout plus cooperative SDK abort.
Current developer fixtures exercise a loopback protocol server, no model calls.
Three serial native lifecycle units forecast<15s;32MiB scratch aggregate. Existing
local model evidence ranges0.8–12.7s for3-turn probes; production lease remains
60s and must be revised if actual context timing cannot fit. No deadline from user.
SDK creates no background workers in the disabled-resource configuration. A failed
abort stays an unresolved lifecycle issue; never report quiescence merely from
sending cancellation. Tests await the promise and close the exact listener.

Durable input intent precedes session creation. Native checkpoints retained per
run, file effects fsynced before durable receipt, result fsynced/renamed before
host completion. Stable run/input digest returns original completed result;
existing intent without result holds outcome-unknown, never blindly redispatches.
Current host authority rechecked before model request, each tool, and presentation.
Tool path fixed to owned result.txt with no-follow/exclusive creation; no arbitrary
path/shell. File tools remain synthetic-context-only until tool-envelope tokenizer
qualification. Interrupted partial output/checkpoints remain evidence, not accepted
completion. Accepted results have zero intended replay; in-flight loss at most one
bounded response/60s, immutable native evidence retained where already written.
No independent disk protection claim. Private operational budget includes these
native checkpoints and controls; production shared reservation is still open.

Native worker extension (source-built 2026-11-23): same supervisor and Pi SDK;
no new service, GUI, shell or plugin. One worker uses up to4 model turns and8
fixed tool calls. Its assigned read_source is an exact host-pinned file≤16KiB;
write_result publishes one≤16KiB result.txt by exclusive hard link only after
fsync of its bounded staging inode and durable effect intent. Metadata publication
is atomic; no overwrite, partial final file or implicit interrupted-effect replay.
Staging and final names share one inode; successful scratch links are removed,
interrupted evidence retained within the existing32MiB attempt reservation.
read_result/readback verify that same artifact. No arbitrary user/model path enters a tool. Current
execution lease120s, no automatic retry; SDK cancellation is cooperative and a
real backend hard-kill boundary remains unqualified. Two actual Pi process
SIGKILL cases use synthetic transport and prove atomic artifact retention only.
UI Inspect interrupted work, API/CLI native-reconcile {request_id,turn_id} inspect
up to8current-attempt effect intents under current owner/shared watermarks.
Exact retries append one metadata observation, bodies are read from the retained
artifact; integrity mismatch refuses. No receipt is invented, no tool/model
replays, no reservation releases, completion or backend quiescence is inferred.
Missing/legacy intents mean absent evidence, not proof of absent effects.
Unknown native checkpoint/tool reconciliation and safe resume remain open. Whole-task qualification is one bounded
run, not the release benchmark matrix. Foreground permission/head is checked at
each request/effect/presentation; queued work waits for owner API read boundaries.

Every native tool request is measured with the exact profile tokenizer/template
before transport. OpenAI JSON argument strings are decoded only for the template;
the original request digest is retained. The actual runtime token-count parity
still needs live qualification. Context/compiler->one lazy resident Python process,
15s per request+750ms termination escalation, no recursion or retries. Native calls
are sequential; the idle tokenizer can coexist with one owner-read child. No new descendants
were observed after the41-test suite and affected controller qualification.

The separate qwen27-worker-64k profile retains the same installed Qwen4bit
artifacts and requests65,536 context/49,152 prepared budget/1,024 output reserve;
configured generation512. No fast-profile budget changed. Complete14-document
Hapa procedure pack174,859bytes plus live Red mandatory memory measured48,864
input tokens; preparing context does not qualify execution. LM Studio estimated
20.97GiB total RAM with LOW confidence. A single local qualification may load
that existing model at parallel1/idleTTL900s; no weights/download/cache copy.

Effective input capture is bounded524,288bytes, split into≤11 canonical JSON
chunks with a manifest only after all chunks. The run's native wire base and
request tails are captured separately, preserving actual input and tool envelopes.
Private context qualification output≤512KiB, operational context/checkpoints
remain inside the existing256MiB shared ceiling; same20GiB task/16GiB recovery
generation is reused. No new full backup. Fixture source/SDK tests passed; human
acceptance, model benchmarks, hard-kill/resume/steer and independent protection
remain separate and open.

Superseding worker lease/config evidence: the first120s attempt ended at80.4%
prefill without effects; retain it. Worker-only900s now covers the measured
650–850s conservative four-cold-request forecast, with same4turns/8tools/512tokens;
ordinary conversation remains60s. SDK stopped does not prove backend quiescence:
LM Studio finishes current prefill after client disconnect. Its exact profile
was observed idle/queued0 before replacement; no unrelated model was unloaded.

The2,089-byte adapted virtual definition at profiles/qwen27-worker-model.yaml
is installed at ~/.lmstudio/hub/models/hapa/qwen27-worker/model.yaml. It points
to unchanged upstream4bit weights. No original model/template/default was edited,
no download or weight copy. Its enableThinking/preserveThinking defaults are false;
reasoningEffort is medium. Model registry records exact definition SHA256.
Actual SDK-render/server canary qualifies that setting only; full task remains
pending. Tokenization normalizes only the measured LM Studio strict:false removal, tool-schema key ordering
and OpenAI JSON arguments, retaining the original wire digest. At most3native
steering controls share the same4turn/8tool/runtime budget; no new lease/retry.


Native admission reservations (source-built2026-11-23): each new conversation or
file-task attempt transactionally reserves32MiB and160event slots in the existing
journal. All admissions/control paths count other active reservations as occupied;
context/native capture consumes its own persisted allocation before writing.
The allocation covers bounded wire/context chunks, up to100native events,
checkpoint/effect/control overhead and SQLite/WAL amplification. Used physical
bytes remain counted after release. Completion or queued cancellation releases
only unused reservation; interrupted unknown runs retain allocation for explicit
reconciliation. Limits never grow automatically. Snapshot/UI report actual and
reserved bytes separately. Two journal connections plus restart tests verify
shared pressure, persistent consumption and conflict behavior. This is a native
admission implementation, not independent backup, eviction or full external
producer confinement; those release outcomes remain open.


Credential boundary: finite pattern refusal before task admission and required
context transport; owner sources remain unchanged. Native SDK responses retain
one bounded final message and reject observed payloads over64KiB or recognized
credentials before persistence/tool execution. Detection aborts the same SDK
transport once, then awaits its terminal state. No extra model call, child,
background process or retry is created. Available token usage and exclusion kind
survive; raw excluded content and partial token deltas are not forwarded to Pi.
Secret detection is explicitly incomplete for arbitrary unlabelled values. This
does not replace access controls, independent restore or the open hard-kill gate.

Shared retrieval remains on the existing owner transport: one owned context plus
at most two explicitly selected shared contexts, serial child commands, maximum
one child at a time, each with the existing15s/750ms termination controls. Native
authority checks revisit at most those three namespace heads; no recursive
retrieval, fleet launch, background service or grant expansion. Each owner reply
retains the existing512KiB transport cap; combined compiler input remains1MiB
and existing exact-token limits still apply. Namespace and record pages are20
by default and at most50 per owner call; subsequent pages require an explicit
request. Source bodies are not copied into inspection events. Compiled native
input uses the existing reserved capture allocation; no media/owner backup copies.


Independent optimizer stage engine (2026-11-23): no new child process, timer,
GUI window, model service or scheduled job. One explicit API step owns one host
call; the default host is absent and fails closed. Internal host composition is
not a user-supplied executable module or HTTP grading endpoint. Cheap review is
20s, stronger review300s, evaluation unit30s. An AbortSignal fences application
of results at timeout/foreground demand/Stop; an ignoring host remains held and
occupies the one reviewer slot until settlement. Unknown settlement is never
replayed, and its persisted reservation survives restart. Backend quiescence is
not inferred from abort. Qualified native host lifecycle/accounting remains open.

Each job reserves128MiB and1024event slots against the same256MiB operational
ceiling, with at most2candidates and350cases per candidate across offline/shadow/
acceptance. Each persisted step consumes128KiB allowance plus8KiB per observation;
source packet≤16KiB, reviewer output≤24KiB, job≤48KiB, observation≤8KiB. No corpus,
model, media or owner snapshot is copied. Completed unit receipts are durable
with the cursor/event in one transaction; interrupted units hold, preserving
accepted prior units and consumed capacity. One frozen cohort is reused; no
automatic retry/reset. Canary task identity and exact evaluated configuration
are deduplicated. No-canary-progress expires after24h when observed; the shipped
server starts no observer or background optimizer. A qualified host must wire
actual independent settled-task receipts before enabling this path.

Synthetic stage tests run in-process, no network/model/children, finite≤210steps
per scenario, bounded32MiB scratch. They use controlled time explicitly, not an
elapsed-hour claim. Actual tokenizer selection proof reuses the existing single
resident Python tokenizer transport. Whole coherent suite forecast<40s based on
previous27s suite. Production F06 workload forecast and cohorts remain unqualified.

Resident tokenizer preparation: one compiler owns one lazy child, depth1, executing
the pinned Python `-I -B scripts/pack-context.py --serve` with shell/detach disabled,
PATH/LANG/role allowlist and numerical-library thread caps1. It never loads weights,
downloads, starts children, writes cache files or opens windows. JSONL requests
are serial with monotonic IDs; input/result each≤1MiB, frame≤1MiB+512B and lifetime
diagnostics≤64KiB. Source entrypoint and all three tokenizer artifacts are rehashed
per request. One cache slot evicts before profile replacement. Artifact bytes≤32MiB;
sampled peak-RSS guard768MiB is checked around loading/packing, not an OS hard cap.
The existing model processes are unchanged. One idle compiler may coexist with one
finite owner child; their aggregate RAM is not independently measured. Transport
failure, changed source or resource excess holds the compiler without auto-respawn.
Close sends SIGTERM, escalates after750ms and waits at most3s for exact child exit.
There is no idle timer/restart loop. Cold/resident/held state is exposed in capabilities.

This cache retains no accepted task result: durable conversation/context receipts
remain in the existing journal. Interrupted preparation has≤15s recompute exposure;
unknown native effects still hold. Source-only development worktree≤8MiB, evidence
and test scratch≤32MiB, no runtime/corpus/weight copy. Full-pack paired comparison
uses one retained candidate child plus at most one prior one-shot baseline child
(two baseline launches total); baseline RSS is unknown. Exact message/token/skill
digests matched both profiles. Candidate peakRSS618070016B; Nano resident159ms
versus1312ms old one-shot, Qwen resident1015ms versus2130ms. These single observations
are offline preparation evidence, not F01 or whole-response measurements. Lifecycle
and source-mutation/failure tests prove observed child exit and no replacement loop.

Native evaluation callback: tools-disabled installedPi, exact profile/current Red
owner/context, host-only frozen boundary and explicit foreground authorization.
The callback receives request/source references/settings; it never receives an
expected answer or oracle. Complete input/native I/O and available usage are
captured under the supplied reservation. Each call has a durable stable intent;
completed calls are reused only under current authority, while failed/interrupted
calls hold through repeated recovery without model replay. Default14s call lease
includes preparation with250ms dispatch reserve; one model request,24capture
events,128KiB compiled context and16KiB output maximum. SDK cancellation still
does not prove backend preemption. No automatic host, schedule or endpoint is
enabled. Future host revision must pin binding/output limits as well as profile.

The finite actual qualification retained two Mini calls in the existing source
worktree's`work/native-evaluation-qualification` operational evidence root, with
16MiB reservation/32MiB aggregate ceiling including SQLite/WAL/checkpoints. This
is not a canonical memory store or another server. One tokenizer plus at most one
serial owner child; no model loading, writes/tools, paid calls or auto-retry. Both
JSON identity answers independently passed;7492input/21output tokens each. The
8119ms/5501ms observations used identical token totals and different warm state,
so they prove no candidate improvement. The actual run checked foreground idle
at admission; the subsequently required per-boundary host callback is covered by
tests, not a new live preemption claim.87tests passed20.390s,0skips.
16events/138944source bytes committed once to canonical Red capture, exact full
readback verified, head249→265; no Overwind or independent-backup claim. Probe
reservation released after commitment. Native evidence remains retained.

Optimizer policyv2 now source-builds storage settlement at quiescent unit
boundaries.128MiB remains the peak additional root-growth allowance;1024slots
cover pending sources. All root growth/events since admission, including other
producers, count conservatively. Immutable source/history remain retained.
Only existing capture acknowledgments free pending slots. Physical high-water
growth plus64KiB checkpoint overhead replaces conservative pre-write estimates;
shared256MiB/10000pending ceilings remain checked. Durable checkpoint keys make
repeated settlement read-only; intent/unknown/interrupted units cannot refund.
Lifetime reservation debit counters, model usage and attempts remain separate
and never reset. Existing unmetered jobs retain prior semantics; policy digest
changes require host requalification. No host, capture loop or schedule enabled.
92tests passed22.652s,0skips. Synthetic80units/1600retained events cross the initial
event allocation with simulated acknowledgment and two restarts; unknown holds,
pending exhaustion and concurrent physical overflow refuse. This is accounting
qualification, not a real full-cohort run. Full F06 host/corpus/forecast remain
absent; include canonical owner's32MiB namespace allowance, ordinary canary
traffic, receipts and full retained evidence before admitting the workload.


Procedure manifest refresh: each new skill mount/inventory reads the existing
private≤32KiB manifest. An explicit host re-pin can replace its validated hashes
without restarting the supervisor; an ordinary source edit still refuses. The
Avatar binding cannot change in-place. Active compiled contexts retain their
original full documents/digests; a resumed task still requires unchanged context.
This adds no child, timer, automatic pinning, grant or file mutation at runtime.

## Bounded optimizer controller

The supervisor's existing150ms timer calls one controller tick, rate-limited to
once per second. There is no second timer, child, GUI launch, nested worker,
implicit model load or retry. Host composition must supply both a qualified
`optimizerHost` and explicit `optimizerSchedule` to enable it; the shipped CLI
launch has neither. API callers and reviewer output cannot enable scheduling.
The initial configured scan reads at most64 existing journal events per tick;
source event IDs/cursor are durable, with no source-body copies. Up to4096 compact
signal references fit within the existing256MiB shared runtime cap. The scan
reserves256KiB per mutation batch for SQLite/WAL/control amplification; reaching
capacity holds the controller, preserving foreground state and old evidence.
No new owner backup or media payload is created.

Actual user admission/steering/resume events count only when their text is more
than an acknowledgment/status keep-alive. This is a conservative lexical rule,
not a qualified semantic classifier. Three new substantive events or two minutes
idle since the latest event coalesce one cheap review; per-Avatar debounce is one
minute. Significant failed/unknown task settlement can qualify a stronger review.
One stronger attempt globally per configured calendar day requires an explicit
IANA time zone/off-peak window and five new substantive events or one failure.
The host must separately qualify that stronger reviewer. Failed attempts consume
their watermark/day; optimizer output never contributes an automatic trigger.
The two latest bounded source-linked experiment trajectories accompany a stronger
review; oversized complete input refuses rather than silently truncating.

One job owns global optimizer capacity. Durable controller intent precedes stage
admission; recovery reconciles the exact request ID with an already committed
job, otherwise holds without replay. Each review/evaluation unit writes intent,
lease and accounting before dispatch. Settled failures remain counted; absent
usage stays unknown-reserved, never zero. Interrupted/unsettled calls retain an
unknown duty hold with no time-based expiration. Provider-token cost and accepted
useful-task amortization remain unknown until an actual host supplies independent
complete accounting; one host unit can contain calls whose detail the host must
expose. These records alone do not qualify M20/T28.

While foreground work waits, no optimizer unit starts and the active unit gets
cooperative cancellation. For the minute after foreground activity, conservative
wall occupancy limits review leases to the remaining6seconds of a rolling minute;
unknown settlement blocks new units even after restart. This bounds admission,
not proof of native GPU preemption or backend quiescence. Off-peak cheap/stronger
leases retain20/300second caps; evaluation units remain30seconds. Completed units
retain exact receipts and are not repeated. Unexpected controller faults latch
in the existing journal instead of retrying each timer tick. Stop/close aborts
the owned unit and prevents more admission. Default-disabled lifecycle plus
synthetic scheduling/accounting tests are distinct from live F03/F06/T31.

## Native proposal reviewer boundary

`NativeOptimizerReviewer` composes the installed Pi0.80.2 adapter and exact
owner/tokenizer context for a tools-disabled local proposal. Host profile identity,
loopback endpoint, current owner policy/watermark, signal and20/300second lease
remain mandatory. Owner access and tokenizer work use their existing finite
process paths; Pi adds no child, shell, tool, extension or new timer service.
Complete compiled input and native responses use the caller's existing reserved
capture route. The adapter does not create an evaluator, qualify a reviewer,
start inference on construction, or enable the production optimizer host.

Parsing admits only bounded settings diffs and exact supplied source references;
model-supplied scores/oracles and unchanged settings refuse. Explicit empty
candidates are a counted reviewer abstention, settling a stage as rejected rather
than creating a fabricated improvement. Native failed-call usage is captured
before parsing; unreported usage remains unknown. Required owner context stays
complete, and changed authority fences proposal presentation.

Earlier Nano/Mini transport probes remain in local-reviewer-*-probe.json; their
single outputs did not qualify reviewer quality. Later actual development trials
and all costs are retained in reviewer-structured-summary.json. Final constrained
cohort passed6/6format/settings contracts but4/6behavior checks; mandatory-overflow
and unmeasured-evidence reasoning still failed. No production host is enabled.

For the oMLX reviewer, NativePi now sends a host-owned bounded structured_outputs
JSON schema, not the best-effort response_format fallback. Closed fields, source
ID enums and full non-noop context settings are constrained; strict parsing still
applies. Other backends retain their separately unqualified proposal transport.
Installed optional xgrammar0.2.8/tvm-ffi0.1.11 pins and dependency evidence are in
profiles/omlx-grammar-lock.json. No models, PyTorch or existing packages changed;
only idle Mini was refreshed in its existing service. Diagnostic roots share32MiB;
package preparation128MiB remains within20GiB whole task. Canonical32MiB and
production optimizer caps are unchanged. 118tests and8actual grammar checks pass;
reviewer quality, F06, full resource admission and amortization remain open.

## Frozen independent evaluation

`FrozenOptimizerEvaluator` admits a private bounded1MiB corpus only with exact
corpus and evaluator-code SHA256 pins. Its objective is predeclared paired
end-to-end wall time. At least200offline cases, disjoint proposal/shadow/acceptance/
canary families, at least50canary cases, and at least five independent families
per evaluated split are required. Offline+shadow+acceptance are capped at350;
the complete corpus is capped at1000cases. No actual release corpus or production
model-task callback has been installed yet; generated test data is fixture proof.

Only case request/source references and the approved settings reach the model
callback. Independent expected JSON, protected/excluded record lists and forbidden
output checks remain inside the frozen evaluator. Mandatory context, policy,
grants, profile and source watermark digests must match for both paired calls.
Each native call must supply distinct receipts, known input/output usage and
completed-response evidence. Unknown usage/quiescence holds rather than becoming
free work. The host callback still owns complete actual I/O capture and may not
substitute model-written scores or measured spans.

Case order is deterministically counterbalanced. Actual callback wall time includes
context preparation and model work; the small independent grading step is separate.
The existing journal persists pair intent, each lane's result and final receipt.
Completed pairs reuse their exact original results; a pending uncertain native
call holds across repeated restarts without replaying either lane. Each mutation
charges the supplied reservation/shared runtime cap (32KiB ordinary,64KiB result);
there are no new children, timers, model starts, source-body mirrors or databases.
This module does not enable a full benchmark or bypass its aggregate admission.
Before live scale, the concrete host must reserve complete model-I/O and evaluation
capture for its entire selected cohort, including first use and failed calls.

M22's objective is now median cost reduction, not mean relative gain. Offline,
shadow, acceptance and canary gates use a deterministic2000-resample paired
whole-family bootstrap of `1 - median(candidate) / median(baseline)`, requiring
≥10%median improvement, a positive95%interval lower bound, preserved accepted-task
rate and all invariants. All-incorrect paired results cannot qualify. Live hosts
must bind case/family IDs and frozen canary cases; repeated canary case receipts
cannot inflate evidence. Synthetic stage fixtures retain their explicit status.
A single slower cost observation is not an aggregate regression: invariant or
quality failures fence immediately; independently significant median cost
regression rolls back, while insufficient improvement holds unpromoted.
This fixes an acceptance-calculation mismatch; it is not evidence of an actual
improvement. Overall optimizer/cache/first-use amortization remains a separate gate.

Assigned native source admission now checks the exact configured digest and
16KiB file bound before creating a new turn or dispatching a model. An identical
request retry still returns its original receipt. This fixed an actual latent
failure when the README exceeded the source limit; the concise overview is now
16102bytes. The file tool rechecks source identity again when reading. Procedure
mount bounds and native assigned-source bounds are separate contracts.


Native host composition (source-built, not deployed): `createNativeOptimizerHost`
connects NativeOptimizerReviewer, FrozenOptimizerEvaluator and NativeEvaluationRunner
in the existing Runtime. Required binding: exact mount/local profiles, pinned
private corpus, host reviewer qualification digest and committed ordinary source
IDs listed in its proposal partition. Held-out oracles never enter model input.
A supervisor-only factory supplies the owning journal/owner/compiler; public
HTTP callers still cannot supply hosts, scores or candidates. No environment
binding, production corpus or automatic schedule is enabled by this module.

Admission/steps/controller/selection refresh owner policy and watermark; optional
selection pins both to actual compiled context. Native unknown response settlement
retains allocation across repeated recovery even after promise rejection. Successful
call reuse, attempts and cost receipts remain unchanged. Factory failure closes
owned resources; an unconfirmed cleanup keeps its lock.99final runtime tests
passed with0skips; tests use synthetic model/owner transport and disposable state.
The earlier actual Mini pair remains the live transport evidence, not a newly
qualified host/corpus. Native frozen test traffic is now source-built: one
`optimizer-step` executes the next canary case. Deterministic10% sampled tasks
run paired candidate/baseline calls; ordinary tasks incur one baseline call.
Host receipts must match retained evaluator output, configuration and frozen
case. Minimum native lease:20s review,29s pair,15s ordinary; shorter controller
windows park before intent. Pacing distributes frozen cases across at least1h;
insufficient predetermined samples hold without rerolling. Source/cursor/account
commit together, unknown calls retain reservations, and async step admission is
serialized. No new process/timer/retry path, quota change or automatic enablement.
Existing128MiB/1024pending-event job and256MiB root caps apply. Model/context
source capture uses the existing bounded native runner; full-workload forecast
and canonical drain remain necessary before scale. Ordinary user selection stays
unchanged during this controlled test; promotion still requires all independent
gates. UI/API cannot choose cases, lanes or grades. Stronger linked review,
production corpus/qualification and total amortized accounting remain open.

Post-match review retention uses the separately granted [game memory adapter](GAME_MEMORY.md). It commits canonical sources before generated-proposal memory, with2MiB/4event reservations inside the existing aggregate cap. No automatic canon promotion or scheduler is enabled.

Native model transport, game requests and CLI redirects are bounded as described
in [native execution boundaries](NATIVE_EXECUTION.md).

Versioned recovery and explicit lease-backed shutdown: [STATE_RECOVERY.md](STATE_RECOVERY.md).

Bounded diagnostic export: [DIAGNOSTICS.md](DIAGNOSTICS.md).
