// Portable read-only part of native Harness 75062a8. The caller projects and
// scopes rows to one turn AND run. No journal, operator authority or live route.
const admissions = new Set(['conversation_admitted', 'native_resume_admitted']);
const terminals = new Set(['conversation_answered', 'conversation_settled']);
const outcomes = new Set(['pi_transport_complete', 'pi_transport_denied']);
const allowed = new Set([...admissions, ...terminals, ...outcomes,
  'conversation_context_started', 'conversation_context_compiled',
  'conversation_dispatch_intent', 'pi_native_session', 'pi_model_request',
  'pi_transport_dispatch', 'pi_message_end', 'pi_source_read', 'pi_tool_intent',
  'pi_tool_effect_published', 'pi_tool_receipt', 'pi_native_result',
  'conversation_recovery_hold', 'conversation_stop_fence', 'encounter_marker']);
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const elapsed = (start, end) => start !== null && end !== null && end >= start ? end - start : null;

export function projectEncounterTrace({head, rows, completeWindow = false}) {
  if (count(head) === null || !Array.isArray(rows) || rows.length > 512)
    throw new TypeError('Expected at most 512 rows and an exact journal head');
  const unique = new Set();
  const filtered = [];
  for (const row of rows) {
    const seq = count(row?.seq);
    if (seq === null || seq <= Math.max(0, head - 512) || seq > head || unique.has(seq))
      throw new TypeError('Invalid or duplicate sequence in journal window');
    unique.add(seq);
    if (allowed.has(row.type)) filtered.push({
      sequence: seq,
      type: row.type,
      observed_at: count(row.observed),
      request: count(row.request),
      tokens: count(row.tokens),
    });
  }
  filtered.sort((a, b) => a.sequence - b.sequence);
  const recent = filtered.slice(-128);
  const admission = recent.find(row => admissions.has(row.type));
  const terminal = recent.find(row => row.sequence > (admission?.sequence ?? head) && terminals.has(row.type));
  const truncated = completeWindow !== true || filtered.length > 128 || !admission;
  const requests = recent.filter(row => row.type === 'pi_transport_dispatch');
  const spans = requests.map(row => {
    // A new dispatch with the same request index starts a new span. Do not
    // reuse its eventual completion for an earlier dispatch.
    const after = recent.find(e => e.sequence > row.sequence && row.request !== null &&
      e.request === row.request && (outcomes.has(e.type) || e.type === 'pi_transport_dispatch'));
    const end = after && outcomes.has(after.type) ? after : null;
    return {request: row.request, dispatch_sequence: row.sequence,
      end_sequence: end?.sequence ?? null,
      elapsed_ms: elapsed(row.observed_at, end?.observed_at ?? null),
      outcome: end?.type ?? 'unknown'};
  });
  return {
    schema: 'hapa.encounter-trace-projection/v1',
    truncated,
    admitted_at: admission?.observed_at ?? null,
    elapsed_ms: elapsed(admission?.observed_at ?? null, terminal?.observed_at ?? null),
    input_tokens: recent.find(row => row.type === 'conversation_dispatch_intent')?.tokens ?? null,
    input_basis: 'prepared context',
    model_requests: truncated ? null : requests.length,
    request_basis: 'observed transport dispatch',
    spans,
    events: recent.map(({sequence, type, observed_at}) => ({sequence, type, observed_at})),
  };
}
