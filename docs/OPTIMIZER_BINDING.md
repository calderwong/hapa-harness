# Explicit native optimizer binding

The supervisor accepts `HAPA_HARNESS_OPTIMIZER_CONFIG` (or `optimizerConfig` in
`startServer`) to connect an existing qualified reviewer, frozen workload and
committed ordinary evidence. This does not enable scheduling, start inference,
raise storage limits or certify a measured improvement. UI/API/CLI use the same
host and durable jobs. The UI uses the host's frozen mount and review tier.

The binding is an absolute-path, same-user private JSON file (mode0600, ≤8KiB):

```json
{
  "schema": "hapa.optimizer-native-binding/v1",
  "mount_id": "EXISTING_MOUNT_ID",
  "reviewer_profile_id": "qwen27-worker-64k",
  "reviewer_tier": "stronger",
  "evaluation_profile_id": "raon-mini",
  "corpus_path": "/absolute/path/to/frozen-corpus-or-binding.json",
  "corpus_digest": "PINNED_UTF8_DIGEST",
  "qualification_path": "/absolute/path/to/reviewer-readiness.json",
  "qualification_digest": "PINNED_DOCUMENT_DIGEST",
  "evidence_ids": ["EXISTING_COMMITTED_ORDINARY_EVENT_ID"]
}
```

Profiles must already exist in the native configuration. Qualification must match
the exact reviewer implementation/profile/tier and committed source evidence.
The native host independently checks current owner policy, mandatory records,
frozen workload boundaries and acknowledged ordinary events. Caller-supplied
scores, schedules, grants and profile substitutions are not binding fields.

A stronger reviewer requires the existing300s lease; it cannot silently enter
the cheap20s path. Explicit start/step owns the same owner/context boundary as
other reads. Status/Stop stay available; foreground chat admission cancels review
and waits for the existing optimizer lifecycle before dispatch. Shared-backend
quiescence is not inferred from client cancellation.

## Reusing a workload after owner growth

`hapa.optimizer-corpus-binding/v1` references one existing private corpus by exact
path/digest, with `frozen_at`, `boundary` and `source_validation_digest`. Only its
source watermark may differ; profile, policy, grants and mandatory-context hashes
must remain unchanged. Cases/oracles cannot be overridden or recursively bound.
Both files are rechecked before each evaluation, and the new binding has its own
dataset identity. Old results are not relabeled or reused as a new cohort.

The current preparation checked all489 original source records through the
Second Brain owner's read-policy API. All digests match. Its911-byte binding
references the existing771641-byte workload; no corpus payload was copied.
This is source alignment, not the fresh independent cohort needed for the second
linked optimizer improvement.

Before an actual run, use `optimizer-status` to confirm the configured admission
and disabled controller. Then explicitly start with that mount/target/review_kind,
and advance one bounded unit through `optimizer-step`. Full release cohorts still
require their pending resource allocation. No automatic retry or scheduler is
implied by this binding. Current deployment/evidence are in BUILD_STATE.md.

## Packet placement and observed live result

The reviewer passes its complete bounded packet as mandatory `review_packet`
source data. Only the unchanged review instruction occupies the user message.
This preserves the profile's user-message limit and counts the evidence against
the existing mandatory-context/window budgets; no evidence truncation, new tools,
grant or participant-history carryover. Host revision is part of new-job identity;
request-ID retries and old held outcomes retain their original receipts.

The first real UI/API/CLI review completed with an abstention, not an improvement.
Its115.342s/39053input/10output and failed pre-dispatch predecessor are retained
in optimizer-proposal-live.json and optimizer-packet-context-live.json. All19new
source events have canonical readbacks through665; subscriber delivery remains
not_dispatched. Full cohorts and the fresh linked second loop remain open.
