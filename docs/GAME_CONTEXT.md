# Role-scoped game context

`game-context` prepares a fresh owner-filtered, tokenizer-measured context for
an exact project, match and role. The UI's **Game memory by role**, authenticated
`POST /v1/harness/game-context`, and CLI use the same application contract:

```json
{"mount_id":"MOUNT_ID","profile_id":"raon-nano","request":"Recall permitted match lessons.","view":{"mode":"participant","project_id":"hapa-versus","match_id":"MATCH_ID","role":"opponent"},"shared_namespace_ids":[]}
```

The ordinary mounted binding stays unchanged. The Second Brain owner receives
`participant_view` on each read and narrows its existing grant. An already scoped
participant binding cannot select a different role, match or project. The owner
filters mandatory records and candidates before ranking, including transitive
same-namespace and cross-namespace dependencies. Exact historical citations and
current source policy both apply; a later public replacement cannot release an
old private source embedded in a summary. Related IDs without an explicit source
revision resolve the source version before the derived record was created.

Unrelated permitted history remains available. Persona, commitments and required
corrections that the role may see stay mandatory. Selected shared sources retain
their owner, author, classification and revision. Context overflow refuses; no
silent truncation of required memory. Missing source lineage cannot be inferred
from arbitrary prose or image pixels: the game host must label its inputs and
preserve their source references and role restrictions.

The new compiler path accepts no author history, task state, corrections supplied
outside the owner, skills, tools, optimizer selection or native checkpoints. Each
call rereads the owner. Its view and effective policy bind the cache fingerprint;
no context cache is reused across a role change. The old author compiler still
refuses participant memory unless this explicit preparation path is selected.
Only metadata enters the Harness journal; canonical memory bodies stay with the
owner. Results do not authorize execution, remote export or game actions.

Preparation and scoped decisions are deployed on the original61237 supervisor.
Versus local commit43352c3 adds optional ModelDecider role binding and admission
fences. The normal browser still uses its existing61290 owner; headless scoped
qualification explicitly selects61237. Legacy decisions remain packet-only.

`game-role-bind` takes `{request_id,mount_id,project_id,match_id,seat,session_epoch,
role,expected_generation,shared_namespace_ids?}`. The existing journal persists
one role per Avatar/project/match/seat with CAS generations. An identical retry
returns its original receipt and cannot restore an old role. A role switch
cancels pending scoped requests and invalidates their contexts and results.

`game-role-decision` takes the existing v1 decision packet and deadline plus
`role_id` and `role_generation`. It validates the role against the exact Avatar,
match, seat and epoch; reads fresh filtered owner sources; compiles without
history/checkpoints; measures the exact messages including the output schema;
checks the pinned provider's observed loaded context; and makes at most one
model call. Owner source policy and role generation are checked again before
returning a proposal. A changed role/source suppresses the response, even if the
provider ignores cancellation. The game host still owns authoritative board
state, legal action validation, deadline and single-consumption admission.

`game-role-result` takes that same original input, checks its digest and current
role/source dependencies, and returns the retained result without inference.
Unknown interrupted admissions stay held. Ordinary `game-result` refuses scoped
results so it cannot bypass those checks. Bindings/results share existing
journal quotas; decision admission retains the1MiB/2event reservation. No native
checkpoint or previous author session is accepted by any scoped operation.

Activation requires private `role_context:{profile_id,context_window}` in the
game configuration. Its provider model must equal the pinned profile's served ID
and match the existing native status binding's loopback origin. The configured
and observed context must fit the measured wire. This introduces no automatic
model load, provider fallback, quota expansion or new process. The explicit live
binding uses the existing65536worker model, loaded once with its existing TTL.

Game decisions now attenuate the profile's context budget to at most8192tokens;
required records remain complete or refuse, and optional omissions are reported.
The fixed host budget cannot enlarge the registered profile or change author
conversation/file-task budgets. Exact wire measurement still includes the game
packet and output schema, and the receipt records both selection and wire totals.
This corrects the first live request's inherited49152file-worker budget:
48773input tokens timed out after120003ms, one dispatch, no model action admitted.
Its retained refusal is not retried or relabelled as a successful game move.
The changed-budget attempt used8672measured tokens (7733context,6mandatory,
2optional selected,12omitted), completed78308ms, but returned empty content and
66reasoning tokens. Its model action was also refused. The game HTTP path now
forwards the profile's pinned thinking/template variables, as the existing native
transport already does; tokenizer-only settings cannot constrain server behavior.
The third attempt with those fields still returned empty content (67138ms,
8672measured/8670reported input,67output including66reasoning). All three attempts
remain retained with no admitted model action. Source now also omits top-level
API reasoning effort for non-thinking profiles, matching native Pi transport;
this additional correction is not live-qualified. Receipts retain bounded shape
metadata only, never reasoning text. No further inference in this qualification
unit; normal UI and full game acceptance remain open.

Next qualify real model moves with the bounded game context and complete normal
UI integration. Do not paste author memory into the legacy packet or
claim completed T19/T29 from the source contract or synthetic transport proofs.

Qualification: the deployed preparation passed142Harness runtime tests; the
subsequent role-decision source passed147runtime tests plus6targeted checks
after the final interrupted-result/provenance additions. Tests include installed-owner disposable
DB/API preparation and actual pinned tokenizers; 21 owner tests cover coaching
secrets, cross-owner summaries, linked deck/screenshot records, historical policy,
shared history and refusal of grant widening/writes. All fixture identities and
synthetic source assertions remain labelled. Live Red preparation on61237 includes the saved review for post-match and excludes
it for opponent while retaining other permitted history; see
[the live metadata proof](../evidence/role-context-live.json). Human acceptance
and game-action dispatch remain separate. No new model call, download or grant is
needed to prepare context. Existing owner transport/transaction/tokenizer bounds
and Harness256MiB event cap remain; no new cache, DB, process type or timer.
