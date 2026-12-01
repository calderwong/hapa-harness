# Supervisor shutdown and reconnect

One close promise owns supervisor shutdown. Repeated callers await that same
outcome; none reports success while another cleanup is pending. The admission
fence is synchronous before any await, the fixture timer stops and the listener
stops accepting connections. Owned game calls are cancelled and each existing
adapter receives close. This does not stop a separately running Vision CLI or
another supervisor/model server.

Existing HTTP clients get one second to finish before this supervisor's sockets
are destroyed. This bounds unfinished headers/uploads without opening another
window, process or watcher. The supervisor awaits its adapters and active request
handlers before closing SQLite and releasing supervisor.lock. A ten-second overall
cleanup deadline or cleanup error reports supervisor_shutdown_incomplete and
retains the lock. It does not claim model-backend quiescence or permit automatic
restart, force-kill, replay or cleanup of unrelated processes. Existing authenticated
lease-backed quiesce still requires an idle supervisor and the exact source lease.

Completed journal/effect receipts survive; uncertain work keeps its existing
recovery semantics. Restart uses the same state and original receipts. Connection
closure is not rollback of external effects. Failed shutdown holds ownership for
explicit diagnosis; a failed observer is not evidence that the process exited.

Process/resource design: no new process boundary, GUI or retry. One existing
server owns its listener and tracked sockets/request promises; two one-shot close
timers (1s connection grace,10s cleanup deadline), cleared on settlement. Closed
admission prevents new work while draining. Test topology is a disposable server
plus two loopback socket clients, no child/model/owner calls. Test cleanup closes
only those fixtures and preserves exact production handles. Small source/test
receipts remain under1MiB within the existing20GiB task allowance; no new state
copy or retention generation. Existing server connection admission limits are
unchanged; this is shutdown ownership, not a denial-of-service qualification.

Qualification must distinguish actual socket teardown/journal recovery from
native Stop, external model quiescence and full T11/T20 acceptance. The latter
still require their adapter-specific evidence. No passing server test closes those
broader gates.
