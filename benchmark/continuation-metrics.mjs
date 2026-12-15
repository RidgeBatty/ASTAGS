// Evaluation only. Compare joined syntax against the fixed independent-record
// cohort in original coordinates; never add these observations to primary roles.
import {prepareContinuation,mapContextSpan,makeSpan} from '../dist/core/index.js';
import {chars,currentRoles} from './metrics.mjs';
export function continuationCoverage(index,profile,records,roleMap,structuralRoles,strict){
 const rows=[],accepted=[];
 for(const [record,parse] of records){
  if(index.records[record].kind!=='continuation')continue;
  const joined=prepareContinuation(index,record,profile);if(!joined)continue;
  const {view}=joined;
  if(view.segments.some(s=>!records.has(s.record)))continue;
  const old=new Map(),provisional=new Set();
  for(const segment of view.segments){
   const independent=records.get(segment.record),base=index.records[segment.record].content.start;
   for(const [offset,role] of currentRoles(independent,roleMap,structuralRoles))if(base+offset>=segment.original.start&&base+offset<segment.original.end)old.set(base+offset,role);
   for(const offset of currentRoles({...independent,fragments:independent.fragments.flatMap(f=>f.framingRecovery??[])},roleMap,structuralRoles).keys())if(base+offset>=segment.original.start&&base+offset<segment.original.end)provisional.add(base+offset);
  }
  const points=new Map(chars(view.source.text).map(x=>[x.offset,x.c])),mapped=new Map();
  for(const [offset,role] of currentRoles(joined.parse,roleMap,structuralRoles)){
   const spans=mapContextSpan(view,makeSpan(view.source,offset,offset+points.get(offset).length));
   if(spans.length!==1)throw Error('Joined scalar crosses source seam');
   mapped.set(spans[0].start,role);
  }
  const differences=[...old].filter(([offset,role])=>mapped.get(offset)!==role).map(([offset,role])=>({offset,previous:role,joined:mapped.get(offset)??null}));
  const additions=[...mapped].filter(([offset])=>!old.has(offset)).map(([offset,role])=>({offset,role,previous:provisional.has(offset)?'provisional':'unknown'}));
  const row={record,previousRecord:joined.review.previousRecord,segments:view.segments,priorRoleDifferences:differences,additions,status:differences.length?'prior-role-conflict':'compatible'};
  rows.push(row);if(!differences.length)accepted.push(row);
 }
 // Abstain on overlapping whole joins, even if they agree character-for-character.
 const overlaps=(a,b)=>a.segments.some(x=>b.segments.some(y=>x.original.start<y.original.end&&y.original.start<x.original.end));
 const compatible=accepted.filter(a=>!accepted.some(b=>a!==b&&overlaps(a,b)));
 for(const row of accepted)if(!compatible.includes(row))row.status='overlapping-join';
 const additions=compatible.flatMap(r=>r.additions);
 const recoveredUnknown=additions.filter(a=>a.previous==='unknown').length,recoveredProvisional=additions.length-recoveredUnknown;
 return {status:'conditional joined-unit analysis; not primary coverage or independent scholarly verification',rows,summary:{eligibleJoins:rows.length,compatibleJoins:compatible.length,recoveredUnknown,recoveredProvisional,additionalCharacters:additions.length,conditionalPrimary:strict.primary+additions.length,conditionalUnknown:strict.unknown-recoveredUnknown,conditionalProvisional:strict.provisional-recoveredProvisional,eligible:strict.eligible}};
}
