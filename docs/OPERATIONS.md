# Runtime boundaries and recovery

Authorization: the user's November 23 pasted implementation assignment permits
ordinary reversible local implementation. No paid dispatch, worker upgrade,
private publication, fleet startup, or paused-worker resumption has occurred.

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

Real owner read path: supervisor/probe -> one `/usr/bin/python3 -E -s -B`
`character_memory.py read` child, depth one, max concurrency one, no retry;
explicit PATH/LANG/role environment, stdin request ≤4 KiB, stdout ≤256 KiB,
stderr ≤64 KiB, 15 s transport/work deadline, 750 ms termination grace then
SIGKILL. Await close; no shell, database writes, sync, model or GUI. Credentials
remain in existing private owner files. Preserve owner errors as unavailable.
The read-only adapter uses the installed Writer Room access binding without
impersonating an allowed author. It cannot invoke save/provision/checkpoint-save.
