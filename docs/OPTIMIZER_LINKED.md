# Linked optimizer integration

Status: source-built workflow contract with synthetic integration evidence.
A resumable trial runner is source-connected; no live second-loop host,
accepted improvement or qualification is claimed. Existing61237 remains on the prior reviewed source overlay.

T31 changes the optimizer's proposal/selection procedure, then compares original
and revised optimizers on matched untouched families. The predeclared implemented
M25 objective is total optimizer wall time per independently accepted proposal.
It includes failed and abstaining attempts. Task latency is a different metric.

The workflow accepts an operator-owned `linkedHost` alongside its original host.
Each target has its own frozen manifest, reviewer, native unit routing and
canary receipts, under the same global concurrency/duty/storage/Stop controls.
The supervisor owns cleanup of both hosts. A linked host cannot itself contain
another linked host. UI/API status exposes which targets are actually configured.
The public start contract cannot supply datasets, scores, evaluators or hosts.

Every newly admitted job saves its exact manifest once in the existing journal.
Manifests are bounded to256KiB and charged within the existing job reservation.
Native manifests include normalized task-request fingerprints and the frozen
oracle-contract digest. They carry metadata, not another source corpus.
Legacy jobs without those proofs cannot be silently certified as fresh parents.

A linked manifest names the promoted parent job, its frozen manifest and exact
trajectory digest, objective and unchanged resource-policy digest. Admission and
subsequent units recheck the live parent configuration, host, source watermark,
policy and stronger-reviewer relationship. Rollback or invalidation of the parent
fences further linked work. Original and new datasets, case IDs, families and
normalized request fingerprints must be disjoint. Renaming a case or changing
whitespace does not create fresh evidence. Host-authored family labels still
require independent corpus design; hashes cannot prove semantic independence.

The independently enabled controller may choose a prepared linked admission only
for a qualifying ordinary-source stronger review in its existing daily off-peak
window. Optimizer output alone remains ineligible. Current live scheduling stays
disabled; this implementation is not authorization to enable it.

The evaluator supplies both lanes' total optimizer time, attempted/accepted
proposal counts and distinct independent acceptance-receipt references. The
reducer keeps zero-yield overhead and reports an undefined denominator rather
than zero cost. It computes aggregate cost per accepted proposal, with matched
family bootstrap uncertainty. Offline and canary promotion require the declared
10% improvement with an interval excluding zero, preserved task-quality floor
and all authority invariants. Receipt reuse or task-latency substitution refuses.

A promoted optimizer procedure now affects later context-selection proposals.
Admission pins its exact job, candidate, configuration and manifest. The native
reviewer applies selection_limit to the host-ordered prefix of ordinary proposal
evidence and includes procedure_text as a bounded subordinate heuristic. It
preserves mandatory owner context, corrections, history, skills and fixed review
rules. The existing request/context/model budgets remain; oversized instructions
refuse before dispatch. It cannot modify the stronger meta-review itself.

Full original evidence remains in the admitted job/source event. Application
receipts retain original/effective packet hashes and selected/omitted source IDs;
review schemas and returned source refs are restricted to selected evidence.
The workflow verifies the application digest, checks dependencies before native
dispatch and accepting results (including abstention), and restores the previous
optimizer configuration when its promoted dependencies become stale. Recovered
jobs retain the admitted procedure; changed configuration holds further work.
No new scheduler, model request or live deployment is implied by this source path.

The source runner now yields after one bounded review or frozen task pair and
reconstructs proposal verdicts from retained observations and the private oracle.
The workflow records distinct inner unit leases while its outer case cursor stays
fixed until the comparison is complete. See OPTIMIZER_TRIALS.md for recovery,
measurement limits and the required production cohort fit.

Still required: fit outer task coverage versus matched proposal opportunities,
compose the actual private linked host and its canary traffic, then bind fresh
independently designed cohorts. Those are assembly work. Full F06,
M22/M25, two actual improvements, regressions/rollback and human acceptance follow;
passing synthetic workflow tests cannot substitute for them.
