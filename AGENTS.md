# Hapa Harness
Read README.md and docs/BUILD_STATE.md first. The owner retains the
original source requirements. Preserve those originals.
One supervisor, one application contract. Keep fixture and real integrations
separate. Second Brain owns canonical memory. Never create a fallback memory DB.
Verification follows Loose Screws below: focused checks during assembly;
broader checks for changed shared boundaries or the integrated candidate.
No model/paid calls, downloads, service restarts or live owner writes are implied
by fixture tests.
Keep runtime state and secrets out of Git. See docs/OPERATIONS.md for budgets,
process topology, recovery, and current authorization.

## Overwatch progress and intention

Project: `hapa-app-hapa-harness`.
Board: http://127.0.0.1:5181/?project=hapa-app-hapa-harness
Owner repository: [Overwatch Kanban](https://github.com/calderwong/hapa-overwatch-kanban).
Use the owner's API or `bin/overwatch-kanban.mjs` CLI; append events to the
owner-managed log, never rewrite historical lines. Read current state before
resuming; choose the first unfinished user outcome. At meaningful changes record
intention, decision, implementation evidence, blocker and next action. Move only
actively executing work to in_progress; preserve held or paused work. Update
docs/BUILD_STATE.md with the same substantive handoff. Separate fixture proof,
actual integration, technical acceptance and human acceptance. Card assignment
does not create new authority or imply a background worker is running.


## Independent backup, local analysis and dreaming — 2026-11-30

Backup and local analysis are separate durable queues. Neither requires a running
dream or completion of the other queue. Dream from available saved editions at
any time. Backup has priority and never invokes inference. Interpretation routes
through Hapa Harness local vision profiles, with no paid fallback; review local
outputs once in aggregate. Preserve accepted work, lane-specific stops, and
per-item lineage. Do not restart old coupled helpers or rebuild context after
every batch. See [the Dreamer integration contract](docs/DREAMER_VISION.md).

This supersedes conflicting serial-flow instructions. It does not resume workers,
reset historical requests, or claim a complete source inventory or backup.

## Loose Screws — default mode for large work

Attach parts firmly enough for dependent work, assemble the complete agreed MVP,
then align, tighten, and qualify the connected system. Optimize completion of the
accepted whole, including rework and model/coordination cost. Final requirements
and permission boundaries stay intact.

1. **Frame the whole.** Establish required user outcomes, important connections,
   indispensable constraints, and final acceptance. Resolve only uncertainties
   needed to choose the immediate build direction. Keep scope fixed unless the
   user changes it; do not add acceptance gates or infrastructure autonomously.

2. **Assemble to dependency readiness.** A part is attached when the real connection
   works at its seam and the next part can depend on it without a known false
   assumption. Use the smallest adequate existing check, inspection, compilation,
   or probe. A stub, disconnected UI, or always-success response is not proof.
   An attachment is a meaningful dependency, not every file or function.

3. **Check early only for a reason.** Resolve decision-changing uncertainty,
   establish a needed shared contract, repair an observed failure, or protect a
   changed authority/privacy/durable-data/cancellation/accounting/source-integrity
   boundary before consequential use. Do not build on a broken connection.
   Independent assembly may continue. Do not turn this exception into blanket
   full-suite testing after each edit.

4. **Defer finishing deliberately.** During assembly, batch related implementation.
   Defer exhaustive regression, broad review, production benchmarks, optimization,
   polish, and release work until whole-system fit unless a specific current
   dependency requires them. Record grouped finishing items once in the existing
   plan. A commit, compaction, elapsed time, or docs update is not a test trigger.

5. **Prove the assembled MVP.** All agreed required journeys must work end to end
   in the declared environment. Missing required behavior is not polish. Fixture
   evidence does not silently satisfy live acceptance. Once this gate is met,
   automatically enter tightening; the default task does not end at prototype.

6. **Tighten together.** Align shared contracts, fix related defects in batches,
   and perform the required integrated correctness, recovery, performance, UX,
   and release checks against the candidate. Reopen only affected assembly when
   a real mismatch appears. Optional new ideas stay outside the finish line.

7. **Reuse evidence.** Retain passes until relevant source, contracts, tests,
   configuration, dependencies, inputs, environment, or authority assumptions
   change. After a fix, rerun affected checks; broaden for concrete remaining
   risk or a required gate. Do not replay unchanged failed experiments. A retry
   needs a changed causal hypothesis and a discriminating result. A failed or
   insufficient experiment leaves its acceptance criterion open.

8. **Keep coordination light.** One current checkpoint holds phase, attached work,
   evidence, next connection, tightening items, and blockers. Resume from it and
   relevant changed sources after compaction. Keep mutable build history out of
   mandatory runtime instructions. Batch review, publication, board/catalog work,
   repins, and deployment at integrated boundaries or actual consumer need.
   Component agents stop at attachment readiness; the coordinator owns final fit.

9. **Lock honestly.** Complete the requested qualification and reconcile source,
   evidence, operating state, and the delivery claim. Use a supervised recoverable
   deployment when required and authorized. Continue through ready milestones
   without repeated human approval. If required external input is unavailable,
   report the exact blocked gate and do independent work; never invent busywork
   or fake completion. Stop when delivery is locked, or when a required gate is
   actually blocked and no authorized independent work remains.

This policy replaces conflicting local test-cadence rules when adopted; it does
not override platform/managed requirements. Small isolated changes may combine
the phases into one short pass. Full policy: `docs/workflows/LOOSE_SCREWS.md` v1.0.0.

## One Harness repository and visible checkpoints

Use `calderwong/hapa-harness` for Harness source and Pages. Before editing or resuming a lane, use the current canonical base and a verified task branch in that repository. Follow [Git and Remote First](https://github.com/calderwong/hapa/blob/main/docs/GIT_REMOTE_FIRST.md). Record the board item, base, branch, and read-back commit. Cloud/desktop delivery or an exported patch is not a sync receipt. If a checkpoint is unverified or a branch materially diverges, make that visible on the existing board and tell the owner when it cannot be resolved in the lane. Preserve running checkouts and private runtime data; never bypass the issue with a replacement repository, demo, or isolated main.

## Repository board attachment

Preserve the [binding](.hapa/board.json) and read the [board guide](docs/REPOSITORY_BOARD.md).
The [GitHub snapshot](https://github.com/calderwong/hapa-harness/tree/hapa-board)
is public and historical. Use Overwatch for current state and append task or
strategy changes there. Keep the private-only publisher held. Never edit the
generated branch by hand or export raw events, comments, memory or local evidence.
