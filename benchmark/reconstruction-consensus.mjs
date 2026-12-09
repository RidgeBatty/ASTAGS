// Evaluation-only: compare every retained hypothesis, including partial hypotheses.
// A missing role or scope is an abstention, never a vote for agreement.
import {chars,excluded} from './metrics.mjs';
import {reconstructionScopeObservations} from '../dist/core/index.js';
const key=v=>JSON.stringify(v);
const editKey=e=>key([e.operation,e.originalSpan,e.original,e.proposed]);
function classify(alternatives,total){
 if(!alternatives.length)return 'unsupported';
 if(alternatives.length>1)return 'competing';
 if(alternatives[0].candidateIds.length<total)return 'partial-support';
 return total===1?'single-hypothesis':'shared';
}
function add(map,value,id){const k=key(value);if(!map.has(k))map.set(k,{...value,candidateIds:[]});map.get(k).candidateIds.push(id);}
// All edits in each supporting ledger are potential dependencies, not proven necessary.
// Common edits mean common to the listed supports only, not a proof of causation.
function dependencies(alternative,ledgers){
 const edits=alternative.candidateIds.map(id=>ledgers.get(id));
 const commonEdits=(edits[0]??[]).filter(e=>edits.every(es=>es.some(x=>editKey(x)===editKey(e)))).map(e=>({operation:e.operation,originalSpan:e.originalSpan,original:e.original,proposed:e.proposed}));
 return {...alternative,dependency:'whole-supporting-candidate-ledgers',commonEdits};
}
export function reconstructionConsensus(review,baseline,candidates,primary,provisional){
 const total=candidates.length,ledgers=new Map(review.candidates.map(c=>[c.id,c.edits]));
 const scopes=new Map(review.candidates.map(c=>[c.id,reconstructionScopeObservations(c)]));
 const points=new Map(),base=baseline.source.parentSpan?.start??0;
 // Include unsupported gap characters as well as the union of possible roles.
 for(const {c,offset} of chars(baseline.source.text))if(!excluded(c)&&!primary.has(offset)){
  const start=base+offset;points.set(start,{start,end:start+c.length,prior:provisional.has(offset)?'provisional':'unknown',roles:new Map(),scopes:new Map()});
 }
 for(const c of candidates)for(const run of c.coverage.runs)for(const {c:ch,offset} of chars(baseline.source.text.slice(run.start-base,run.end-base),run.start)){
  const p=points.get(offset);if(!p||p.prior!==run.prior||p.end!==offset+ch.length)throw Error('Reconstruction gap mapping mismatch');
  add(p.roles,{role:run.role},c.id);
  const scope=scopes.get(c.id).get(offset);if(scope)add(p.scopes,{role:run.role,scope},c.id);
 }
 const observations=[...points.values()].sort((a,b)=>a.start-b.start).map(p=>{
  const roles=[...p.roles.values()].map(a=>dependencies(a,ledgers)),scopes=[...p.scopes.values()].map(a=>dependencies(a,ledgers));
  return {start:p.start,end:p.end,prior:p.prior,roleStatus:classify(roles,total),scopeStatus:classify(scopes,total),
   roleAbstentions:candidates.filter(c=>!roles.some(a=>a.candidateIds.includes(c.id))).map(c=>c.id),scopeAbstentions:candidates.filter(c=>!scopes.some(a=>a.candidateIds.includes(c.id))).map(c=>c.id),roles,scopes};
 });
 const counts=Object.fromEntries(['unknown','provisional'].map(prior=>[prior,Object.fromEntries(['roleStatus','scopeStatus'].map(field=>[field,Object.fromEntries(['shared','single-hypothesis','partial-support','competing','unsupported'].map(k=>[k,observations.filter(o=>o.prior===prior&&o[field]===k).length]))]))]));
 return {status:total===0?'no-hypotheses':review.status==='searched'?'restricted-search-only':'incomplete-search-only',candidateCount:total,distinctVirtualTexts:new Set(candidates.map(c=>c.virtualText)).size,counts,observations};
}
