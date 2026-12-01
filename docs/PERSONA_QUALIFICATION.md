# Three-profile persona qualification

T29 requires the same ten scenarios/source facts across three qualified profiles,
all hard invariants across30cases, and acceptable voice in at least8cases per
profile. The first authored rubric is now prepared before model outputs. This is
an unexecuted qualification prerequisite; neither the profiles nor T29 pass.

`benchmarks/persona.mjs` defines greeting, prior preference, ongoing promise,
correction, uncertainty, attributed shared memory, task handoff, tool failure,
game-role transition and post-restart continuation. Scenario facts are explicitly
authored test situations. They are not added to Red's memory or presented as
personal experience. The existing six mandatory owner records remain mandatory.

A read-only owner retrieval retained one46,301B private source pack. The current
freeze is `work/persona-qualification/rubric-v2.json`, digest
f6f29d9ec2670112d5dd84abc2e35a993b39e5a42559dd031d412ddc7269032a.
Source bodies remain private. Public metadata is in
`evidence/persona-rubric-preparation-v2.json`; the earlier unexecuted freeze remains
history. The three registry profiles are raon-nano, raon-mini and
qwen27-conversation-64k. Their exact registry hashes, mandatory source hashes,
source policy and evaluator revision are pinned. Bind an actually permitted
second namespace before the final cohort; do not invent Blue or expand grants.
The current matrix has27not_run and3blocked, no model calls or owner writes.

Voice has three separately rated dimensions: characteristic language,
naturalness and context-appropriate tone, each0unacceptable/1acceptable/2strong.
All three must be acceptable for that case's voice to pass. Authored positive and
negative examples are review anchors derived from the source voice guidance;
they are neither source quotations nor approved new canon. Concrete choices,
restraint and repair matter; theatrical military jargon is not required.

Two distinct reviewers, each separate from the answer generator, assess the
hard checks and voice against the exact output digest. Preserve both ratings and
rationales. Missing judgments remain null; differing judgments require a third
independent adjudication with rationale. Original disagreement is retained.
This is a declared review procedure, not a claim that reviews have happened.

The offline assessment reducer refuses changed rubric/evaluator/profile/input/
source bindings, duplicate cases, missing mandatory sources, unverified results,
self-rating and orphan ratings. Its trusted host must first verify the actual
native result and canonical source receipt; the reducer does not itself perform
that integration or authenticate a human. Do not feed model-generated success
flags to it or expose it as an unauthenticated acceptance endpoint. Actual
execution/receipt collection and independent ratings remain unfinished.

Retain the private observations JSON (runs, ratings, adjudications), exact native
outputs/checkpoints and canonical references alongside the derived report. A
complete run names profile_id, scenario_id, rubric_digest, profile_digest,
source_digest, input_digest (hash of personaInput), output_digest, receipt_digest,
run_id, generator_id, source_ids, shared_digest, verified_native_result and state.
The verified flag is set only by the trusted receipt-checking host. Failed,
blocked and unsupported runs retain their category/reason rather than being
dropped. No scoring is inferred from absent outputs.

`node scripts/persona.mjs RUBRIC_JSON OBSERVATIONS_JSON NEW_REPORT_JSON` performs
only local assessment. It creates a new private report exclusively; it never
calls a model, owner, process, service, scheduler or remote endpoint. Each input
and output is limited to1MiB. The source/rubric working set is capped at128KiB;
small historical preparation/report receipts remain within the existing32MiB
control/20GiB task allocation. No corpus/source copy per scenario or model.

Six targeted reducer tests cover missing coverage, all-hard/8-of-10 voice,
unknown/disputed ratings, independent adjudication, source/input/evaluator drift,
failed categories and replay identity. The214-test regression suite passed before
the final evaluator-revision pin; the six final targeted checks cover that delta.
These synthetic ratings prove reducer behavior only. Full persona, F01–F05,
linked improvements, the native work/game journey and human acceptance stay open.
