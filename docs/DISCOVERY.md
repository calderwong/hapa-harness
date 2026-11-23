---
title: Hapa Harness discovery and ownership
status: experimental-local-integration
source_owner: hapa-harness
updated: 2026-11-23
---

# Hapa Harness discovery and ownership

Hapa Harness serves Calder and a mounted Avatar through one local supervisor:
an instruction becomes a durable task/turn, native execution stays separately
owned, and the user can inspect progress, source capture and verified artifacts.
This is an experimental local integration, not the complete v0.2 release.

Begin with Hapa's Shared Grounding and Agent Start, then this repository's
README, AGENTS and current BUILD_STATE. The source manifest is `hapa-node.json`.
The private repository is https://github.com/calderwong/hapa-harness .
The source root is
`/Users/calderwong/Documents/Codex/2026-11-23/files-mentioned-by-the-user-hapa/outputs/hapa-harness`.
The original specification folder is separate and remains unchanged.

## Use and recovery

Run `npm start` in the source root for an unconfigured loopback instance, or use
the existing authorized supervisor at http://127.0.0.1:61237/ . Do not launch a
second instance over its state. `node src/cli.mjs capabilities` reads exact current
bindings; `node src/cli.mjs snapshot` reports durable tasks and source commitment.
Private owner/model bindings remain under `.runtime/private`, excluded from Git.
Unknown outcomes hold rather than repeat effects. The README documents exact
UI/API/CLI controls, permissions, dependencies and recovery behavior.

## Native ownership

- Harness owns operational task state, admission, dispatch fences and UI/API/CLI.
- Second Brain owns canonical Avatar memory and immutable source capture.
- Avatar Builder owns stable visual identity and its native authoring surface.
- Pi0.80.2 owns the integrated native agent loop and checkpoint semantics.
- Overwatch owns task intention/progress, through project`hapa-app-hapa-harness`:
  http://127.0.0.1:5181/?project=hapa-app-hapa-harness .
- Overwind subscriber acknowledgment is separate from canonical source commit;
  no subscriber delivery is claimed.

## Discovery records and freshness

Wiki node path: `Nodes/Existing/hapa-harness.md`. The narrow Second Brain
`node_registration.py` owner route binds that source to this native manifest.
The local registration is discovery metadata, not automatic service activation,
canon promotion or publication of the private repository/corpus. No telemetry
autostart definition or public Hapa Awesome registration is installed.

`docs/second-brain-index.json` selects this brief, OPERATIONS and BUILD_STATE for
the existing scoped protocol catalog. Owner apply and independent check/readback
receipts determine whether these projections are current. A source file change
makes a projection stale until the next explicitly scoped update. Existing
unmanaged records must not be overwritten to force registration.

## Qualification boundary

The current61test suite and bounded native conversation/file-task evidence are
recorded in BUILD_STATE and evidence files. Required live shared namespace/game
routes, performance/persona matrices, real optimizer improvements, hard-kill
containment, independent backup/restore and human acceptance remain open.
The optimizer stage engine is implemented; no qualified production reviewer
host is configured, so automatic reviews and promotion remain disabled.

This node copies no model weights, media or private owner corpus. Packaging
retains exact upstream license/notice attribution; see UPSTREAM_PROVENANCE and
PACKAGING. Git publication is private and separate from runtime readiness.
