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

Game decisions attenuate the profile's context budget to at most8192tokens;
required records remain complete or refuse, and optional omissions are reported.
Author/file-task budgets are unchanged. Exact wire measurement includes the game
packet and output schema; receipts record selection and wire totals. Non-thinking
profiles omit top-level API reasoning effort while retaining pinned template
variables, matching the established native transport. Response diagnostics retain
only bounded shape/count metadata, never reasoning text as an action.

Live attachment is proven for one Tick through the actual Versus controller and
rules:4commands including2destinations,8666measured=reported input tokens,
52output/zero reasoning,64506ms, legal admission and replay verified. Duplicate
use, changed state and saved-result lookup after switching to coach were rejected.
See [live evidence](../evidence/role-game-live.json). Three earlier failed attempts
remain in the handoff/evidence, including the ineffective template-only correction;
they were not retried under their consumed request IDs or reported as success.

Next attach this role-bound controller through a deliberately configured narrow
host route in the normal Versus UI. Its existing61290default stays unchanged;
headless qualification explicitly used61237. One Tick is not a complete match,
normal UI journey, fullT19/T29 or human acceptance. No additional owner grant,
model download, automatic model loading or background worker is introduced.

Qualification: the deployed preparation passed142Harness runtime tests; the
subsequent role-decision source passed147runtime tests plus6targeted checks
after the final interrupted-result/provenance additions. Tests include installed-owner disposable
DB/API preparation and actual pinned tokenizers; 21 owner tests cover coaching
secrets, cross-owner summaries, linked deck/screenshot records, historical policy,
shared history and refusal of grant widening/writes. All fixture identities and
synthetic source assertions remain labelled. Live Red preparation on61237 includes the saved review for post-match and excludes
it for opponent while retaining other permitted history; see
[the live metadata proof](../evidence/role-context-live.json). The game-action attachment above does not establish human acceptance. No new model call, download or grant is
needed to prepare context. Existing owner transport/transaction/tokenizer bounds
and Harness256MiB event cap remain; no new cache, DB, process type or timer.
