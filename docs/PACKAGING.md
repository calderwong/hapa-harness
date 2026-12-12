# Source package, installation and rollback

Hapa Harness now has a bounded source-package CLI: `npm run release -- ACTION
'JSON'`. It packages application code and retained notices; it does not install
Node, Pi, model weights, Python packages or inference servers. This is prototype
packaging, not completion of the v0.2 qualification or human acceptance gates.

## Build and inspect the exact package

From the reviewed checkout, run:

```sh
node scripts/release.mjs pack '{"output":"/path/to/hapa-harness.package.json"}'
```

The result supplies the SHA-256, exact file count and encoded/source byte counts.
Keep the digest with the reviewed artifact. Installation requires that exact
external digest; a digest inside an untrusted archive is not an authorization or
publisher signature. Output must be a new file. Private state, evidence/corpora,
credentials, dependency trees and model/media files are excluded by the source
path allowlist. Symlinks, changed hashes, duplicate members, traversal paths and
unsupported package/state contracts are refused. Every installed file is checked
again before activation and launch, including the absence of unexpected files.

New builds use the literal `files` list in `package.json`. Keep npm publication
disabled. Add reviewed files individually and verify the exact inventory
from a clean source revision. Unlisted notes and operator configuration
are excluded even under a source directory. The builder refuses common
credential patterns, home paths and fixed local service addresses. This
finite check cannot determine whether arbitrary prose is safe to publish.
Installation checks remain compatible with already retained editions.

The package includes README, AGENTS, the frozen build handoff and project documents,
application sources, UI, profiles, context/installation entrypoints and all five
retained upstream notices. Run the test suite from the reviewed checkout; tests
and their disposable fixtures are not included in the installed runtime package. Pi's MIT license and the installed Raon notices remain
attributed to their owners. See [upstream provenance](UPSTREAM_PROVENANCE.md).
No new public Hapa license or model/runtime redistribution rights are asserted.

## Install code beside the existing state

Requires Node24+ with `node:sqlite`; this host is tested with Node25.2.1. The
installation directory and state directory must be separate, owned by the current
user, and private (0700). The state directory must already exist. The installation
parent must exist; the installer creates the installation root when absent.
Replace every example path and the digest with the reviewed values.

```sh
node scripts/release.mjs install '{"root":"/path/to/harness-install","stateRoot":"/path/to/harness-state","bundle":"/path/to/hapa-harness.package.json","sha256":"DIGEST_FROM_REVIEWED_PACKAGE","requestId":"install-1","dryRun":true}'
node scripts/release.mjs install '{"root":"/path/to/harness-install","stateRoot":"/path/to/harness-state","bundle":"/path/to/hapa-harness.package.json","sha256":"DIGEST_FROM_REVIEWED_PACKAGE","requestId":"install-1"}'
node scripts/release.mjs inspect '{"root":"/path/to/harness-install"}'
```

Dry run validates the package and state location without creating an installation.
Activation refuses any existing supervisor lock. Stop the exact owning supervisor
through its ordinary shutdown first; the installer never kills or restarts it.
One installation lock serializes code changes, and the existing state supervisor
lock fences launches during activation. An exact request retry returns its original
receipt; reusing the request ID for another package conflicts.

The `installation.json` pointer binds the current and previous content digests to
one immutable state-directory location and `hapa.harness-state/v1`. Upgrading code
never moves, snapshots, recreates or rewrites the journal, accepted artifacts,
private config, owner database or native checkpoints. Source manifests and file
hashes are durable before the pointer changes. Existing native unknown outcomes
stay subject to the runtime's reconciliation rules, not automatic replay.

This is a code migration with state reuse, not a general database-schema migration.
A future incompatible state contract needs its own owner migration and recovery
procedure; this installer refuses a different contract. Existing Builder/Second
Brain migration scripts and `integrations/owner-patches` remain in the source
repository and require their owners' scoped procedure. They are not auto-applied.

## Run and roll back

```sh
node scripts/release.mjs run '{"root":"/path/to/harness-install","port":0}'
node scripts/release.mjs rollback '{"root":"/path/to/harness-install","requestId":"rollback-1","dryRun":true}'
node scripts/release.mjs rollback '{"root":"/path/to/harness-install","requestId":"rollback-1"}'
```

`run` starts one foreground loopback supervisor and prints its URL. Ctrl-C closes
that same owner. No GUI window, launcher child, restart policy or timer for service
resurrection is created. Without explicit bindings it is fixture mode. To attach
existing integrations, pass a `bindings` object whose keys are `ownerConfig`,
`captureConfig`, `avatarConfig`, `contextConfig`, `nativeConfig`, `gameConfig`,
and/or `gameMemoryConfig`, with absolute paths to already-authorized private
configuration files. Owners still validate exact identities, grants, modes and
profile/tokenizer pins. Configuration and credentials are neither bundled nor
copied. Missing owners are unavailable; they do not become fallback memory.

Stop the current supervisor before rollback. Rollback verifies both retained
releases, atomically switches code, and preserves the same state root. It does not
roll back user results, grants, owner memory or model checkpoints. An identical
rollback request does not toggle again. Inspect reports the selected source and
its verified entrypoint; launching is a separate explicit operation.

## Recovery and limits

Each release uses its digest as the staging/final directory. Complete verified
files are reused after interruption; one incomplete file may be rewritten from
the same verified package. There is no new package tree per retry. Interrupted
activation keeps the previous pointer or the complete new pointer. After a killed
installer, run `recover` with the installation root, inspect, then repeat the same
install request and package. Recovery removes only this manager's locks after
its exact PID is absent. A live owner, another role's lock or an uncertain state
is held for inspection. It never removes an ordinary supervisor lock.

Fixed limits are 128 source files,1MiB per file,4MiB total source,8MiB encoded
bundle,16MiB per installation and64 operation receipts. Installation admits at
most two distinct release directories: current plus one retained prior edition.
A third edition is held rather than deleting a recovery point or expanding the
limit. Retirement/compaction needs a separately reviewed owner operation; there
is no implicit garbage collector. Partial files and metadata count toward the
installation bound. No independent disk-failure backup is claimed.

For this task, packaging and its disposable acceptance fixtures stay inside the
existing128MiB preparation allowance/20GiB aggregate task ceiling. One retained
bundle and one installation share that allowance; fixture roots are at most32MiB
concurrently and are removed by their test owner. No memory/model/media copies,
new owner snapshot or external-store fallback is used. Expected bounded package
operations are seconds, not a new background workload.

The dedicated tests run one parent and at most one explicit Node proof child,
with empty inherited execution arguments, an allowlisted environment, a role
sentinel and a10-second child limit. Two deliberate SIGKILLs exercise successive
file and verification boundaries; PID exit and lock cleanup are checked. The
installed fixture supervisor separately proves an actual served UI upgrade and
rollback while the accepted task and private binding remain identical. These
checks are packaging evidence, not real-Avatar, native/backend or full-release
qualification. See the current build handoff for remaining integration gates.
