import { createHash, randomUUID } from 'node:crypto';
export const VERSION = 'hapa.harness.v0_2';
export const id = prefix => `${prefix}-${randomUUID()}`;
export const canonical = value => JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
export const hash = value => createHash('sha256').update(typeof value === 'string' ? value : canonical(value)).digest('hex');
export function fail(code, message = code, status = 400) { throw Object.assign(new Error(message), {code, status}); }
export function exact(value, keys) { if (!value || Array.isArray(value) || typeof value !== 'object' || Object.keys(value).some(k => !keys.includes(k))) fail('invalid_fields'); }
export function text(value, name, max = 16000) { if (typeof value !== 'string' || !value.trim() || Buffer.byteLength(value) > max) fail('invalid_' + name); return value; }
export function identifier(value) { if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9:._-]{0,159}$/.test(value)) fail('invalid_identifier'); return value; }
export const terminal = new Set(['succeeded','failed','cancelled','outcome-unknown']);
export const fixtureModes = ['normal','duplicate','delayed','unknown','bad-artifact','false-success'];
export const CAPABILITIES = {
 contract_version: VERSION, stage: 'fixture-prototype', canonical_memory: 'unavailable',
 workers: {fixture:{version:'1', kind:'fixture', start:'supported',observe:'supported',inspect:'supported',steer:'supported',cancel:'supported',resume:'supported',replay:'supported',artifacts:'supported',capture:{observable:['input','progress','effect','result','verification','control'],opaque:[],excluded:['transport authentication headers','private token files'],user_text_secret_redaction:'finite credential-pattern refusal; general secrets unqualified',full_native_audit:false}}, bionic:{version:'1.1.7+7',kind:'native',enabled:false,
  support:'unsupported-by-harness',reason:'No verified headless lifecycle or action confinement contract for this build',
  inference_fallback:false,start:'unverified',observe:'unverified',inspect:'unverified',steer:'unverified',cancel:'unverified',resume:'unverified',replay:'unverified',artifacts:'unverified'}},
 remote:{Astra:{enabled:false,provider_id:null},Fable:{enabled:false,provider_id:null}},
 operations:['mount','turn','inspect','steer','stop','events','capabilities','context','memory'],
 latency_qualification:'not_run', native_worker_qualification:'blocked', game:'unverified',
};
