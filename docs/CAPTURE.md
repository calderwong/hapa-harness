# Native capture boundaries

The configured Pi adapter publishes `hapa.capture-profile/v1` in authenticated
capabilities, available through the existing UI/API/CLI. Its digest is also in
diagnostic exports. Each new native attempt stores `capture_completeness` in its
immutable result and emitted native_result. Use **Inspect capture coverage** on a conversation, the native worker status, or
the saved turn/result API/CLI to see
accepted event counts, failed capture counts, exclusions and known opaque spans.
Historical results without this field remain historical, not retroactively audited.

The profile is explicitly **limited**. Available classes are an access declaration,
not a claim that every attempted call or interrupted span was captured. Per-run
counts cover this attempt before terminal publication; the separate native_result
event proves terminal publication. If that publication or cleanup fails, the
existing capture-hold receipt binds the immutable result digest, holds presentation
and prevents replay from dispatching again. Parent attempts retain their own records.

The adapter observes session identity, model requests, authorized transport receipts,
complete visible messages, tool requests/results, source reads, effect intent,
prepared/published artifact stages, effect receipt, context chunks and exclusion
metadata. The host conversation journal separately owns user messages, corrections,
controls, effective context and canonical synchronization. Required inaccessible
I/O prevents full-audit qualification. Backend work after cancellation, unavailable
I/O after interruption and checkpoint history predating attachment remain explicit
opaque spans. Provider-hidden reasoning is neither required nor reconstructed.

Credentials/private bindings and owner-policy excluded context are not eligible
capture payloads. Existing owner role/read policy filters happen before context
assembly; this report grants no access. Recognized credential patterns refuse
admission/required context instead of rewriting the request or source memories.
The finite detector does not identify every arbitrary unlabelled secret. Authentication
headers are host-only. Partial model deltas are withheld from native persistence;
only a checked complete bounded response is admitted. Large effective inputs retain
bounded exact chunks/manifests or existing host context digests; native artifacts
remain confined to the existing16KiB result file.

An excluded response now uses fixed safe provider/model/API metadata. The real
configured model identity remains in the host request receipt. A separate final
64KiB response check covers streams whose events did not contain the full message.
Exclusions retain recognized category names and available nonnegative numeric
usage/cost fields; missing usage stays missing, never invented as zero. Interrupted
or failed call accounting remains unknown/partial unless the existing accounting
contract can qualify it. No hidden reasoning, omitted payload or missing cost is
reconstructed. Failed calls are not erased from the request history.

Verification uses the installed Pi SDK with bounded local fake providers: actual
three-call tool-loop event counts, credential output before tools/checkpoints,
metadata canaries, final-only oversize responses, cancellation, failed capture,
terminal publication failure, saved result replay and limited-mode declarations.
Existing input-capture tests cover exact large chunk reconstruction/corruption;
role/context tests remain evidence for their specific owner exclusions. These
fixtures are not live model quality, full T22, production confinement or full
release acceptance. Additional adapter-specific and configured live gates remain.

Resource/process delta: no new child, model/server, timer, retry, watcher or corpus
copy. Fixed event/reason keys keep report growth bounded by the existing100-event
attempt ceiling. Reports fit within existing32MiB/160-event native reservations;
source/tests/receipts add less than1MiB under the existing20GiB whole-task cap.
Reports persist with accepted results, so restart/replay reuses the same evidence.
No state migration, secret cleanup of old history, permission expansion or external
publication of private evidence is implied.
