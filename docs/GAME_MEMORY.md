# Avatar identity and source-linked game memory

## Check a second namespace before mounting

Use **Check another Avatar without loading records** or send the exact
`avatar_id` and `namespace_id` to authenticated `POST /v1/harness/memory-scope`.
The private CLI operation is `memory-scope`. It asks the current reader for
both namespace heads with a cursor beyond admissible record sequences.
It rejects any returned record, mismatched holder, changed policy or
different trust domain. Each head is an owner snapshot. A positive response
establishes no permission to speak, retrieve a particular record or write.
Use a separately authorized reader per speaker. The same head check fences
prepared context against policy or source changes during tokenization.

## Check a private NPC roster

The operator can inspect the two configured Versus seats in **Private NPC
roster**. **Check roster** shows the configured order. **Preview swapped
seats** reverses the preview only. Neither operation starts a game, sends an
inference request, changes an active role, reads a memory body or writes to an
owner. The same authenticated operation is available through
`POST /v1/harness/npc-roster` and `node src/cli.mjs npc-roster`. Supply
`{}` or `{"swap":true}`. The response has schema `hapa.npc-roster/v1` and two
`seats`, each with `seat`, `participant_id`, `avatar_id` and `identity_revision`.

Keep private configuration and all test data outside the public source. Set
`HAPA_HARNESS_NPC_CONFIG` alongside `HAPA_HARNESS_GAME_CONFIG` only for a
supervisor intended to resolve this pair. The optional roster file is a private
same-user JSON file (mode 0600, at most 8192 bytes). Its required field is
`actors`, an array of exactly two entries in A, B order. Supply these fields
for each entry.

| Field | Required source |
| --- | --- |
| `participant_id` | An admitted game participant or the Avatar's own admitted ID |
| `avatar_id` | An admitted Avatar and its exact Avatar Builder index ID |
| `owner_config` | Absolute private file path to an existing AvatarOwner reader configuration for that Avatar |
| `namespace_digest` | Verified Second Brain namespace digest from owner discovery for the same namespace and Avatar |

Keep both actors in the same integration mode. Never mix a disposable fixture
and a live owner. Do not construct these pins from display names or model IDs.
On every check Harness resolves both compact Builder records and asks each
owner for one bounded discovery page starting after the namespace prefix
without its last character. The namespace digest pins the original provision,
including its trust domain. A missing match in that page is unresolved.
Reconcile an actual owner or index change privately before changing a pin.
No owner paths, namespace pins, record bodies or provider settings are returned.
The pair gives no player access grant and does not authorize recall or control.

## Check private encounter recall

The optional `audience_file` in the roster is an absolute path to a same-user,
mode 0600 JSON file of at most 32768 bytes. The trusted host owns the current
session and operator-approved record pins. No API sets this file. The game
must authenticate the player, verify seat ownership, advance the session epoch
on changes and atomically replace the current snapshot. A browser-supplied
player name is insufficient. The live game bridge is still pending.

| Field | Scope |
| --- | --- |
| `schema` | `hapa.npc-audience/v1` |
| `project_id`, `match_id`, `session_epoch` | Current game, match and nonnegative host generation |
| `seats` | A and B mapped to distinct roster Avatar IDs |
| `grants` | Up to 16 unique grants, each with `grant_id`, `player_id`, `speaker_id`, `listener_ids`, `role` and `records` |
| `listener_ids` | Sorted unique addressees drawn from the player and the other Avatar |
| `role` | `coach`, `opponent` or `companion` |
| `records` | Up to eight exact, unique `record_id`, `sequence`, `digest` triples from that speaker's namespace |

Use `node src/cli.mjs npc-recall-check` or the authenticated
`POST /v1/harness/npc-recall-check` with only `grant_id` and `session_epoch`.
These return a count and status. `no_pins` skips owner retrieval.
`withheld_or_unresolved` means at least one pin did not qualify. This check
cannot establish that any other record exists or that the Brain is empty.

For each private read, the Brain filters the participant view by project,
match and the role computed by `npcRole` from the player, speaker, listeners
and knowledge role. Harness reserves that selector against raw game-context
requests. The selector confers no authority. Harness separately checks the
trusted host grant, namespace, principal, current record digest and direct
event source. Only private direct observations with exact single-player
addressing and an exact audience are eligible. Summaries, parent or related
record chains, hidden sources and earlier revisions stay out. The reader
handles short sequence ranges inside Harness. An owner page may contain
additional rows when an earlier revision has been superseded. Only exact
approved matches reach the private consumer.

The consumer prepares output in memory. It must never deliver or write from
inside the callback. Before returning its result Harness checks the audience
again and independently rereads identity, current owner policy and records.
A seat change, stop, failed read, owner revision or withdrawal blocks pending
output. Already delivered information cannot be recalled. This adds no memory
writer, background sync or model call. Live authentication and consent remain
separate from disposable test evidence.

## Prepare one speaker's view

A host may add a `perspective` to a private audience grant. It supplies a
`state_revision`, up to 16 seat-visible `facts` with only `id` and `text`, and
`dispositions`. The latter name exact pinned record IDs, a `review_revision`
and the status `withheld`, `disputed` or `superseded`. Excluded pins are
removed before the owner request. Missing evidence stays unknown. A new
encounter with no memory pins may use its explicit game view after a fresh
identity and namespace check. The host must determine visibility before
supplying facts.

The optional `relationship` is a separate, deliberately reviewed pin with
`record_id`, `sequence`, `digest`, `target_avatar_id` and
`projection: "reviewed-metrics/v1"`. Its target must be the other Avatar and
an addressee. Harness checks the current Second Brain record written through
Builder against its precise source identity and direction. Only trust, tension
and loyalty for an active perspective enter the view. No reason, name, free
form Mind field, inverse edge or personal history is imported. A numeric score
describes what this speaker thinks. It cannot establish a reciprocal feeling.

The in-process speaker adapter maps memory references back to source receipts
privately. Only `delivery` (speaker, exact listeners and text) goes to a host
for routing. Keep the citation receipt internal. The game must validate the
current audience before delivery. The authenticated `npc-perspective-check`
CLI and API take a grant ID and session epoch like the recall check. They
report identity, game revision, counts and evidence states without dispatching
a model. These checks do not establish a model's ability to keep confidence.

## Talk privately with one or two Avatars

A private roster with a host-owned audience file can explicitly opt into
dialogue with `"dialogue":true`. Leave this off for read-only checks. The
operator must have an approved local game provider for each participant.
Opening the panel sends no prompts.

In **Private NPC dialogue**, enter the host session epoch and one to four
grant IDs in speaking order. Each grant needs a perspective for the same
game revision. For a two-person conversation, alternate the speakers. Leave
the player message blank for an Avatar to open. For a player to join, use
new grants that address the player. A one-grant exchange can address just
the player. The panel shows only player-addressed lines. **Interrupt to
join** cancels pending generation and keeps the edited player message for
a separate send. **Stop** ends the exchange. Neither control starts a retry.

The authenticated POST and CLI operation `npc-dialogue` accepts
`request_id`, `session_epoch`, ordered `grant_ids`, optional `text` (2,000
bytes) and `deadline_ms` (1,000 through 60,000 for the entire exchange).
Use a private input file for CLI text. Use `npc-dialogue-stop` with the same
request ID and a reason of `interrupted` or `stopped`. Each send needs a
fresh request ID, including after a lost connection. The journal consumes
the ID before inference and saves local counts and digests without the
conversation. A canceled or uncertain exchange has no transcript replay.

Only the last addressed line can cross seats. Host, audience, owner and
provider checks fence delivery. Changing the audience or a speaker's role
requires a fresh exchange. The local model must return a complete JSON
reply with text (1,200 bytes) and citations. Harness refuses extra actions,
raw prompt echoes and invalid references. These structural checks cannot
qualify a real model's discretion or verify the truth of its answer. Text
creates no game effects or automatic memory writes.

## Review an encounter in a disposable owner

**Private NPC memory review** is available only in an isolated fixture with
its own journal and a separate single-Avatar writer. Choose a source record
and an observation, interpretation or preference. An observation uses the
source text unchanged. An interpretation is saved as a generated proposal.
Review the subject, speaker, listeners, source, purpose, retention and exact
text. **Approve this preview** and **Reject draft** are separate actions. Edits invalidate the
preview. Withdrawal appends a tombstone and blocks later reads. It does not
erase the original history or reclaim earlier copies.

The authenticated CLI and POST operations are `npc-proposal-preview`,
`npc-proposal-decide` and `npc-proposal-status`. Use a private input file
with the CLI's `--file` option for drafts. Never include personal records in
arguments, fixtures or developer evidence. Preview requires a request ID,
record ID, kind and, for interpretation or preference, text. Decisions require
a request ID, proposal ID, preview digest and action. Status takes the
proposal ID and returns a receipt without draft content.

On uncertainty, inspect status. If pending, preview the identical draft
again. If an approval or withdrawal is unconfirmed, use **Reconcile**.
The owner must confirm the original operation. After a withdrawal, the Brain
withholds the tombstone from ordinary lookup. Recovery then checks the
advanced owner head and asks for the same operation with its original,
now-stale expected head. Only the exact already-committed receipt is accepted.
A missing receipt stays unresolved. Never create a second proposal to fix a
lost acknowledgment.

The private fixture binding `HAPA_HARNESS_NPC_PROPOSALS_CONFIG` pins the
disposable writer, namespace digest, exact audience scope, purpose
`encounter-memory` and retention `until-revoked`. This mode requires
the isolated test root and refuses live bindings or the existing post-match
writer. The integration example in
[the perspective test](../test/npc-perspective-integration.test.mjs)
uses fictional data only. The review state stays in the private journal.
Only opaque receipts enter its local event stream. No sync is enqueued.
An approved proposal remains distinct from a reviewed Builder relationship.

## Review one direction of a relationship

Only in the isolated owner fixture, configure
`HAPA_HARNESS_NPC_RELATIONSHIPS_CONFIG` alongside the proposal binding.
The [fictional setup](../test/npc-relationship-fixture.mjs) pins the
original `proposal_config`, a separate Builder `writer`, one existing
private `relationship_id` and exact `target_avatar_id`. No live owner
binding is accepted. Enter the approved proposal ID in the relationship
panel, inspect the current direction, edit trust, tension or loyalty and
preview before approving or rejecting. Each score is an integer from −10
through 10. A correction or dispute needs a new review of the same source.

The authenticated `npc-relationship-inspect` operation returns the current
revision and version digest for a proposal. `npc-relationship-preview`
requires a fresh request ID, proposal ID, version digest, change
(`apply`, `correct` or `dispute`) and all three metrics except on dispute.
`npc-relationship-decide` takes a fresh request ID, review ID, preview
digest and action (`approve`, `reject` or `reconcile`). Inspect
`npc-relationship-status` with the review ID after a lost reply. Reconcile
an uncertain write before making another change. The original Builder
revision and exact owner receipt govern recovery.

Builder replaces a complete projection at an expected revision. Harness
constructs it in memory from the existing owner snapshot, edits one edge
and checks the returned projection and one changed Brain record. The
opposite edge stays independent. The private journal links the event,
source pins, reviewer and correction chain. Player narrative never enters
the relationship. A new edge revision stays withheld from dialogue until
the host explicitly reviews the new pin. A dispute remains a dispute.
No relationship approval grants access to another owner or changes lore.

## Inspect both directions after a game

In **Private relationship history**, supply the current epoch and two reciprocal
grants for the same player and position. The authenticated `npc-history`
operation takes `session_epoch` and `grant_ids` in either order. The result
sorts by seat. The writer side shows the current revision, visible changes,
source and proposal revisions, and outstanding reviews. A separate owner
controls the reverse direction. Its reviewed scores can be available even
when its history and proposal counts are unknown.

This is a private, on-demand read. It omits narrative, record keys and
personal identifiers. The view covers at most 12 changes and 12 outstanding
items drawn from the last 128 local journal objects. Check `truncated` before
interpreting a count. On a fresh read, a withdrawn proposal cannot authorize
a historical score or a fresh dialogue prompt. A retained owner record or an
old grant alone cannot restore the score. This does not undo past disclosures.

## Connect a private game host

Use [NpcGame](../src/npc-game.mjs) in the trusted game process with an
explicitly enabled host and authenticated Harness transport. Its default
is off. [The private Versus example](../test/npc-versus-integration.test.mjs)
binds existing headless Versus modules to [versusNpc](../src/npc-versus.mjs).
The caller supplies the authoritative session, generation, exact granted
scope, identity and controller revisions, current bot, already agreed
other plan and choice handler. Only set `confirmable` at a private planning
boundary where this host owns the seat. This adapter does not attach to
online, desktop or public browser play.

1. Call `observe()` for the current seat view and choices. The trusted host
   pins the match, seat, player, role, listeners, identity and state through
   `npc-position-check`. It supplies a grant and epoch plus a digest of the
   exact scope, identity revision and game state fingerprint.
2. Use `talk()` for a bounded exchange beginning with that grant. The host
   must advance its authoritative audience snapshot when a position changes.
   Using `stop()` also invalidates a pending move.
3. Use `propose()` for one game decision. Only game observations and options
   go to the existing decision model. A conversation cannot submit a plan.
   The host verifies the selected keys and generates the explanation from
   the matching options. The ordinary heuristic fills unselected decisions.
4. After reviewing the pending proposal, pass just `request_id` and
   `preview_digest` to `confirm()` within 60 seconds. New proposals,
   conversational turns, a stale host or changed owner invalidate the ticket.
   The game repeats its legality check and resolves the tick through its own
   rules. The receipt identifies the accepted plan and replay tick by digest.
   A lost acknowledgment requires checking that replay. Tickets are consumed
   before dispatch, have no automatic retry and do not survive restart.

The [Tidewalk fixture](../test/npc-game.test.mjs) illustrates the same
interface for another host. It uses a synthetic transport. The Versus test
runs the real rules and a private disposable supervisor with scripted model
answers. Neither proves a live player's acceptance.

## Source-linked post-match review memory

The explicit `game-memory` path retains a completed Red game review through
Second Brain. It first commits the exact review and producer receipt as a
canonical source event, then appends an Avatar memory record classified
`generated_proposal`. It never turns the model's interpretation or the host's
claimed result into independently verified facts, accepted lessons or hard canon.
The game host remains responsible for legal actions, outcomes and claim checks.

## User path and authority

Read a completed review using **Saved game results**. For a Red review, choose
**Retain review in Red's memory**, then **Continue memory sync**. Each press
performs one bounded source sync or memory reconciliation step; there is no
automatic queue, timer or retry. Existing pending source events are processed in
order. The UI shows source and memory commitment separately.

API and CLI share the same operations:

```sh
node src/cli.mjs game-memory '{"request_id":"NEW_INTENT","mount_id":"RED_MOUNT","review_id":"REVIEW_ID","request_digest":"ORIGINAL_REVIEW_INPUT_SHA256"}'
node src/cli.mjs game-memory-step '{"job_id":"RETURNED_JOB_ID"}'
node src/cli.mjs game-memory-status
```

The write operation accepts references only, never user-supplied memory text.
The saved review must have completed successfully, belong to the mounted Avatar
and match its exact digest. Current read policy and participant/capsule admission
are checked again. A new mount may be supplied to `game-memory-step` after an
explicit remount; its Avatar and namespace must match the original job.

The ordinary Avatar binding stays read-only. A separate private mode0600 binding
uses `HAPA_HARNESS_GAME_MEMORY_CONFIG` (or the equivalent `startServer` option).
Its fields are the standard owner transport fields plus exact `avatarId`:
`python`, `script` (owner `avatar_memory.py`), `accessFile`, `db`, `namespaceId`,
`principalId`, `integration`, `avatarId`. No namespace is provisioned. The game,
read owner, capture owner and write owner must agree on the exact mounted identity.
Without all bindings, the operation refuses as unconfigured.

Calder explicitly approved the prepared separate Red write binding in this chat
after being told the current binding had no write grant. This grant persists for
the same task: explicit post-match reviews in `avatar:red-reaper`, as source-linked
generated proposals, within the existing32MiB namespace cap. No hard-canon or
other-Avatar writes, automatic schedule or quota increase was granted. The prepared
private files are under `work/proposed-game-memory/`; activation and live proof
are recorded in BUILD_STATE. Never treat preparation alone as deployed permission.

The host write binding marks these records as imported source material, preserving
the actual model/provider receipt in content. A generated review is not a new
authenticated human statement. Records share within the Hapa domain under
`project_id:hapa-versus`, the specific `match_id`, and `allowed_roles:[post-match]`.
Author conversation can retrieve them; an opponent role cannot import them into
that match. This does not qualify T19's complete coaching/screenshot/resume matrix.

## Durability and storage

One durable job is keyed by namespace and review ID; changed content conflicts.
Canonical source commitment precedes a prepared immutable memory append request.
The request preserves the owner's original sequence/digest CAS. After uncertain
acknowledgment, lookup recovers the exact record before another append is considered.
Conflicts remain held; there is no blind rebase or overwrite. Three append attempts
are the lifetime limit, and explicit steps do not reset it. Repeated completion
returns the saved record reference. Subscriber acknowledgement remains separate.

The supervisor uses its existing local journal and aggregate256MiB/10000pending
event cap. Each review-memory job reserves2MiB/4events for the bounded source,
immutable prepared request, journal/WAL updates and reconciliation. The original
game result stays in its existing object; the job references its digest. Unknown
jobs keep their reservations. Successful commit releases unused space. The owner
enforces its existing namespace/capture caps. No database, media, model or backup
copy is created by this feature; no existing evidence is pruned.

Production process graph reuses `OwnerCommandTransport`: one explicit Python
owner command, isolated flags/environment, no shell, descendants, GUI or retries,
15s deadline plus750ms kill grace, bounded262KiB input/512KiB output. Calls are
serial behind the application owner boundary. The stage adds no supervisor timer
or provider call. Existing service shutdown owns the optional writer transport.

## Evidence and remaining integration

`test/game-memory.test.mjs` uses the actual installed Second Brain owner against
one disposable database, a synthetic review provider and a32MiB fixture ceiling.
It proves ordered source/memory commitment, lost append acknowledgement and
restart reconciliation, one exact memory record, canonical source readback,
conversation retrieval, opponent exclusion, policy-change refusal, unconfigured
and foreign-Avatar refusal. It does not claim live Red writes or complete gameplay.
`evidence/game-memory-runtime-tests.txt`:142passes,0skips,29.611s.

Game HTTP source events now name `participant-game:http/v1`, correcting the
inherited Pi worker label for future events. Existing historical events are not
rewritten. Native Pi events retain their actual worker identifier.

The complete T29 journey still needs live model/game/owner evidence and the
other release gates; a retained review by itself does not satisfy it. The original
Versus milestone says its34-Tick match was heuristic-controlled and its later
model-assisted111-Tick run was unfinished. Keep those distinctions in any review.


Live activation and continuity are recorded in `evidence/postmatch-memory-live.json`:
404aa38 on61237, one49-Tick heuristic game with verified terminal replay, one local
Qwen review, canonical source405, generated-proposal memory1087, and a Mini answer
that cited the source and retained uncertainty. Source events through418 committed;
subscriber delivery remains separate. This used exactly two model calls and one
76753B retained qualification root. The separate61290 supervisor was untouched.
The gameplay was heuristic-controlled, not model-controlled; broader T19/T29 and
full release acceptance remain open. The approved writer is active with the
32MiB cap and unchanged ordinary read binding; no repeated grant is needed for
this same scoped task unless revoked or materially changed.

## Normal game result UI

The Versus result screen now exposes Review this match, Check saved review,
Retain proposal in Red’s memory and Continue memory sync as separate actions.
The consumer wrapper accepts only the same closed Red role session; match, seat,
identity revision, review ID and original digest remain bound. Review intents
survive pre-admission interruption and cannot be redispatched automatically.
Scoped saved-result reads include any existing memory job metadata, so reload
recovery can distinguish pending source, pending append and committed memory.
No arbitrary mount, job, namespace, memory text or author route is forwarded.

The page verifies the terminal replay before review and supplies bounded public
result/statistics and explicitly partial controller attribution. It retains at
most8 metadata-only recovery shortcuts,8192bytes total, in existing browser
storage; no source body, replay, token or review text is copied there. Full storage
refuses new admission; removing a shortcut is explicit and retains owner records.
Pending memory operations must be resolved first. No automatic model load, retry,
source sync, append, worker or timer is added. This fits existing32MiB control and
256MiB Harness limits; reviews use existing1MiB/2event and memory2MiB/4event holds.
The wrapper is deployed0619270 on61237. Real browser recovery survives reload.
One normal34-Tick review reached its120sdeadline; no proposal or new memory write
resulted. See evidence/role-postmatch-browser-review.json. Normal UI publication
and return conversation remain unqualified; the earlier headless proof is separate.


Scoped UI reviews use `compact-v1`: the same cited fields, at most one entry per
array (two uncertainties),120characters per bounded string, a140-word instruction
and768output tokens. Unsupported tactical claims stay empty/uncertain. The owner
validates compact bounds locally and rejects a provider length cutoff even if its
JSON happens to parse. Receipts identify format and response byte counts without
retaining hidden reasoning. Full competition review limits remain unchanged.
The retained120s UI timeout had1858prompt tokens and about12s prefill; the remaining
108s was generation, with exact usage unknown. See role-review-timeout-diagnosis.json.
No automatic retry or source/memory write follows a timeout.


Harness now lists committed Red review memories under **Saved game results**.
**Discuss this review with Red** checks a fresh Red mount and prepares a new
conversation referencing the exact saved record. Refresh preserves the draft;
**Send to Red** is the separate inference action. Prior conversations remain saved.
The compact review of retained browser match mx4j74lv completed in50.7s with
915input/133output/0reasoning tokens. Its generated proposal committed as1088,
linked to canonical source443; exact owner readback and retrieval passed.
This API qualification preserves the original UI timeout and does not claim the
full rendered review/publication journey or human acceptance.

The return step was also exercised in the actual Harness browser: select the new
record, prepare a fresh draft, refresh without reviving old history, and Send.
Automatic Mini answered with the win, preserved controller uncertainty and kept
the older loss separate. See role-return-ui-live.json;14queued Red events/54361B
captured through457, subscriber acknowledgment still not_dispatched.
