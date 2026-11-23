# Proposed bounded release evidence allocation

Status: prepared for Calder's approval; not applied. Scope is the existing Hapa
Harness v0.2 release goal, existing local model services and exact Red capture
namespace. This is a storage grant, not release acceptance or a model-cost claim.

The existing capture binding allows32MiB;267verified retained event receipts
account for4,702,416logical bytes. A planning scenario from the normative F01–F06
and persona counts contains14,014model calls. Applying the two retained Mini
samples after lossless compression yields710,769,778total canonical bytes.
This is not a worst-case bound: large contexts, additional failures/background
calls, stage/control events and linked-optimizer work can add cost and bytes.
See `evidence/release-capture-forecast.json` for assumptions and exclusions.

## Concrete proposed limits

| Controlled boundary | Current | Proposed task ceiling |
| --- | ---: | ---: |
| Red canonical capture access binding `max_capture_bytes` |33,554,432B|2,147,483,648B (2GiB logical source+receipts+owner overhead)|
| Owner validator maximum for that field |67,108,864B|2,147,483,648B; existing bindings keep their own smaller values|
| Harness journal/native/control root |268,435,456B|4,294,967,296B (4GiB including DB/WAL/SHM/checkpoints)|
| Whole task retained/scratch allocation |20GiB existing recovery scope|32GiB shared aggregate, including the existing one recovery generation|

The32GiB aggregate partitions at most16GiB for the existing single rollback
checkpoint,8GiB for additional owner DB/index/WAL/SHM growth,4GiB for Harness
operational evidence,1GiB for disposable qualification scratch, and512MiB for
control/manifests. The remaining2.5GiB is commit/recovery safety margin. The owner
8GiB partition includes its2GiB logical capture allowance and the existing2GiB
WAL allowance; it is not permission for another full owner backup. Existing
model weights and unrelated services remain outside this task's growth budget.
The storage owner must enforce/verify this admission envelope before scale.

On2026-11-23, `mac-storage-capacity --json` reported47,098,617,856strictly free
bytes and823,575,745,276macOS-available bytes. Managed reclaimable capacity is
available to macOS, not already free blocks. No large allocation was performed.

## Application and recovery conditions

Approval would cover this same task across resumptions, using the existing
Harness supervisor and owner interfaces. Persist the approval source and exact
limits in BUILD_STATE before applying. The capture binding remains private;
permission bits, namespace/principal/Avatar identity and read/write grants stay
as currently configured. Review and test the validator/runtime limit changes
before deployment. Preserve the existing one recovery generation and all source
history; no bulk payload deletion or old-event rewrite is part of this change.

Freeze each actual workload, source/config identities, output bounds and full
forecast before admission. Each unit still uses its existing bounded lease and
concurrency; optimizer jobs remain128MiB/1024pending sources. Stop admission when
any configured ceiling or remaining commit reserve would be exceeded. Pending
or unknown effects retain reservations; completed work is reused. Failed calls,
all ordinary canary traffic and full costs remain in the ledger. This proposal
adds no paid provider, model download, service fleet, scheduled automation,
identity grant, or recurring task. It does not qualify the missing dataset,
game/voice owner, second Avatar, benchmark results or human acceptance.
