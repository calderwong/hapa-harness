// Portable status boundary from native 22ddb9d/a3845d2. This function does
// not fetch a status route or select a provider. Its caller supplies a
// trusted local pin separately from the untrusted observation.
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const revision = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const positive = value => Number.isSafeInteger(value) && value > 0;
const bytes = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const unobserved = reason => ({
  residency:'unknown', context_limit:null, context_compatible:null, memory:null, reason,
  capability_scope:'conversation_only',
});

export function projectManualMlxAttestation(pin, report) {
  if (!object(pin) || pin.manual_only !== true ||
      typeof pin.served_id !== 'string' || !pin.served_id || pin.served_id.length > 256 ||
      !revision(pin.revision) || !revision(pin.runtime_commit) || !positive(pin.context_window)) {
    return unobserved('invalid_manual_pin');
  }
  if (!object(report) ||
      !['model','revision','runtime_commit','context_window','verified','loaded']
        .every(key => Object.hasOwn(report, key)) ||
      report.model !== pin.served_id || report.revision !== pin.revision ||
      report.runtime_commit !== pin.runtime_commit || report.context_window !== pin.context_window ||
      report.verified !== true || report.loaded !== true) {
    return unobserved('model_status_identity_mismatch');
  }
  return {
    residency:'loaded', context_limit:pin.context_window, context_compatible:true,
    memory:{peak_device_allocated_bytes:bytes(report.peak_memory_bytes), scope:'MLX process peak, not current residency'},
    reason:null, capability_scope:'conversation_only',
  };
}
