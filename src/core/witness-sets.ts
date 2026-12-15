import { invalidUtf16Offset } from './ingestion.js';
import type { Attestation, Candidate, Evidence, Interpretation, WitnessMember, WitnessRef, WitnessSet } from './interpretation.js';
import type { ReferenceContext } from './reference-resolution.js';
import { resolveReferenceIdentity, reviewAllows } from './reference-resolution.js';
import { referenceScope, type WitnessSetPolicy, type SemanticRules } from './semantic-profile.js';
import { idKey, sourceText, type SourceSpan, type SourceDocument } from './source.js';
import type { LinkedAttestation, SemanticEntry, SemanticEvidence, SemanticReading } from './semantic.js';

export type Availability='available'|'unavailable'|'fragmentary';
export interface KopfleisteInput {readonly text:string;readonly span:SourceSpan}
export interface HeaderMember {readonly witness:WitnessRef;readonly qualification?:string;readonly availability:Availability}
export interface HeaderTerm {readonly span:SourceSpan;readonly raw:string;readonly notation:'present'|'fragmentary'|'starts'|'ends'|'excluded'|'opaque'|'unknown';readonly witness:Interpretation<WitnessRef>;readonly membership?:Interpretation<WitnessSet>}
export interface KopfleisteResult {readonly input:KopfleisteInput;readonly syntax:'complete'|'partial';readonly complete:boolean;readonly terms:readonly HeaderTerm[];readonly universe:Interpretation<readonly HeaderMember[]>}
const abstain=<T>(reason:string,candidates:readonly Candidate<T>[]=[]):Interpretation<T>=>({state:'unresolved',reason,candidates});
const candidates=<T>(i:Interpretation<T>):readonly Candidate<T>[]=>i.state==='resolved'?[i.selected]:i.candidates;
const only=<T>(i:Interpretation<T>):Candidate<T>|undefined=>candidates(i).length===1?candidates(i)[0]:undefined;
const makeCandidate=<T>(value:T,evidence:readonly Evidence[]):Candidate<T>=>({value,evidence:[...new Map(evidence.map(e=>[JSON.stringify(e),e])).values()] as [Evidence,...Evidence[]]});
const select=<T>(value:T,evidence:readonly Evidence[],allowed:boolean,reason:string):Interpretation<T>=>allowed?{state:'resolved',selected:makeCandidate(value,evidence)}:abstain(reason,[makeCandidate(value,evidence)]);
const key=(m:WitnessMember)=>JSON.stringify([idKey(m.witness.id),m.qualification??null]);
function uniqueMembers(members:readonly WitnessMember[]):WitnessMember[]{return [...new Map(members.map(m=>[key(m),m])).values()];}
const setKey=(s:WitnessSet)=>JSON.stringify([s.complete,s.members.map(key).sort()]);
const supplied=(c:ReferenceContext)=>c.declarations.every(d=>c.datasets.some(r=>r.id===d.id&&r.version===d.version));
const ruleEvidence=(p:{source:string;status:string},span:SourceSpan):Evidence=>({kind:'rule',description:`${p.source} · ${p.status}`,span});
function idReview(w:WitnessRef,c:ReferenceContext,raw?:string):boolean{
  const assertions=c.datasets.flatMap(d=>d.assertions.filter(a=>idKey(a.witness.id)===idKey(w.id)&&(raw===undefined||a.siglum===raw)).map(a=>({a,d})));
  return supplied(c)&&assertions.some(({a,d})=>referenceScope(a.scope,d.edition,c.passage)==='applicable'&&reviewAllows(a,c.profileStatus));
}
/** Recursive complete-set assertions, not a timeless flat list. No best guess between competing sets. */
export function expandWitness(witness:Interpretation<WitnessRef>,span:SourceSpan,c:ReferenceContext,rawSiglum?:string):Interpretation<WitnessSet>{
  const identity=only(witness);if(!identity)return abstain('Witness identity is not unique');
  let budget=4096;
  function visit(w:WitnessRef,path:ReadonlySet<string>,depth:number,raw?:string):Interpretation<WitnessSet>{
    if(--budget<0||depth>32)return abstain('Membership expansion limit reached');
    const id=idKey(w.id);
    if(path.has(id))return abstain('Cyclic group membership');
    if(w.kind!=='group'){
      const assertions=c.datasets.flatMap(d=>d.assertions.filter(a=>idKey(a.witness.id)===id&&(raw===undefined||a.siglum===raw)).map(a=>({a,d,scope:referenceScope(a.scope,d.edition,c.passage)}))).filter(x=>x.scope!=='outside');
      if(!assertions.length)return abstain('Member identity missing or outside passage scope');
      const alias=assertions[0]!.a.setMember;if(alias?.kind==='identity-only'||!assertions.every(({a})=>JSON.stringify(a.setMember)===JSON.stringify(alias)))return abstain('Siglum identifies a physical witness but its attestation state is not established');
      return select({members:[{witness:w,...(alias?.kind==='qualified'?{qualification:alias.qualification}:{})}],complete:true},assertions.map(({a,d,scope})=>({kind:'reference',authority:{id:d.id,version:d.version},description:`${a.source} · ${a.status} · ${scope}`,span})),supplied(c)&&assertions.some(({a,scope})=>scope==='applicable'&&reviewAllows(a,c.profileStatus)),'Member identity requires applicable reviewed reference');
    }
    if(!c.datasets.some(d=>d.assertions.some(a=>idKey(a.witness.id)===id&&(raw===undefined||a.siglum===raw)&&referenceScope(a.scope,d.edition,c.passage)!=='outside')))return abstain('Group identity not present in applicable registry');
    const defs=c.datasets.flatMap(d=>(d.groups??[]).filter(g=>idKey(g.group)===id).map(g=>({g,d,applicability:referenceScope(g.scope,d.edition,c.passage)}))).filter(x=>x.applicability!=='outside');
    if(!defs.length)return abstain('No applicable group definition');
    const next=new Set([...path,id]);const found=new Map<string,{candidate:Candidate<WitnessSet>;approved:boolean}>();let incomplete=false;
    for(const {g,d,applicability} of defs){
      const ev:Evidence[]=[{kind:'reference',authority:{id:d.id,version:d.version},description:`${g.source} · ${g.status} · ${g.scope.kind} · ${applicability}`,span}];
      // Preserve competing nested formulas rather than dropping the entire child.
      // A single ambiguous child can be substituted independently. Multiple ambiguous
      // branches may share a scoped definition; do not invent a Cartesian product of
      // potentially correlated choices. Retain the common known partial formula then.
      const members:WitnessMember[]=[];let complete=g.complete,approved=applicability==='applicable'&&reviewAllows(g,c.profileStatus)&&idReview(w,c,raw);
      let alternatives:readonly Candidate<WitnessSet>[]|undefined,ambiguousChildren=0;
      for(const m of g.members){
        const x=visit(m.witness,next,depth+1,m.siglum),candidate=only(x);
        if(x.state==='ambiguous'){
          ambiguousChildren++;alternatives=x.candidates;approved=false;continue;
        }
        if(!candidate){complete=false;approved=false;continue;}
        members.push(...candidate.value.members);ev.push(...candidate.evidence);complete&&=candidate.value.complete;approved&&=x.state==='resolved';
      }
      const branches=ambiguousChildren===1?alternatives!:[undefined];
      if(branches.length>64)return abstain('Nested membership alternative limit reached');
      for(const branch of branches){
        let branchMembers=[...members,...(branch?.value.members??[])],branchComplete=complete&&(branch?.value.complete??(ambiguousChildren===0)),branchApproved=approved;
        const dedup=uniqueMembers(branchMembers);
        if(new Set(dedup.map(m=>idKey(m.witness.id))).size!==dedup.length){branchComplete=false;branchApproved=false;const conflicts=new Set(dedup.filter(m=>dedup.filter(n=>idKey(n.witness.id)===idKey(m.witness.id)).length>1).map(m=>idKey(m.witness.id)));branchMembers=dedup.filter(m=>!conflicts.has(idKey(m.witness.id)));}
        const value={members:uniqueMembers(branchMembers),complete:branchComplete};const k=setKey(value),prior=found.get(k);
        incomplete||=!branchComplete;
        const evidence=[...ev,...(branch?.evidence??[])];
        found.set(k,{candidate:makeCandidate(value,prior?[...prior.candidate.evidence,...evidence]:evidence),approved:branchApproved||!!prior?.approved});
        if(found.size>64)return abstain('Nested membership alternative limit reached');
      }
    }
    const results=[...found.values()];
    if(results.length>1)return {state:'ambiguous',candidates:results.map(x=>x.candidate) as [Candidate<WitnessSet>,Candidate<WitnessSet>,...Candidate<WitnessSet>[]],reason:'Competing passage-scoped membership sets'};
    const x=results[0]!;
    return x.approved&&!incomplete&&supplied(c)?{state:'resolved',selected:x.candidate}:abstain(incomplete?'Group definition or nested membership incomplete':'Group membership requires applicable reviewed evidence',[x.candidate]);
  }
  const result=visit(identity.value,new Set(),0,rawSiglum);
  if(result.state==='resolved'&&witness.state!=='resolved')return abstain('Group identity not resolved',[result.selected]);
  return result;
}
function rawSiglum(a:Attestation,app:SourceDocument):string{return sourceText(app,{...a.span,end:a.qualifications[0]?.span.start??a.span.end});}
function partSet(a:Attestation,c:ReferenceContext,app:SourceDocument):Interpretation<WitnessSet>{
  const set=expandWitness(a.witness,a.span,c,rawSiglum(a,app)),candidate=only(set);
  if(!a.qualifications.length)return set;
  if(!candidate||!candidate.value.complete||candidate.value.members.length!==1||candidate.value.members[0]?.qualification!==undefined||only(a.witness)?.value.kind==='group'||a.qualifications.length!==1)return abstain('Qualification scope is not a single witness');
  const q=a.qualifications[0]!.meaning,meaning=only(q);if(!meaning)return abstain('Qualification not uniquely mapped');
  return select({complete:true,members:[{witness:candidate.value.members[0]!.witness,qualification:meaning.value}]},[...candidate.evidence,...meaning.evidence],set.state==='resolved'&&q.state==='resolved','Qualified member requires reviewed identity and meaning');
}
/** Source-qualified hyphen relation: group-first subset may be exclusion; disjoint lists may be conjunction.
 * No interpretation of overlapping, mixed, or incomplete expressions as independent attestations. */
export function resolveLinkedSet(link:LinkedAttestation,p:WitnessSetPolicy,c:ReferenceContext,app:SourceDocument):Pick<LinkedAttestation,'relation'|'witnessSet'>{
  const fail=(reason:string)=>({relation:abstain<string>(reason),witnessSet:abstain<WitnessSet>(reason)});
  const sets=link.parts.map(a=>partSet(a,c,app)),cs=sets.map(only);
  if(cs.length<2||cs.some(x=>!x?.value.complete))return fail('Linked expression requires complete unique membership candidates');
  const values=cs.map(x=>x!.value.members),base=values[0]!,tail=values.slice(1).flat(),baseIds=new Set(base.map(m=>idKey(m.witness.id)));
  const groupFirst=only(link.parts[0]!.witness)?.value.kind==='group';
  const intersects=tail.some(m=>baseIds.has(idKey(m.witness.id)));
  const evidence:Evidence[]=[ruleEvidence(p,link.span),...cs.flatMap(x=>x!.evidence)];
  let approved=reviewAllows(p,c.profileStatus)&&sets.every(x=>x.state==='resolved')&&supplied(c),members:WitnessMember[],relation:string;
  if(groupFirst&&intersects){
    if(!p.linked.groupExclusion||!tail.every(m=>baseIds.has(idKey(m.witness.id)))||base.some(m=>m.qualification!==undefined&&tail.some(t=>idKey(t.witness.id)===idKey(m.witness.id))))return fail('Group inclusion/exclusion relationship not established');
    if(new Set(tail.map(m=>idKey(m.witness.id))).size!==tail.length)return fail('Repeated or competing exclusions');
    relation='exclusion';members=[...base];
    for(const m of tail){
      const id=idKey(m.witness.id);members=members.filter(x=>idKey(x.witness.id)!==id);
      if(m.qualification!==undefined){
        const rule=p.complements.find(x=>x.excludedMeaning===m.qualification&&x.kinds.includes(m.witness.kind)&&(!x.witnesses||x.witnesses.some(w=>idKey(w)===id))&&(!x.groups||x.groups.some(g=>idKey(g)===idKey(only(link.parts[0]!.witness)!.value.id))));
        if(!rule)return fail('No applicable qualification complement');
        members.push({witness:m.witness,qualification:rule.remainingMeaning});evidence.push(ruleEvidence(rule,link.span));approved&&=reviewAllows(rule,c.profileStatus);
      }
    }
  }else{
    if(groupFirst)return fail('Group-first expression has no established exclusion relationship');
    if(!p.linked.conjunction)return fail('Linked conjunction not configured');
    relation='conjunction';members=uniqueMembers(values.flat());
    if(new Set(members.map(m=>idKey(m.witness.id))).size!==members.length)return fail('Conflicting witness qualifications in linked list');
  }
  return {relation:select(relation,evidence,approved,'Linked relationship requires reviewed convention and membership'),witnessSet:select({members,complete:true},evidence,approved,'Linked membership requires reviewed convention and evidence')};
}

/** Exact header segmentation, permitting compact adjacent sigla only when the full segment has one decomposition.
 * Keep raw text and offsets; never greedily choose a siglum prefix or infer a missing closing marker. */
export function interpretKopfleiste(input:KopfleisteInput,p:WitnessSetPolicy,c:ReferenceContext):KopfleisteResult{
  const terms:HeaderTerm[]=[];let syntax:KopfleisteResult['syntax']='complete';
  const fail=(reason:string):KopfleisteResult=>({input,syntax:'partial',complete:false,terms,universe:abstain(reason)});
  const cfg=p.header,text=input.text;
  if(!text.startsWith(cfg.prefix)||text.length>4096||input.span.end-input.span.start!==text.length)return fail('Unsupported header prefix, bounds or length');
  const sigla=[...new Set([...c.datasets.flatMap(d=>d.assertions.filter(a=>a.witness.kind!=='patristic-source').map(a=>a.siglum)),...cfg.opaqueSigla])].filter(s=>s.length>0&&!/\s/u.test(s)&&![cfg.open,cfg.close,cfg.separator].some(x=>s.includes(x)));
  // Numeric runs are indivisible; registered prime suffixes may be part of a siglum.
  const split=(raw:string):string[]|undefined=>{
    if(raw.length>256)return undefined;
    const paths=new Map<number,string[][]>([[raw.length,[[]]]]);
    for(let i=raw.length-1;i>=0;i--){const found:string[][]=[];for(const s of sigla){if(!raw.startsWith(s,i)||/\d$/u.test(s)&&/\d/u.test(raw[i+s.length]??''))continue;
      for(const suffix of paths.get(i+s.length)??[]){found.push([s,...suffix]);if(found.length>1)break;}if(found.length>1)break;}if(found.length)paths.set(i,found);}
    const result=paths.get(0);return result?.length===1?result[0]:undefined;
  };
  let i=cfg.prefix.length,previous:HeaderTerm|undefined,unscopedExclusion=false;
  function emit(raw:string,start:number,notation:HeaderTerm['notation']):HeaderTerm{
    const span={source:input.span.source,start:input.span.start+start,end:input.span.start+start+raw.length};
    const opaque=notation==='opaque'||cfg.opaqueSigla.includes(raw),witness=opaque?abstain<WitnessRef>(notation==='opaque'?'Header modifier requires an explicit interpretation and scope':'Header aggregate requires an explicit membership definition'):notation==='unknown'?abstain<WitnessRef>('Header term segmentation or scope not established'):resolveReferenceIdentity(raw,span,'witness',c);
    const membership=opaque||notation==='unknown'?undefined:expandWitness(witness,span,c,raw);
    const term:HeaderTerm={span,raw,notation:opaque?'opaque':notation,witness,...(membership?{membership}:{})};terms.push(term);return term;
  }
  const boundary=(ch:string)=>!ch||/\s/u.test(ch)||[cfg.open,cfg.close,cfg.separator].includes(ch);
  const consume=()=>{const start=i;while(i<text.length&&!boundary(text[i]!))i++;return {raw:text.slice(start,i),start};};
  while(i<text.length){
    if(/\s/u.test(text[i]!)){i++;continue;}
    if(text.startsWith(cfg.open,i)){
      const groupStart=i;i+=cfg.open.length;const startMarker=text.startsWith(cfg.separator,i);if(startMarker)i+=cfg.separator.length;
      const piece=consume();const endMarker=text.startsWith(cfg.separator,i);if(endMarker)i+=cfg.separator.length;
      if(!piece.raw||!text.startsWith(cfg.close,i)||startMarker&&endMarker)return fail('Malformed fragmentary header notation');
      i+=cfg.close.length;
      if(cfg.opaqueModifiers?.includes(piece.raw)){syntax='partial';emit(text.slice(groupStart,i),groupStart,'opaque');previous=undefined;continue;}
      const parts=split(piece.raw);if(!parts||parts.length!==1){syntax='partial';emit(piece.raw,piece.start,'unknown');previous=undefined;continue;}
      emit(parts[0]!,piece.start,startMarker?'ends':endMarker?'starts':'fragmentary');previous=undefined;continue;
    }
    if(text.startsWith(cfg.separator,i)){
      const markerStart=i;i+=cfg.separator.length;const piece=consume(),parts=split(piece.raw);
      if(!piece.raw)return fail('Unscoped or ambiguous header exclusion');
      if(!previous||!parts||parts.length!==1||only(previous.witness)?.value.kind!=='group'){
        // Retain the whole opaque exclusion and continue only at a known lexical boundary.
        // Its affected base may be unknown, so do not project ANY availability universe.
        syntax='partial';unscopedExclusion=true;emit(text.slice(markerStart,i),markerStart,'unknown');previous=undefined;continue;
      }
      const base=only(previous.membership??abstain<WitnessSet>('No base')),excluded=emit(parts[0]!,piece.start,'excluded'),sub=only(excluded.membership??abstain<WitnessSet>('No exclusion'));
      if(only(previous.witness)?.value.kind!=='group'||!base||!sub||!base.value.complete||!sub.value.complete||!sub.value.members.every(m=>base.value.members.some(b=>key(b)===key(m)))){syntax='partial';}
      // Do not guess whether another hyphen links an independent group.
      continue;
    }
    const piece=consume();if(!piece.raw)return fail('Unexpected header marker');const parts=split(piece.raw);
    if(!parts){syntax='partial';emit(piece.raw,piece.start,'unknown');previous=undefined;continue;}
    let offset=piece.start;for(const raw of parts){previous=emit(raw,offset,'present');offset+=raw.length;}
  }
  if(unscopedExclusion)return fail('Unscoped or ambiguous header exclusion');
  const observations=new Map<string,HeaderMember>(),conflicts=new Set<string>();let complete=syntax==='complete'&&terms.length>0,approved=reviewAllows(p,c.profileStatus)&&supplied(c)&&!!c.passage;
  const evidence:Evidence[]=[ruleEvidence(p,input.span)];
  // A scoped exclusion overrides only its immediately preceding base, not an unrelated positive occurrence.
  // Collect per-base sets before union to detect contradictory duplicate declarations.
  let baseObservations:HeaderMember[]=[];
  function flush(){for(const member of baseObservations){const k=key(member),prior=observations.get(k);if(conflicts.has(k))continue;if(prior&&prior.availability!==member.availability){complete=false;conflicts.add(k);observations.delete(k);continue;}observations.set(k,member);}baseObservations=[];}
  for(const t of terms){const membership=t.membership,cs=membership?only(membership):undefined;
    if(t.notation!=='excluded')flush();
    if(!cs){complete=false;continue;}
    evidence.push(...cs.evidence);complete&&=cs.value.complete;approved&&=membership!.state==='resolved';
    const members=cs.value.members.filter(m=>cfg.availabilityKinds.includes(m.witness.kind));if(!members.length)complete=false;
    if(t.notation==='excluded'){
      for(const m of members){const k=key(m),index=baseObservations.findIndex(x=>key(x)===k&&x.availability==='available');if(index<0){complete=false;continue;}baseObservations[index]={...m,availability:'unavailable'};}
    }else{
      baseObservations=members.map(m=>({...m,availability:t.notation==='present'?'available':'fragmentary'}));
    }
  }
  flush();const values=[...observations.values()];
  const universe=select(values,evidence,approved&&complete,'Header universe incomplete or requires reviewed passage evidence');
  return {input,syntax,complete,terms,universe};
}
/** Validate attachment to the same original document, before the selected excerpt. */
export function validKopfleisteInput(input:KopfleisteInput,app:SourceDocument):boolean{
  const s=input.span,parent=app.parentSpan;
  return typeof input.text==='string'&&invalidUtf16Offset(input.text)===undefined&&!!s&&!!parent&&idKey(s.source)===idKey(parent.source)&&Number.isSafeInteger(s.start)&&Number.isSafeInteger(s.end)&&s.start>=0&&s.end<=parent.start&&s.end-s.start===input.text.length;
}
function availability(a:Attestation,header:KopfleisteResult|undefined,c:ReferenceContext,app:SourceDocument):Interpretation<Availability>{
  if(!header)return abstain('Kopfleiste/group availability not resolved');
  const w=only(a.witness),u=only(header.universe);if(!w||!u)return abstain('Header or witness not uniquely interpreted');
  const expanded=expandWitness(a.witness,a.span,c,rawSiglum(a,app)),set=only(expanded);if(!set||set.value.members.length!==1||w.value.kind==='group')return abstain('Availability of a qualified alias or group is not uniquely established');
  const member=u.value.find(m=>key(m)===key(set.value.members[0]!));
  if(!member)return abstain('Witness not established by the header (absence is not unavailability)');
  const spans=header.terms.filter(t=>t.membership&&only(t.membership)?.value.members.some(m=>key(m)===key(set.value.members[0]!))).map(t=>t.span);
  const evidence=u.evidence.filter(e=>e.span&&(e.span.start===header.input.span.start&&e.span.end===header.input.span.end||spans.some(s=>s.start===e.span!.start&&s.end===e.span!.end)));
  return select(member.availability,evidence,header.universe.state==='resolved'&&a.witness.state==='resolved'&&expanded.state==='resolved','Header availability requires reviewed applicable evidence');
}
/** Complement groundwork. Caller must establish complete explicit evidence scope independently;
 * fragmentary availability or qualified support cannot authorize a whole-witness complement. */
export function resolveRemainder(header:KopfleisteResult,explicit:Interpretation<WitnessSet>,explicitComplete:boolean,p:WitnessSetPolicy,span:SourceSpan,c:ReferenceContext):Interpretation<WitnessSet>{
  if(!reviewAllows(p,c.profileStatus)||!supplied(c)||!c.passage||!explicitComplete||!header.complete||header.universe.state!=='resolved'||explicit.state!=='resolved'||!explicit.selected.value.complete||explicit.selected.value.members.some(m=>m.qualification!==undefined)||header.universe.selected.value.some(m=>(m.availability==='fragmentary'||m.qualification!==undefined)&&p.remainderKinds.includes(m.witness.kind)))return abstain('Remainder requires complete unqualified reviewed evidence and availability');
  if(JSON.stringify(interpretKopfleiste(header.input,p,c))!==JSON.stringify(header))return abstain('Header does not match the current passage and references');
  const available=header.universe.selected.value.filter(m=>m.availability==='available'&&p.remainderKinds.includes(m.witness.kind));
  const listed=new Set(explicit.selected.value.members.map(m=>idKey(m.witness.id)));
  if(explicit.selected.value.members.some(m=>p.remainderKinds.includes(m.witness.kind)&&!available.some(a=>idKey(a.witness.id)===idKey(m.witness.id))))return abstain('Explicit witness outside available complement universe');
  return {state:'resolved',selected:makeCandidate({complete:true,members:available.filter(m=>!listed.has(idKey(m.witness.id))).map(m=>({witness:m.witness}))},[ruleEvidence(p,span),...header.universe.selected.evidence,...explicit.selected.evidence])};
}
/** Apply to every evidence scope, never move counter-attestations into a variant's evidence. */
export function applyWitnessSets(entries:readonly SemanticEntry[],p:WitnessSetPolicy,c:ReferenceContext,app:SourceDocument,header?:KopfleisteResult):SemanticEntry[]{
  function attestation(a:Attestation):Attestation{
    const {witnessSet:_old,...rest}=a;const isGroup=candidates(a.witness).some(x=>x.value.kind==='group');
    return {...rest,availability:availability(a,header,c,app),exclusions:a.exclusions.map(attestation),...(isGroup?{witnessSet:partSet(a,c,app)}:{})};
  }
  function evidence<T extends SemanticEvidence>(e:T):T{return {...e,attestations:e.attestations.map(attestation),...(e.linkedAttestations?{linkedAttestations:e.linkedAttestations.map(l=>({...l,parts:l.parts.map(attestation),...resolveLinkedSet(l,p,c,app)}))}:{}),...(e.versionExclusions?{versionExclusions:e.versionExclusions.map(x=>({...x,version:attestation(x.version)}))}:{})};}
  function reading(r:SemanticReading):SemanticReading{return {...evidence(r),subreadings:r.subreadings.map(reading),...(r.counterEvidence?{counterEvidence:r.counterEvidence.map(evidence)}:{})};}
  return entries.map(e=>({...e,readings:e.readings.map(reading),...(e.lemmaEvidence?{lemmaEvidence:evidence(e.lemmaEvidence)}:{})}));
}

/** The only supported scope is an explicitly declared partition of one complete
 * variation unit into lemma support and mutually exclusive whole substitutions.
 * Do not treat qualified, nested, counter-, citation or operation evidence as a
 * physical-witness partition. Shared by the projector and interchange validator. */
export function scopedRemainder(entry:SemanticEntry,app:SourceDocument):{reading:SemanticReading;explicit:readonly SemanticEvidence[]}|undefined{
  const lemma=entry.lemma, le=entry.lemmaEvidence;
  if(entry.syntax!=='matched'||entry.unsupported.length||lemma?.notation!=='explicit'||lemma.target.state!=='resolved'||lemma.target.selected.value.kind!=='segments'||lemma.target.selected.value.segments.length!==1||!le||le.remainders?.length)return;
  const rs=entry.readings.filter(r=>r.remainders?.length);
  if(rs.length!==1||rs[0]!.remainders!.length!==1)return;
  const rd=rs[0]!;
  if(entry.readings.some(r=>r.operation.state!=='resolved'||r.operation.selected.value!=='substitution'||r.textSpans.length!==1||r.target!==undefined||r.subreadings.length||r.nestedScope||r.counterEvidence?.length||r.variantNotation||r.transpositionOperands?.length||r.placement||r.omissionCause||r.agreements?.length||r.contextualNotes.length||r.notes.length))return;
  // Identical written alternatives are not a proven mutually exclusive partition.
  const written=(s:SourceSpan)=>sourceText(app,s).normalize('NFC').trim().replace(/\s+/gu,' ').toLowerCase();
  const texts=entry.readings.map(r=>written(r.textSpans[0]!));
  if(texts.some(t=>!t||t===written(lemma.span))||new Set(texts).size!==texts.length)return;
  if(rd.attestations.length||rd.linkedAttestations?.length||rd.citations.length||rd.versionExclusions?.length)return;
  const explicit=[le,...entry.readings.filter(r=>r!==rd)];
  const simple=(a:Attestation)=>a.basis==='explicit'&&!a.qualifications.length&&!a.exclusions.length;
  if(explicit.some(e=>e.citations.length||e.versionExclusions?.length||e.remainders?.length||(!e.attestations.length&&!e.linkedAttestations?.length)||e.attestations.some(a=>!simple(a))||e.linkedAttestations?.some(l=>l.parts.some(a=>!simple(a)))))return;
  return {reading:rd,explicit};
}
/** Compute a reviewed, passage-local remainder. Explicit sets are expanded first,
 * and no overlapping support across distinct readings is silently deduplicated. */
export function applyScopedRemainders(entries:readonly SemanticEntry[],rules:SemanticRules,c:ReferenceContext,app:SourceDocument,header:KopfleisteResult|undefined,completePassage:boolean):SemanticEntry[]{
  const policy=rules.witnessSets, mapping=rules.remainder, scope=mapping?.scope;
  if(!policy||!mapping||!scope||!header||!completePassage||c.profileStatus==='draft'||!reviewAllows(mapping,c.profileStatus)||!reviewAllows(scope,c.profileStatus))return [...entries];
  return entries.map(entry=>{
    const eligible=scopedRemainder(entry,app);if(!eligible)return entry;
    const {reading,explicit}=eligible, remainder=reading.remainders![0]!;
    const members:WitnessMember[]=[],ev:Evidence[]=[ruleEvidence(scope,entry.span),ruleEvidence(mapping,remainder.span)];
    const prior=new Set<string>();
    for(const e of explicit){
      const sets=[...e.attestations.map(a=>partSet(a,c,app)),...(e.linkedAttestations??[]).map(l=>l.witnessSet)];
      const local:WitnessMember[]=[];
      for(const set of sets){
        if(set?.state!=='resolved'||!set.selected.value.complete||set.selected.value.members.some(m=>m.qualification!==undefined||!policy.remainderKinds.includes(m.witness.kind)))return entry;
        local.push(...set.selected.value.members);ev.push(...set.selected.evidence);
      }
      const dedup=uniqueMembers(local);if(!dedup.length||dedup.some(m=>prior.has(idKey(m.witness.id))))return entry;
      for(const m of dedup)prior.add(idKey(m.witness.id));members.push(...dedup);
    }
    const explicitSet:Interpretation<WitnessSet>={state:'resolved',selected:makeCandidate({complete:true,members},ev)};
    const witnessSet=resolveRemainder(header,explicitSet,true,policy,remainder.span,c);
    if(witnessSet.state!=='resolved')return entry;
    // An empty complement cannot positively attest the written reading; leave it for review.
    if(!witnessSet.selected.value.members.length||header.universe.state!=='resolved')return entry;
    const proof={kind:scope.kind,entry:entry.span,header:header.input.span,available:header.universe.selected.value.filter(m=>m.availability==='available'&&policy.remainderKinds.includes(m.witness.kind)).map(m=>m.witness),excluded:members.map(m=>m.witness)};
    return {...entry,readings:entry.readings.map(r=>r===reading?{...r,remainders:[{...remainder,witnessSet,scope:proof}]}:r)};
  });
}
