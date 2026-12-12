# Native execution boundaries

## Installed worker decision

Harness does not support the Bionic 1.1.7+7 native lifecycle. The installed
bundle version differs from the 1.2.1 and 1.2.2 references. A URL handler
alone establishes no headless contract. `capabilities.workers.bionic`
reports the version, disabled state and eight unverified operations. No chat
endpoint, fixture or other worker acts on its behalf.

Reconsider only with documented, version-matched controls for starting a
bounded job, observing events, inspecting state, steering and cancellation,
resuming a settled checkpoint, replaying without duplicate effects and
retrieving attributed artifacts. Test action confinement and quiescence
after cancellation before enabling execution. The installed build's
internal capabilities beyond those interfaces remain unknown.

## Pi

Hapa owns the native worker's capabilities and transport; installed Pi owns its
agent loop, provider serialization, tool parsing and checkpoints. This is a
capability boundary for model and provider output. The trusted host process and
installed SDK are not confined by an OS sandbox.

Only read_source, read_result and write_result are exposed to file tasks. The
assigned source is host-pinned; arbitrary path arguments are rejected. Shell,
network, plugins and delegation are absent. Conversation has no file tools.
Existing generation, owner-policy, effect-receipt and storage fences still apply.

Each native attempt opens one temporary loopback transport listener, with a
private capability header and exact method, host and path. Only a one-use digest
of the host-authorized model payload can be forwarded. The transport rechecks
authority and the original deadline immediately before forwarding to the exact
configured literal 127.0.0.1 IP, port and /v1/chat/completions path. Redirects are
refused; no proxy environment, credentials or private transport header is passed
upstream. Ambient proxy settings refuse the attempt before a listener opens.
This fixes the installed SDK's automatic HTTP redirect behavior, which otherwise
sent an authorized prompt to a second, unconfigured endpoint in a local fixture.
The ordinary game-decision, post-match-review and CLI paths also refuse HTTP
redirects. Real loopback redirect fixtures verify that neither game payloads nor
CLI mutation bodies reach the second endpoint; they use no real owner secrets.

Limits per attempt: one active request, four upstream calls, four connections,
1MiB request and 1MiB streamed response, five seconds for incoming HTTP headers
and request bodies, and the original native execution lease (at most900s).
There are no children, GUI launches, redirects or automatic retries. Closing an
attempt destroys requests and sockets and waits for their close events under a
two-second cleanup limit. Failure to confirm closure leaves the result held.
No global fetch configuration or model-server setting is changed.

After authorization the local listener sends SSE headers immediately and one
comment heartbeat every15seconds, at most1KiB over the original lease. This avoids
the SDK fetch client's shorter idle timeout during a long cold prefill. Comments
are not model tokens and add no provider requests. Upstream errors terminate the
stream and retain denial metadata; an HTTP200 from the local listener alone is
not a provider-success receipt. The interval is owned by the same request cleanup.
The real five-minute prefill timeout is retained, with unknown usage and no tools;
an explicit continuation must preserve that consumed attempt and its checkpoint.

Transport receipts contain the destination, payload digest, ordinal, status and
byte count. Existing canonical model-request events retain the authorized prompt;
the transport does not create another prompt copy. Native storage reservations,
interrupted-outcome holds and explicit checkpoint recovery remain unchanged.
SDK transport closure is not proof of shared model-server quiescence.

The installed-SDK fixture proves redirect denial, exact one-use payload and grant
checks, socket cleanup, rejection of shell/network/delegation/arbitrary-file
requests, and continued access to the assigned source. It is not a malicious
host-process sandbox test or full v0.2 T20 qualification. Real-provider operation,
independent recovery, arbitrary-secret handling and human acceptance retain their
separate evidence and open gates in BUILD_STATE.md.

## Recover a file receipt

For a held or interrupted worker, inspect retained work first. Use
`native-reconcile` with `turn_id` and a fresh `request_id`. If a file exists and
the journal verifies the original write intent, the operator can choose
**Recover file receipt**. For the API or CLI, use another request ID and pass
`recover_operation_id` from `recoverable_operation_id`, plus
`expected_intent_digest` from the matching effect. A lost response is safe to
reconcile against the original operation.

Recovery verifies the file, intent and current grant before recording the
missing receipt. Older turns without the original grant pin remain inspectable
under the applicable policy. They cannot be repaired this way. Recovery never
rewrites the result or runs the model. Task outcome and backend shutdown remain
separate determinations.

## Admission, Stop and close

The adapter reserves its single run synchronously, before any owner check or SDK
initialization. Concurrent callers receive native_busy. Stop can fence that
admission; if no intent was committed, the waiting call refuses with
native_stopped_before_dispatch and makes no provider request. A closed adapter
refuses new runs; replay remains available through a new adapter on the same root.

Every tool rechecks Stop after asynchronous authorization and immediately before
its synchronous read/write. Model payload and transport authorization have the
same post-await fence. A Stop received while the owner check is waiting therefore
cannot turn into a newly authorized file effect when that check resolves.
Completed effects retain their existing durable receipts and resume semantics.

Close returns one shared completion promise, stops admission, requests SDK abort
and waits for the admitted run through result publication, disposal and owned
transport cleanup. The supervisor's ten-second cleanup deadline remains the outer
bound for an unresponsive callback; timeout retains ownership rather than claiming
completion. No new timer, child, model call, retry or model-server stop is added.

Installed-Pi fixtures defer a real tool authorization callback, issue Stop, then
release it: no artifact/tool intent is published, one stopped result survives and
reopening replays it without another request. A separate pre-dispatch fixture
proves one reserved caller, no second workspace/intent, shared close completion
and zero provider calls. This qualifies these races, not shared-backend quiescence
or the complete T11/T20 release matrix. Small fixture roots are removed by their
existing cleanup owner; receipts/source growth stays below1MiB within20GiB.
