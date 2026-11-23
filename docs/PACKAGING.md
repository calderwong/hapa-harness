# Source package and configured integrations

The private Git repository is the source deliverable. Clone it into one project
folder and run `npm start` with Node24+ supporting `node:sqlite`; the tested host
uses Node25.2.1. The baseline fixture supervisor uses only built-in modules.
`npm test` invokes local disposable tests; installed-owner/tokenizer/SDK tests
report skips if those separately installed dependencies are absent. Inspect skips
before interpreting results as equivalent to this machine's qualification.

Native and owner integrations are opt-in. README documents each private config
binding. Their source paths, exact IDs, policy/grants and model artifacts must
resolve on the destination machine. The current Pi adapter expects the separately
installed0.80.2 SDK under its declared `PI_ROOT`; it does not install or upgrade it.
Context profiles pin tokenizer/template artifacts and refuse mismatches. Provider
aliases, missing owners and missing namespaces are unavailable, not empty stores.

`integrations/owner-patches` preserves the source changes for the existing owners
with their revision evidence. Apply only through each owner's authorized change
and recovery procedure, preserving unrelated work. Do not treat a patch bundle
as a grant to overwrite an owner, copy its database, provision memory, widen access,
start a fleet or resume paused jobs. Private runtime configs and `.runtime` never
belong in Git or a portable public archive.

See [upstream provenance](UPSTREAM_PROVENANCE.md), the exact notices in `licenses`,
and `evidence/upstream-notices.json`. This package contains no model/runtime
redistribution and does not certify third-party binary distribution rights.
Full release packaging still depends on the remaining model/lifecycle, owner,
backup, registration and acceptance outcomes recorded on Overwatch.
