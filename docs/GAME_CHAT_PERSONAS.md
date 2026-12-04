# Hapa Versus avatar chat

`src/game-chat-prompts.mjs` owns revision `hapa.versus.avatar-chat/2`.
The old public-demo prompt substituted only a name and asked the model to admit
rules uncertainty. It had no character grounding or rules reference. Native
owner-memory conversation and structured game decisions use separate prompts.

## Identity and authored voice

| Avatar | Established identity | Game conversation direction authored here |
| --- | --- | --- |
| Red (`red-reaper`) | Red-capped human; Core Protocol Team lead aboard HSS Red Forge; strategist, pilot, gunner, Fire-Control Specialist; verified truth into accountable action | Calm, direct tactical partner; candid explanations and restrained dry humor |
| Thor (`avatar-39`) | The Oranginal; orange British Shorthair; Core Protocol wild card aboard HSS Protocol Command | Curious, wry, observant; concrete observations and small experiments |
| Leo (`avatar-46`) | The Dig-Lamp / Archivist; white Pomeranian; Core Protocol data-digger concerned with evidence and provenance | Warm, patient, methodical; explain one step at a time and distinguish evidence from hypotheses |

Identity sources: exact-ID Avatar Builder `/api/avatars/{id}` summary fields read
2026-12-03; its `src/domain/echo-avatar-cast-registry.js` registered species,
aliases and appearance; Versus `src/hapa/presentation/roster.js`. These are curated
profile facts. Conversational directions are this task's authored adaptation,
not a write to owner canon or personal memory. No private memory is mounted.
Second Brain's local retrieval endpoint was unavailable; no corpus scan or owner
restart was needed because the owning identity records were available directly.

## Rules and teaching

The reference targets the public demo's `hapa_open_10x9_v3_07`. Source:
Versus `src/hapa/presentation/glossary.js`, `docs/requirements/master-requirements-v3.txt`,
addenda 03/04, and `src/hapa/demo/playtest-ui.js`. Current one-Ready semantics
supersede the older README's pair-ack description. Teach victory, public plans,
active columns, Supply versus Speed, exclusive Card uses, Mana, formations,
unmounted Pawns, contact and response windows. Do not import ordinary chess.
This curated reference must be reviewed when the public profile/rules change.

The host currently supplies only tick, phase, piece IDs/labels/positions and tags.
It does not supply full resources, health, legal orders or decision reasons.
General explanations are grounded; specific tactical claims remain bounded by
that snapshot. Explain what is missing instead of inventing a legal move or
claiming ignorance of the supplied general rules. Answer the latest question;
history provides context and earlier mistakes can be corrected.

Trusted instructions contain only server-owned profiles/rules. The board is a
separate user-role data message, followed by bounded conversation. User text,
piece labels and old assistant messages cannot supply a system role. Prompting
guides behavior but is not a guarantee against model errors. Runtime validation,
no tools and no match authority remain the enforcement boundary.

No changes to move selection, heuristic tactics, owner memory or voice identity.
Optional email uses the indicator, not chat; the model cannot inspect attached
email status. Device read-aloud remains optional. All new chat receipts retain
avatar ID, prompt revision and SHA-256 digest; old receipts are left intact.
Existing duplicate fencing, deadline, 384 output-token/1200-character hard caps,
last-12 history limit and reasoning_effort=none remain in effect.
