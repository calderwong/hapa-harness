## Independent backup, local analysis and dreaming — 2026-11-30

Backup and local analysis are separate durable queues. Neither requires a running
dream or completion of the other queue. Dream from available saved editions at
any time. Backup has priority and never invokes inference. Interpretation routes
through Hapa Harness local vision profiles, with no paid fallback; review local
outputs once in aggregate. Preserve accepted work, lane-specific stops, and
per-item lineage. Do not restart old coupled helpers or rebuild context after
every batch. See [the implementation and operating contract](/Users/calderwong/Documents/Codex/2026-06-29/can/hapa-dreamer/docs/INDEPENDENT_PIPELINES.md).

This supersedes conflicting serial-flow instructions. It does not resume workers,
reset historical requests, or claim a complete source inventory or backup.

## December 1 transport recovery

Vision receipts now retain the transport cause code. EPERM/EACCES/ECONNREFUSED
are failed connection attempts, distinct from ambiguous timeouts. No automatic
retry or cloud fallback is introduced. `vision-reconcile` accepts an exact held
result ID, disposition `not_dispatched`, and explicit owner evidence. It refuses
a live recorded worker, preserves prior attempt history, and permits a bounded
later attempt only after the underlying condition is fixed. This was used after
a sandbox denied localhost access; the existing oMLX service was healthy and
was not restarted. Use the approved stable Raw Library worker command across
continuations; do not mistake a new command context for a stopped model server.

153 Harness fixture tests passed with local sockets permitted. The first suite
was blocked by sandbox listen EPERM; it was not a product failure. No benchmark
or paid model request was rerun. Dreamer currently holds dreaming until backup
and Ornith completion have been reported to Calder.


## December 1 whole-corpus execution

The approved local Ornith run uses a declared2GiB saved-result cap via
`result_pool_bytes` in the private vision registry (default512MiB, maximum2GiB).
Measured77saved results averaged3,354bytes, so the former512MiB ceiling would
not fit the roughly440,000protected media occurrences. This is an explicit
allocation change, not automatic enlargement. See Raw Library’s December1
independent-pipeline budget for aggregate metadata, filesystem overhead,
external originals, scratch, catalog and current Mac capacity.

Result accounting is serialized by the existing worker lock. Adoption scans
existing files once; later calls update a compact usage record and reconcile a
named interrupted output. Explicit held-attempt reconciliation invalidates that
counter for a single recount. Successful result replay still makes zero model
requests. No paid fallback or automatic retry was introduced.

## December 1 output-format repair

Nine of the first ten schema holds reached the 512-token output ceiling before
closing JSON; one returned description as a list of sentences. New requests
use explicit field types and concise length guidance within the same ceiling.
Original result text stays intact; string-list descriptions are joined only in
the interpreted view. Incomplete JSON is never guessed into valid content.
Provider finish reason is retained when available.

The previous prompt's exact request identity is checked before new dispatch.
Saved outputs are reused, including malformed outputs retained for consolidated
review; held attempts still need their existing reconciliation. This prompt
change does not reset accepted analyses or launch another inference campaign.
The existing CLI worker loads it per request, without a service restart.
Full saved-output review remains a separate end-of-run step.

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
