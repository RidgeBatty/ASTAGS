// Candidate-only structural observations; no score or semantic model is changed.
import {reconstructionConsensus} from './reconstruction-consensus.mjs';
import {chars,currentRoles} from './metrics.mjs';
import {mapReconstructionSpan} from '../dist/core/index.js';
export function reconstructionObservations(review,baseline,roleMap,structuralRoles){
 const primary=currentRoles(baseline,roleMap,structuralRoles),provisional=currentRoles({...baseline,fragments:baseline.fragments.flatMap(f=>f.framingRecovery??[])},roleMap,structuralRoles);
 const base=baseline.source.parentSpan?.start??0,union=new Set(),provisionalUnion=new Set();
 const candidates=review.candidates.map(c=>{
  // Count uniquely matched complete fragments only, not ordinary reading recovery,
  // provisional framing, ambiguous fragments, insertions or replaced characters.
  const roles=currentRoles({...c.parse,fragments:c.parse.fragments.filter(f=>f.status==='matched')},roleMap,structuralRoles);
  const runs=[];let unknown=0,previousProvisional=0,roleConflicts=0;
  for(const s of c.segments)for(const {c:ch,offset} of chars(c.parse.source.text.slice(s.start,s.end),s.start)){
   const role=roles.get(offset);if(!role)continue;
   const original=s.original.start+offset-s.start,local=original-base;
   if(primary.has(local)){if(primary.get(local)!==role)roleConflicts++;continue;}
   const prior=provisional.has(local)?'provisional':'unknown';
   if(prior==='unknown'){unknown++;union.add(original);}else{previousProvisional++;provisionalUnion.add(original);}
   const prev=runs.at(-1),end=original+ch.length;
   if(prev&&prev.end===original&&prev.role===role&&prev.prior===prior){prev.end=end;prev.characters++;}
   else runs.push({start:original,end,role,prior,characters:1});
  }
  return {id:c.id,status:c.status,reviewStatus:c.reviewStatus,match:c.match,edits:c.edits,segments:c.segments,virtualSourceId:c.parse.source.id,virtualText:c.parse.source.text,
   // Retain full syntax alternatives for inspection, not for semantic input.
   fragments:c.parse.fragments.map(f=>({status:f.status,span:f.span,originalSpans:mapReconstructionSpan(c,f.span),candidates:f.candidates})),
   diagnostics:c.parse.diagnostics.map(d=>({...d,...(d.span?{originalSpans:mapReconstructionSpan(c,d.span)}:{})})),
   steps:c.parse.steps,coverage:{unknown,previousProvisional,roleConflicts,runs}};
 });
 return {status:review.status,reason:review.reason,limits:review.limits,trials:review.trials,steps:review.steps,rejected:review.rejected,candidates,consensus:reconstructionConsensus(review,baseline,candidates,primary,provisional),
  coverage:{maxUnknownInOneCandidate:Math.max(0,...candidates.map(c=>c.coverage.unknown)),maxProvisionalInOneCandidate:Math.max(0,...candidates.map(c=>c.coverage.previousProvisional)),unknownUnion:union.size,provisionalUnion:provisionalUnion.size}};
}
