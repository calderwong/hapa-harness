# Versioned state backup and restore

The state CLI preserves a frozen Harness journal, task and source IDs, pending
outbox intents/receipts, native checkpoints, artifacts and historical configuration.
Canonical memories remain in Second Brain. This is not a copy of that owner's
entire database, model/media sources, or an independent disk-failure replica.
A backup store on the same physical disk must be labeled same-volume recovery.

Run `npm run state -- ACTION 'JSON'` from the reviewed source. Actions are create-live, create,
inspect, restore, recover, serve-recovery, activate, retire-plan and retire. No command starts a model,
worker, GUI, retry loop or background schedule. Only serve-recovery starts one
foreground loopback server; Ctrl-C closes it. Production deployment and a real
state recovery exercise are separate from the disposable qualification evidence.

## Inspect an uncertain stop

Run `node scripts/state.mjs inspect-ownership '{"root":"/canonical/state"}'`
with the existing private state root. This reads only the two lock headers,
probes their positive PIDs with signal zero, and checks for journal sidecars
by file metadata. It opens no database and sends no work. An inaccessible
PID is unverified. A present PID may have been reused. Absent locks or
sidecars cannot establish the outcome of pending effects.

Startup now preserves any unresolved supervisor lock, including one whose
PID has exited. For an uncertain stop, retain the journal, WAL, SHM and
both leases together. Resolve ownership, stop intent and pending receipts
under the original operator before managed recovery. Never discard a
sidecar or infer permission to replay from an absent PID.

## Create and verify

Stop the exact owning supervisor and wait for its normal closure. Direct vision
work must also be closed; this command refuses an existing writer rather than
stopping it. Use canonical absolute paths (resolve macOS /var and /tmp aliases).
State and backup roots must be private0700 directories with no symlink parents;
the backup root must be outside the source tree. The parent directory must exist.

```sh
node scripts/state.mjs create '{"root":"/canonical/state","store":"/canonical/backup","requestId":"frozen-edition-1"}'
node scripts/state.mjs inspect '{"store":"/canonical/backup","digest":"RETURNED_SHA256"}'
```

For an idle running updated supervisor, `create-live` takes the shared source
lease first, sends one authenticated quiesce request, installs an admission fence,
and confirms process exit and supervisor-lock removal before snapshotting. It
uses the private endpoint/token automatically; no token copy/paste, signal or
restart is required. A busy writer or active task refuses before shutdown. The
same lease remains held through copying, so another vision job cannot slip into
the gap. The service remains closed after the command; restart is explicit.

```sh
node scripts/state.mjs create-live '{"root":"/canonical/state","store":"/canonical/backup","requestId":"frozen-edition-1"}'
```

If that caller dies before the store is created, `recover` with only `root`
releases its exact dead source lease; it never removes an ordinary supervisor
lock or starts work. The production signal-stop observation left a stale lock,
so this path confirms the actual close contract instead of assuming signal receipt
completed cleanup.

The supervisor lock and shared direct-writer lease prevent ordinary concurrent
admission. A complete before/after inventory verifies that the frozen source did
not change. An unsettled lock, partial file or SQLite WAL/SHM refuses capture;
SQLite inspection closes its own temporary sidecars before comparing inventory.
The code does not clean up another worker's leftovers. A file changed by an
uncoordinated writer causes a hold, not a silently inconsistent snapshot.

Files are stored once by SHA256. The durable plan precedes object copies; the
verified manifest precedes the request receipt and latest pointer. The same
request ID reuses its frozen plan and completed objects. Changed source during
that interrupted request refuses rather than silently starting another edition.
Old task/event bodies, native receipts and original source paths remain exact.
Access tokens, endpoint discovery and process locks are excluded.

Fixed prototype limits:64MiB source,32MiB individual file,4096files,2MiB manifest,
128MiB store and two snapshot editions. A third edition holds for a reviewed
retention operation below; no accepted backup is automatically deleted. Partial objects
and controls count toward the cap. A larger source requires an explicitly bounded
supported configuration; a partial inventory is never reported as a full backup.

For this task, the entire added backup working set is at most256MiB:128MiB store,
64MiB clean restore and64MiB source admission. This stays under the existing20GiB
whole-task ceiling alongside retained owner/Builder recovery and the2GiB owner
WAL allowance. Existing owner snapshots are reused, not recopied. These are
text/database/checkpoint bytes; no media mirror or missing-drive SSD fallback.
The fixture corpus is small and completes in seconds. Existing backup retention
and external-store requirements remain binding for a production recovery point.

## Restore without reactivating old authority

```sh
node scripts/state.mjs restore '{"store":"/canonical/backup","digest":"RETURNED_SHA256","target":"/canonical/clean-state"}'
node scripts/state.mjs serve-recovery '{"root":"/canonical/clean-state","captureConfig":"/current/owner-binding.json","port":0}'
```

The target must be a new empty private directory, or the same interrupted restore
with the exact backup digest. Verified files are reused after every interruption.
An altered completed file refuses. Historical private configuration is placed in
recovery-configuration; it is not installed as current grants. Supply a current
owner binding explicitly to reconcile receipts. Missing or revoked authority
stays unavailable. A saved grant is evidence, not permission to restore access.

The restored state starts fenced. Ordinary server startup and direct vision
mutations refuse. The recovery server provides health, snapshot, event inspection
and bounded owner reads/sync; it starts no fixture/native/model/optimizer work and
rejects new mutations. Use the normal authenticated sync operation to reconcile
each pending event. It looks up the exact operation ID and verifies namespace,
recorder and event digest before acknowledging. An already committed effect is
not appended again; remaining appends require the owner's current grant. Canonical
commitment and Overwind subscriber acknowledgment remain separate.

The recovery marker preserves the origin-to-target mapping for runtime artifact
and checkpoint lookup. Historical event/receipt paths and bytes are not rewritten.
External model, source and owner paths are not silently remapped. Unavailable or
changed dependencies prevent use; they do not produce invented empty memory.

## Activation and interruption

After explicit reconciliation and inspection, stop the recovery server before:

```sh
node scripts/state.mjs activate '{"target":"/canonical/clean-state","digest":"RETURNED_SHA256"}'
```

Activation takes both target and surviving source leases. If the original source
still exists, its full inventory must match the frozen edition and no supervisor
or vision worker may be active. Any newer source work blocks activation. The old
root receives a durable superseded fence before the target becomes active;
updated Harness entrypoints refuse the retired owner. Current external bindings
are still required on ordinary startup. Activation does not start a service or
turn a historically pending/unknown job into accepted work. If the source was
lost, later unavailable work remains an explicitly unknown recovery gap.

After process death, recover only the exact dead manager's locks, then repeat
the same action, request ID and digest:

```sh
node scripts/state.mjs recover '{"store":"/canonical/backup","root":"/canonical/state"}'
node scripts/state.mjs recover '{"target":"/canonical/clean-state"}'
```

Recovery checks the saved role and PID, refuses a live manager, removes only its
owned locks and does not dispatch work. A normal supervisor or another writer's
lock remains untouched. Never remove the recovery marker to bypass activation.

The current disposable proof preserves an accepted task and exact artifact,
immutable event bodies, source revisions and stable fixture identity; reconciles
one already committed installed-owner event plus a pending event under current
grants; and exercises two serial SIGKILLs in each copy phase with file reuse and
zero owned surviving children. These process/owner-interface checks use synthetic disposable data. The subsequent
actual Red restore preserved21turns,5tasks,all mounts and8verified artifacts; one
lost canonical acknowledgment reconciled by the same owner receipt. No model
call or production cutover occurred. This is same-volume recovery, not independent
disaster protection, full v0.2 or human acceptance. See BUILD_STATE.md and
evidence/state-backup-live.json for deployment and qualification details.

## Retire one reviewed older generation

`retire-plan` names the old digest, replacement digest and a stable operation ID.
It verifies both editions, requires that the replacement is the latest edition
of the same source, and requires a completed restore proof. `restore` now saves
that proof under the store lease after copying and checking the actual clean
state. The plan lists exact unshared objects and byte totals; planning deletes
nothing. Existing backups without such a proof require an actual restore first.

```sh
node scripts/state.mjs retire-plan '{"store":"/canonical/backup","retireDigest":"OLD_SHA256","keepDigest":"NEW_SHA256","requestId":"retire-generation-1"}'
```

After reviewing the concrete deletion set and having authority to retire it,
apply its exact returned `plan_digest` with the same arguments:

```sh
node scripts/state.mjs retire '{"store":"/canonical/backup","retireDigest":"OLD_SHA256","keepDigest":"NEW_SHA256","requestId":"retire-generation-1","planDigest":"PLAN_SHA256"}'
```

Readers, restores, creation and retirement share an exclusive store lease; an
active or interrupted reader prevents cleanup until its exact owner is recovered.
Other retained manifests and unfinished frozen plans protect their referenced
objects. Unknown orphan objects are left alone. Shared bytes remain once. An old
request receives a durable retirement tombstone before its manifest is removed;
replaying that request refuses instead of creating a fresh edition. Compact
retirement receipts preserve the original/replacement digests and removed counts.
Logical histories in the surviving snapshot remain unchanged.

The durable retirement intent precedes deletion. New snapshots/restores hold
while cleanup is incomplete. After an interruption, `recover` with `store` checks
the exact dead owner; repeat the same retirement ID and plan digest to finish the
remaining set. The replacement and its proof are verified again on every resume.
Changed references or corrupted replacement bytes hold cleanup. A committed
receipt makes a retry idempotent even if final pending-marker removal was interrupted.
No automatic garbage collection, quota increase, new snapshot or inference occurs.

Qualification uses disposable generations: unfinished third-edition reuse,
shared-object preservation, current replacement corruption, stale review refusal,
reader exclusion, two injected interruptions and two real serial SIGKILLs. This
implements retention; no live user backup or retained owner snapshot was deleted.
