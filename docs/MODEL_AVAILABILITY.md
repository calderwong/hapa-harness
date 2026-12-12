# Local model availability

Use **Check local models** in the existing Harness UI, or the same application
contract from CLI/API:

```sh
node src/cli.mjs model-status '{"refresh":true}'
```

`POST /v1/harness/model-status {"refresh":true}` explicitly reads the configured
loopback owners. Omit `refresh` to inspect the last observation without network or child
activity. Authentication and same-origin browser rules are the same as other
Harness operations. There is no caller-controlled endpoint, credential or model
load action. This is a partial R43 observability implementation, not R27 residency
and foreground-capacity qualification or an F01/F02/F03 result.

States distinguish loaded, loading, not loaded, not listed and unknown. Unknown
or failed observations never become zero resource usage or an unloaded model.
Every observation has a timestamp and becomes stale after10seconds. Concurrent
refresh requests share one read; refreshes within that interval reuse it. The UI's
existing refresh only renders the retained observation; it does not probe models.
An observation may change immediately and does not authorize dispatch or promise
capacity. Routing continues to use its explicitly configured local profile.

Owner contracts:

- The existing Nano runtime's `/health` exposes its exact served ID, loaded flag,
  accelerator availability, process peak device allocation and retained prompt
  cache bytes. Peak allocation is not present model RAM; cached bytes do not prove
  this request's exact prefix will hit. Its live context limit and queue remain
  unknown because this contract does not expose them.
- Existing oMLX `/v1/models/status` supplies exact model residency, actual model
  allocation and configured context limit. `/api/status` supplies backend-wide
  active/waiting counts. These queue counts are not per-model or guaranteed idle
  GPU capacity; allocation excludes other processes and total system pressure.
- [LM Studio's model inventory](https://lmstudio.ai/docs/developer/rest/list)
  exposes loaded instance IDs and their context configuration. Match the exact
  configured served ID, and the pinned virtual model key when present. Downloaded
  or listed models are not loaded instances. Model file size is not resident RAM.

Insufficient loaded context is reported separately from residency. Latency
qualification and foreground capacity remain explicitly unqualified.
No model loading/unloading, inference, warming, backend settings change, credential
lookup, owner write or automatic retry occurs. A failed endpoint preserves a
bounded error code; arbitrary diagnostics and unrelated model paths are omitted.

Implementation lifecycle: one in-process adapter and the bounded native query below; no windows or extra services.
At most8configured profiles; identical URLs share one request per refresh. Requests
run serially, each with1.5s deadline, redirects disabled,64KiB response cap and8s
whole-refresh deadline. Close aborts the owned fetch and awaits completion. The
last snapshot is volatile; no DB, raw response archive, cache file or model copy
is created. Worst-case response cache≤16×64KiB plus bounded summaries; ordinary
configured deployment uses4GETs across3owners. No persistent storage quota changes.

Actual read-only qualification: Nano/Mini loaded; both Qwen profiles share one
unloaded instance. Mini reported18,896,100,240model allocation bytes and0active/
0waiting backend requests at that observation. Nano reported3,688,549,642peak
device bytes. These are distinct metrics and must not be summed as current RAM.
See `evidence/model-status-live.json` for the exact observation and source profile
digests. Unit tests cover unavailable/malformed/oversized responses, source-key
mismatch, shared requests, stale observations, close and forbidden origins.

## Host memory pressure

The same explicit check reads the macOS kernel pressure level, separately from
process RSS and model allocation. UI/API/CLI expose normal, warning, critical or
unknown, raw dispatch code, observation time, age and ten-second staleness.
Diagnostics export the last safe metadata projection without initiating a probe.
No query runs on startup or periodic UI refresh. Unsupported OS, denied access,
malformed output, timeout and unmapped codes stay unknown. This is an observation,
not a capacity guarantee or authorization to load/unload a model.

Upstream mapping: Apple's [XNU sysctl getter and conversion](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/kern/kern_memorystatus_notify.c) returns dispatch flags rather than the internal VM enum.
Apple's installed macOS SDK dispatch/source.h defines normal=1, warning=2,
critical=4. Raw codes outside this mapping are retained as unmapped, never normal.

Process gate: ModelStatus owns MemoryPressure, which spawns exactly one
/usr/sbin/sysctl with fixed argv [-n,kern.memorystatus_vm_pressure_level], depth1,
shell/detach false and only LC_ALL=C plus a process-role marker in its environment.
No inherited Node flags, loader environment, subprocess fan-out, GUI, watcher,
retry or stress allocation. One-second query deadline,4096bytes combined stdout/
stderr maximum, SIGTERM then250ms SIGKILL, another1000ms cleanup reserve. Results
wait for close; unconfirmed cleanup reports unknown and retains the child handle,
blocking further probes until close. Shutdown cancels that same owned query.
Concurrent refreshes coalesce; the pressure read precedes bounded HTTP reads
within the existing8s total lease. The ephemeral observation may be lost on
restart; the next explicit check is new current-state work, not replay of costly
accepted inference. No persistent query archive or copied corpus.

This addition uses less than16KiB transient query/control memory; code, targeted
checks and receipts stay under1MiB within the existing whole-task20GiB ceiling.
Live state/recovery allocations and model/capture quotas are unchanged. One
file-based actual read verifies native child exit, with deterministic cancellation,
force-kill and unavailable fixtures before deployment.

## Before sending a message

**Preview route** evaluates the draft with the chat router and the last
matching local reading. It sends the draft only to the private supervisor.
Editing it or switching profiles clears the preview. The CLI operation is
`route-preview` with `text` and `profile_id` in a private input file. This
shows the configured context and output limits. After ten seconds the
observation expires. Token use, latency and money remain unknown. Preview
does not mount an Avatar, load a model or reserve a turn.

**Provider allowance** is a separate fictional example under local models.
Choose Orbit or Tide, then **Take sample**. Each has its own UTC reset and
units. The CLI operation `provider-allowance` accepts `provider_id`
(`demo-orbit` or `demo-tide`) and the sample's `observed_at` in epoch
milliseconds. A missing timestamp gives an unknown reading. Switching never
renews a sample. Expiry drops the displayed balance, including at a window
boundary. There is no account query or dispatch permission.

## Inspect a private encounter

Choose a saved chat or file turn in **Encounter trace**. **Inspect trace**
reads one snapshot. **Mark moment** records the operator's click at host
receipt time. If delivery is uncertain, retry in the same tab to reuse the
request ID. Inspect after reloading before making another mark.

The authenticated POST routes and CLI use the same operations.

- `encounter-trace` accepts `turn_id`. The CLI form is
  `node src/cli.mjs encounter-trace --file "$TRACE_REQUEST"`.
- `encounter-mark` also requires a unique `request_id`. Retries with the
  same ID and turn return the current trace without a second mark. Up to
  eight private marks per turn use ordinary journal capacity. A mark has
  no note field, outbox entry, inference cost or effect on the recorded
  latency of a completed turn.

The projection reads at most the latest 512 journal slots and returns up
to 128 recognized events for the exact turn and run. Older stages may be
absent. The original journal remains intact. Sequence gives ordering.
Clock differences use host observation time. Dispatch to transport completion
includes the local client path. This does not measure first audible speech.
Token counts distinguish prepared input from provider-reported output.
Source and context digests identify the prepared revision without returning
record content. Missing audio counters, unreported usage and incomplete spans
remain unknown. The declared profile is not a live model attestation.
Disposable owner runs are labeled fixture. Legacy turns without source pins
remain unknown. No timer, model probe or audio callback collects this trace.

## Inkling Mini preparation

The optional `context_only` entry for `inkling-2-mini-4bit` pins three
tokenizer files. An operator can bind its artifact directory for private
`compile-context` inspection without adding a native execution profile.
Keep the existing game provider separate. The provisional offline limits
are 8,192 tokens in total, 6,144 for context, 1,024 for user input and
512 for output. They do not attest a backend capacity.

For plain text the Mini template needs explicit effort `none` plus the
two-token visible model opening used by the local MLX game adapter.
Both the context packer and wire measurement enforce that overhead.
To reproduce with a private, isolated context configuration, set
`HAPA_MINI_TEST_CONFIG` and run `node --test test/inkling-context.test.mjs`.
The installed tokenizer counted 66 tokens for the small fixture and 360
for the mandatory-memory example on both preparation and wire measurement.
No inference was required. Native transport, exact serving token parity,
structured replies, license, cancellation, simultaneous residency and
latency remain unqualified.

### Compare and export

Open **Compare recent turns** and choose **Jump to latest**. Each bar uses
the same elapsed-time scale. Filter by host, Avatar, profile or a human
marker. Expand a row for context and source references. Prepared tokens,
backend cache reads and reported outputs have separate meanings. A missing
provider report remains unknown. No per-model accelerator load is inferred.

**Pause display** keeps that reading, including during a pending refresh.
It leaves the journal and Stop controls alone. **Download full private
window** saves the displayed snapshot including rows hidden by filters.
Keep it on the private host. Its pseudonymous identifiers and revision
digests are linkable. Choose **Follow 20 changes** for up to 20 additional readings as the
existing visible session observes new journal sequences. There is no extra
timer. Pause, closing the panel or a failed read ends following. Expand
**Stages and markers** for the sequence and gaps around a flagged moment.
An observed gap alone does not establish its cause.

The CLI operation `encounter-window` and authenticated POST
`/v1/harness/encounter-window` use an empty object for latest. Pass
`{"through":123}` with an observed journal sequence to reproduce a window
in the same journal under the same build and registry. The exclusive
`after` cursor is the next older window's inclusive `through`. A window
covers up to 512 slots, 32 most recently active turns and 128 recognized
events per turn. Partial windows can omit whole turns. This is a bounded
diagnostic sample. It cannot establish exhaustive history. Paused readings
remain local in page memory. No device telemetry or automatic sampling
starts on opening the view.
