# Repository-linked work board

The Harness source repository and its [board branch](https://github.com/calderwong/hapa-harness/tree/hapa-board)
are public. The [December 4 snapshot](https://github.com/calderwong/hapa-harness/tree/9ee131fde18e3c1a07f032af28563a660a3e80d3)
records the source watermark at 02:52:38 UTC. Its Markdown, structured JSON and
portable HTML viewer describe work at that cutoff. The [portable binding](../.hapa/board.json)
records the project, repository ID, snapshot revision and publication hold.

Overwatch Kanban owns the current project, `hapa-app-hapa-harness`. Use that
owner for task status, source evidence and strategy changes. The historical
branch can lag the owner even when its files load successfully.

On the owner's Mac, [Development order](http://127.0.0.1:5181/?project=hapa-app-hapa-harness&view=strategy)
adds saved, attributed plans beside Kanban. Choose or compare strategies, clone
one, change order/rationale and save a new revision. Probes are distinct from
full delivery; dependency-order warnings remain visible. A preferred proposal
is not human acceptance, a permission grant or a task-status change.

## Publication hold

The publisher requires the expected numeric repository ID and a private
destination. Harness is public, so the publisher must hold before any write.
Keep the hold in place. Any future public edition needs a separate audience
and field review. Keep raw events, comments, owner bindings, test records,
memory and local evidence with the private owner.

Hapa policy: `hapa.repository-board-policy/v1`, canonical Wiki
`Operations/Hapa Repository Board State.md`; front-door
`docs/REPOSITORY_BOARDS.md`. Implementation owner: Overwatch Kanban,
`docs/REPOSITORY_BOARDS.md`, `bin/repository-board.mjs`. The manifest grants no
access and does not automatically start a publisher on cloned machines.
The Harness pilot does not imply fleet-wide synchronization.
