# Diagnostic export

In **Work & evidence → Diagnostic report**, choose **Prepare diagnostics**, inspect
the counts and build/report digests, then **Download JSON**. The report is prepared
on demand; no model, owner probe, background export or server-side file is created.
The browser keeps at most one prepared report and releases it on replacement or
page exit. Loading, failure and ready states remain visible.

The same authenticated application operation is available through:

```sh
node src/cli.mjs diagnostics > /your/reviewed/path/hapa-harness-diagnostics.json
```

API: `GET /v1/harness/diagnostics`. No caller path, raw-content option or arbitrary
field selection is accepted. Recovery-only servers can export the same metadata.
Keep or share the resulting file deliberately; no upload occurs automatically.

The bundle includes the startup source and UI manifests, their exact SHA256
fingerprints, Node/SQLite/V8/uv versions, process memory, queue and sync counts,
recent execution build/context/policy/model-revision digests, configured model
binding references, last saved residency observations, worker state, and optimizer
configuration/status. Per-kind rows and recent events are capped at100; total and
omitted counts are explicit. The pretty-printed JSON is bounded to256KiB.

All data rows are an explicit metadata projection. Message/model/tool bodies,
memories, persona, artifact/checkpoint contents, private bindings, endpoints,
credentials, absolute local paths, hostnames and user names are excluded. IDs
and failure reasons are SHA256 references for correlation with local evidence.
This avoids relying on a credential regex to redact arbitrary private prose.
The report still contains operational metadata and is not an anonymous dataset.

`digest` is SHA256 of canonical JSON for `payload` using the shared Harness
canonicalizer. A report is reproducible as a versioned artifact; live observations
such as timestamps, RSS and queue depth naturally differ across exports. Source
hashes are host observations, not signed-build attestations. Historical rows keep
their recorded build references instead of being relabeled with the current build.

Missing observations remain null/unknown. Model status is not refreshed by export;
its age and stale flag are retained. RSS is not system memory pressure. The last explicit macOS kernel pressure
observation is included separately, with its own timestamp and stale/unknown state. The maximum observed canonical sequence across local streams
is not proof of contiguous commitment or Overwind acknowledgment. This export does
not qualify model latency, native containment, full capture or release acceptance.
