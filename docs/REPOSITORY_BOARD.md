# Repository-linked work board

[Open the GitHub board](https://github.com/calderwong/hapa-harness/tree/hapa-board)
to read current Kanban, proposed development strategies and task provenance.
This private repository's access controls also protect the board.
The [portable binding](../.hapa/board.json) identifies the canonical owner and
machine-readable state. `hapa-board` has its own publication history; `main`
remains source code. Clone that branch to keep its JSON, readable Markdown and
standalone HTML viewer. GitHub shows HTML source; download it to use the viewer.

On the owner's Mac, [Development order](http://127.0.0.1:5181/?project=hapa-app-hapa-harness&view=strategy)
adds saved, attributed plans beside Kanban. Choose or compare strategies, clone
one, change order/rationale and save a new revision. Probes are distinct from
full delivery; dependency-order warnings remain visible. A preferred proposal
is not human acceptance, a permission grant or a task-status change.

Overwatch's existing managed service publishes approved task/strategy fields to
`hapa-board` after source changes. It checks every 15 seconds after the prior
unit, with explicit source timestamps, immutable Git commits, bounded retries
and pause controls. This is near-live while the owner/network are available;
GitHub refresh is required. Source freshness is visible in each edition.
Private raw events, comments, local evidence paths and memory are excluded;
verification counts/assertions do not expose the underlying private proof.

Hapa policy: `hapa.repository-board-policy/v1`, canonical Wiki
`Operations/Hapa Repository Board State.md`; front-door
`docs/REPOSITORY_BOARDS.md`. Implementation owner: Overwatch Kanban,
`docs/REPOSITORY_BOARDS.md`, `bin/repository-board.mjs`. The manifest grants no
access and does not automatically start a publisher on cloned machines.
The Harness pilot does not imply fleet-wide synchronization.
