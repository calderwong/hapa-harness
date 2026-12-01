# Native execution boundaries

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
