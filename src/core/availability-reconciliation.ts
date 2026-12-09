import { inspectAvailability, type AvailabilityEvidence, type ExtentObservation } from './availability-review.js';
import type { Attestation, Interpretation, WitnessMember } from './interpretation.js';
import type { ReferenceDataset } from './profile.js';
import type { SemanticEvidence, SemanticReading, SemanticWorkbenchResult } from './semantic.js';
import { referenceScope, type SemanticRules } from './semantic-profile.js';
import { idKey, type SourceSpan } from './source.js';
import { scopedRemainder, type HeaderMember } from './witness-sets.js';

const candidates=<T>(i:Interpretation<T>)=>i.state==='resolved'?[i.selected]:i.state==='invalid'?[]:i.candidates;
const key=(m:WitnessMember)=>JSON.stringify([idKey(m.witness.id),m.qualification??null]);
export type PassageDisposition='conditionally-ineligible'|'conflicting-evidence'|'header-unavailable'|'not-established';
interface MemberReview {
 readonly member:HeaderMember;
 readonly disposition:PassageDisposition;
 readonly extentAssertions:readonly string[];
 readonly extentIdentityScopes:readonly {readonly assertionId:string;readonly applicability:'applicable'|'unknown'}[];
 readonly negativeAssertions:readonly string[];
 readonly competingAssertions:readonly string[];
 readonly explicitMentions:readonly {readonly span:SourceSpan;readonly path:string}[];
 readonly headerTerms:readonly {readonly term:number;readonly membershipCandidate:number}[];
}
interface RemainderReview {readonly path:string;readonly span:SourceSpan;readonly ordinaryState:string;readonly blockers:readonly string[]}
/** Project draft restrictions against each existing header candidate independently.
 * No positive verse-level availability is selected; this is not a WitnessSet or
 * a new header universe. A retained member is not a witness to any reading. */
export function inspectAvailabilityReconciliation(run:SemanticWorkbenchResult,data:AvailabilityEvidence,refs:ReferenceDataset,rules:SemanticRules) {
 const review=inspectAvailability(run,data,refs),header=run.semantics.kopfleiste,at=review.passage;
 const base={status:review.status,passage:at??null,complete:false as const,authority:'draft-conditional-review' as const};
 if(review.status!=='draft-observations'||!at||run.semantics.references.length!==1)return {...base,status:review.status==='draft-observations'?'references-not-matched':review.status,candidates:[],headerTerms:[],groupTerms:[],opaqueTerms:[],remainders:[]};
 const app=run.syntax.apparatus.source;
 const mapped=(s:SourceSpan):SourceSpan=>app.parentSpan?{source:app.parentSpan.source,start:app.parentSpan.start+s.start,end:app.parentSpan.start+s.end}:s;
 const facts=new Map(data.assertions.map(f=>[f.id,f]));
 const byMember=new Map<string,ExtentObservation[]>(),identityScopes=new Map<string,'applicable'|'unknown'>();
 for(const row of review.observations){
  const f=facts.get(row.assertionId)!;
  const scopes=refs.assertions.filter(a=>a.siglum===f.siglum&&idKey(a.witness.id)===idKey(f.witness.id)).map(a=>referenceScope(a.scope,refs.edition,at));
  if(!scopes.some(s=>s!=='outside'))continue;
  // The interval fact is passage-specific; its identity may still be a draft
  // candidate of unknown registry scope. Record that premise, never select it.
  identityScopes.set(f.id,scopes.includes('applicable')?'applicable':'unknown');
  const k=key(f),rows=byMember.get(k)??[];rows.push(row);byMember.set(k,rows);
 }
 // An individual mention anywhere in a matched passage is a reason to withhold
 // a negative projection, not proof of positive testimony. Linked parts may be
 // exclusions and qualified mentions may refer to a different hand.
 const mentions=new Map<string,{span:SourceSpan;path:string}[]>();
 function mention(a:Attestation,path:string){
  if(a.basis!=='explicit')return;
  for(const c of candidates(a.witness))if(c.value.kind==='manuscript'){
   const k=idKey(c.value.id),rows=mentions.get(k)??[];rows.push({span:mapped(a.span),path});mentions.set(k,rows);
  }
 }
 function evidence(e:SemanticEvidence,path:string){e.attestations.forEach((a,i)=>mention(a,`${path}.attestations.${i}`));e.linkedAttestations?.forEach((l,i)=>l.parts.forEach((a,j)=>mention(a,`${path}.linkedAttestations.${i}.parts.${j}`)));}
 function reading(r:SemanticReading,path:string){evidence(r,path);r.subreadings.forEach((s,i)=>reading(s,`${path}.subreadings.${i}`));r.counterEvidence?.forEach((c,i)=>evidence(c,`${path}.counterEvidence.${i}`));}
 run.semantics.entries.forEach((e,i)=>{if(e.syntax!=='matched')return;if(e.lemmaEvidence)evidence(e.lemmaEvidence,`entries.${i}.lemmaEvidence`);e.readings.forEach((r,j)=>reading(r,`entries.${i}.readings.${j}`));});
 const terms=header?.terms??[];
 // Index all membership alternatives as evidence links; never union them into a new set.
 const termLinks=new Map<string,{term:number;membershipCandidate:number}[]>();
 terms.forEach((t,i)=>{if(t.membership)candidates(t.membership).forEach((c,j)=>{for(const m of c.value.members){const k=key(m),rows=termLinks.get(k)??[];rows.push({term:i,membershipCandidate:j});termLinks.set(k,rows);}});});
 // The ordinary expansion already applies interval scopes recursively. Expose the
 // direct group definitions considered/excluded at this passage without selecting
 // a definition or deriving membership from a raw name.
 const groupTerms=terms.flatMap((t,term)=>candidates(t.witness).filter(c=>c.value.kind==='group').map(c=>({term,span:t.span,raw:t.raw,group:c.value.id,membershipState:t.membership?.state??'not-established',definitions:(refs.groups??[]).flatMap((g,index)=>idKey(g.group)===idKey(c.value.id)?[{index,scope:g.scope,applicability:referenceScope(g.scope,refs.edition,at),status:g.status,complete:g.complete,source:g.source}]:[])})));
 const opaqueTerms=terms.flatMap((t,term)=>t.notation==='opaque'||t.notation==='unknown'?[{term,span:t.span,raw:t.raw,notation:t.notation,definitionIds:review.headerDefinitions?.filter(d=>d.span.start===t.span.start&&d.span.end===t.span.end).map(d=>d.id)??[]}]:[]);
 const projected=(header?candidates(header.universe):[]).map((c,candidateIndex)=>{
  const members:MemberReview[]=c.value.map(member=>{
   const k=key(member),rows=byMember.get(k)??[],negative=rows.filter(r=>r.kind==='missing-text'||r.kind==='not-collated');
   // Physical content and non-collation can coexist. Only evidence of surviving
   // text competes with a whole-verse physical loss assertion.
   const competing=negative.some(r=>r.kind==='missing-text')?rows.filter(r=>['described-content','supplemented-content','fragmentary-content','word-boundary'].includes(r.kind)):[];
   const explicitMentions=mentions.get(idKey(member.witness.id))??[];
   const disposition:PassageDisposition=negative.length&&(competing.length||explicitMentions.length)?'conflicting-evidence':member.availability==='unavailable'?'header-unavailable':negative.length?'conditionally-ineligible':'not-established';
   return {member,disposition,extentAssertions:rows.map(r=>r.assertionId),extentIdentityScopes:rows.map(r=>({assertionId:r.assertionId,applicability:identityScopes.get(r.assertionId)!})),negativeAssertions:negative.map(r=>r.assertionId),competingAssertions:competing.map(r=>r.assertionId),explicitMentions,headerTerms:termLinks.get(k)??[]};
  });
  return {candidateIndex,headerState:header!.universe.state,headerComplete:header!.complete,complete:false as const,members,
   remainingReviewMemberIndices:members.flatMap((m,i)=>m.disposition==='not-established'||m.disposition==='conflicting-evidence'?[i]:[]),
   conditionalExclusionIndices:members.flatMap((m,i)=>m.disposition==='conditionally-ineligible'?[i]:[]),
   headerUnavailableIndices:members.flatMap((m,i)=>m.disposition==='header-unavailable'?[i]:[])};
 });
 const remainders:RemainderReview[]=[];
 const common=['draft-availability-not-authoritative',...(!header?['header-missing']:[]),...(header&&!header.complete?['header-incomplete']:[]),...(header&&header.universe.state!=='resolved'?['header-universe-unresolved']:[]),...(opaqueTerms.length?['unexpanded-header-terms']:[]),...(!run.semantics.completeApparatusUnits?['complete-unit-scope-not-established']:[]),...(rules.witnessSets?.status!=='reviewed'||rules.remainder?.status!=='reviewed'||rules.remainder?.scope?.status!=='reviewed'?['remainder-policy-not-reviewed']:[])];
 function remainder(e:SemanticEvidence,path:string,scopeEligible:boolean){for(const [i,x] of (e.remainders??[]).entries())remainders.push({path:`${path}.remainders.${i}`,span:mapped(x.span),ordinaryState:x.witnessSet.state,blockers:[...common,...(!scopeEligible?['exclusive-substitution-scope-not-established']:[])]});}
 function readingRemainders(r:SemanticReading,path:string,eligible:boolean){remainder(r,path,eligible);r.subreadings.forEach((s,i)=>readingRemainders(s,`${path}.subreadings.${i}`,false));r.counterEvidence?.forEach((c,i)=>remainder(c,`${path}.counterEvidence.${i}`,false));}
 run.semantics.entries.forEach((e,i)=>{const eligible=scopedRemainder(e,app);if(e.lemmaEvidence)remainder(e.lemmaEvidence,`entries.${i}.lemmaEvidence`,false);e.readings.forEach((r,j)=>readingRemainders(r,`entries.${i}.readings.${j}`,eligible?.reading===r));});
 const headerTerms=terms.map((t,term)=>({term,span:t.span,raw:t.raw,notation:t.notation,identityState:t.witness.state,membershipState:t.membership?.state??'not-established',membershipCandidates:t.membership?candidates(t.membership).map((c,index)=>({index,complete:c.value.complete,memberCount:c.value.members.length})):[],definitionIds:review.headerDefinitions?.filter(d=>d.span.start===t.span.start&&d.span.end===t.span.end).map(d=>d.id)??[]}));
 return {...base,status:header?'draft-conditional-projection':'header-not-established',headerSpan:header?.input.span??null,candidates:projected,headerTerms,groupTerms,opaqueTerms,remainders};
}
