import {exact,fail,canonical} from './contract.mjs';
// Host-only transport binding. No remote references, recursive definitions or
// arbitrary grammar; finite JSON Schema subset with a strict byte/depth budget.
export function structuredOutputParameters(binding,{fileTools=false}={}){
 if(binding===undefined)return {};
 exact(binding,['mode','schema']);
 if(binding.mode!=='omlx-json-schema/v1'||fileTools||Buffer.byteLength(canonical(binding))>8192)fail('native_structured_output_invalid');
 let nodes=0;
 const visit=(s,depth=0)=>{
  if(!s||typeof s!=='object'||Array.isArray(s)||++nodes>128||depth>8)fail('native_structured_schema_invalid');
  if(Object.hasOwn(s,'anyOf')){exact(s,['anyOf']);if(!Array.isArray(s.anyOf)||s.anyOf.length!==2)fail('native_structured_schema_invalid');s.anyOf.forEach(v=>visit(v,depth+1));return;}
  const kinds={object:['properties','required','additionalProperties','minProperties'],array:['items','minItems','maxItems'],string:['minLength','maxLength','enum'],integer:['minimum','maximum','enum']};
  if(!kinds[s.type])fail('native_structured_schema_invalid');exact(s,['type',...kinds[s.type]]);
  if(s.type==='object'){
   if(s.additionalProperties!==false||!s.properties||typeof s.properties!=='object'||Array.isArray(s.properties)||Object.keys(s.properties).length>32||!Array.isArray(s.required)||new Set(s.required).size!==s.required.length||s.required.some(k=>!Object.hasOwn(s.properties,k)))fail('native_structured_schema_invalid');
   if(s.minProperties!==undefined&&(!Number.isSafeInteger(s.minProperties)||s.minProperties<0||s.minProperties>Object.keys(s.properties).length))fail('native_structured_schema_invalid');
   for(const [k,v]of Object.entries(s.properties)){if(!/^[a-z][a-z0-9_]{0,63}$/.test(k))fail('native_structured_schema_invalid');visit(v,depth+1);}
  }else if(s.type==='array'){
   if(!Number.isSafeInteger(s.minItems)||!Number.isSafeInteger(s.maxItems)||s.minItems<0||s.maxItems<s.minItems||s.maxItems>32)fail('native_structured_schema_invalid');visit(s.items,depth+1);
  }else if(s.type==='string'){
   if(!Number.isSafeInteger(s.minLength)||!Number.isSafeInteger(s.maxLength)||s.minLength<0||s.maxLength<s.minLength||s.maxLength>4000)fail('native_structured_schema_invalid');
   if(s.enum!==undefined&&(!Array.isArray(s.enum)||!s.enum.length||s.enum.length>32||new Set(s.enum).size!==s.enum.length||s.enum.some(v=>typeof v!=='string'||v.length<s.minLength||v.length>s.maxLength)))fail('native_structured_schema_invalid');
  }else {
   if(!Number.isSafeInteger(s.minimum)||!Number.isSafeInteger(s.maximum)||s.minimum<1||s.maximum<s.minimum||s.maximum>50)fail('native_structured_schema_invalid');
   if(s.enum!==undefined&&(!Array.isArray(s.enum)||!s.enum.length||s.enum.length>50||new Set(s.enum).size!==s.enum.length||s.enum.some(v=>!Number.isSafeInteger(v)||v<s.minimum||v>s.maximum)))fail('native_structured_schema_invalid');
  }
 };
 visit(binding.schema);if(binding.schema.type!=='object')fail('native_structured_schema_invalid');
 // oMLX structured_outputs refuses absent/failed grammar. response_format can
 // fall back to best-effort prompt injection and is deliberately not used.
 return {structured_outputs:{json:structuredClone(binding.schema)}};
}
