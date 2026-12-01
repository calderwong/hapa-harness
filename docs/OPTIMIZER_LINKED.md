# Linked optimizer integration

Status: source-built workflow contract with synthetic integration evidence.
No live second-loop host, trial runner, accepted improvement or qualification is
claimed. Existing61237 remains on the prior reviewed source overlay.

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

Still required: the resumable real matched-trial runner, validation of referenced
acceptance receipts against the same frozen oracle, bounded application of the
selected procedure to future proposal generation, its private host configuration,
and fresh independently designed cohorts. Those are assembly work. Full F06,
M22/M25, two actual improvements, regressions/rollback and human acceptance follow;
passing synthetic workflow tests cannot substitute for them.
