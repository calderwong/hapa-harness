# Hapa Harness
Read README.md and docs/BUILD_STATE.md first. Source requirements remain in
/Users/calderwong/Desktop/hapa-harness; do not alter those originals.
One supervisor, one application contract. Keep fixture and real integrations
separate. Second Brain owns canonical memory. Never create a fallback memory DB.
Run npm test after coherent runtime changes. No model/paid calls, downloads,
service restarts or live owner writes are implied by fixture tests.
Keep runtime state and secrets out of Git. See docs/OPERATIONS.md for budgets,
process topology, recovery, and current authorization.

## Overwatch progress and intention

Project: `hapa-app-hapa-harness`.
Board: http://127.0.0.1:5181/?project=hapa-app-hapa-harness
Owner root: `/Users/calderwong/Documents/Codex/2026-05-27/can-you-generate-me-some-concept/hapa-overwatch-kanban`.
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
every batch. See [the implementation and operating contract](/Users/calderwong/Documents/Codex/2026-06-29/can/hapa-dreamer/docs/INDEPENDENT_PIPELINES.md).

This supersedes conflicting serial-flow instructions. It does not resume workers,
reset historical requests, or claim a complete source inventory or backup.
