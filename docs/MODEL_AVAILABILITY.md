# Local model availability

Use **Check local models** in the existing Harness UI, or the same application
contract from CLI/API:

```sh
node src/cli.mjs model-status '{"refresh":true}'
```

`POST /v1/harness/model-status {"refresh":true}` explicitly reads the configured
loopback owners. Omit `refresh` to inspect the last observation without network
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
qualification and system memory pressure remain explicitly unqualified/unknown.
No model loading/unloading, inference, warming, backend settings change, credential
lookup, owner write or automatic retry occurs. A failed endpoint preserves a
bounded error code; arbitrary diagnostics and unrelated model paths are omitted.

Implementation lifecycle: one in-process adapter, no children/windows/services.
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
