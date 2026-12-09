import type { EvidenceRegistry, EvidenceRecordRef, EvidenceSourceLink } from './evidence-registry.js';
import type { Attestation, Interpretation, WitnessRef, WitnessMember } from './interpretation.js';
import type { ReferenceDataset } from './profile.js';
import type { SemanticEvidence, SemanticReading, SemanticWorkbenchResult } from './semantic.js';
import { referenceScope } from './semantic-profile.js';
import { idKey, makeSpan, sourceText, type PassageRef, type SourceSpan, type VersionRef } from './source.js';
import type { HeaderTerm } from './witness-sets.js';

// Descriptions of physical text and editorial collation are not availability assertions.
const kinds=['described-content','missing-text','original-text-missing','fragmentary-content','supplemented-content','not-collated','silence-unsafe','word-boundary'] as const;
export type ExtentKind=typeof kinds[number];
interface Boundary {readonly chapter:number;readonly verse:number;readonly inclusive:boolean}
export interface ExtentAssertion {
 readonly id:string;readonly siglum:string;readonly catalogueSiglum:string;readonly kind:ExtentKind;
 readonly from:Boundary|null;readonly through:Boundary|null;
 readonly source:EvidenceRecordRef & {readonly paragraphId:string;readonly start:number;readonly end:number};
 readonly note:string;
}
export interface BoundExtent extends ExtentAssertion {
 readonly witness:WitnessRef;readonly qualification?:string;readonly sourceLink:EvidenceSourceLink;
 readonly sourceDocument: {readonly id:string;readonly sha256:string};
}
export interface HeaderDefinition {readonly id:string;readonly notation:HeaderTerm['notation'];readonly raw?:string;readonly note:string;readonly source:EvidenceRecordRef;readonly sourceLink:EvidenceSourceLink;readonly sourceDocument:{readonly id:string;readonly sha256:string}}
export interface AvailabilityEvidence {
 readonly id:string;readonly version:string;readonly status:'draft';readonly work:string;readonly references:VersionRef;
 readonly edition:ReferenceDataset['edition'];readonly sourceEditionId:string;readonly assertions:readonly BoundExtent[];
 readonly headerDefinitions:readonly HeaderDefinition[];
 readonly matchesReferences:(refs:ReferenceDataset)=>boolean;
}
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const str=(x:unknown):x is string=>typeof x==='string'&&x.trim().length>0;
const pos=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;
const idx=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const boundary=(x:unknown):x is Boundary=>obj(x)&&pos(x.chapter)&&pos(x.verse)&&typeof x.inclusive==='boolean';
const cmp=(a:{chapter:number;verse:number},b:{chapter:number;verse:number})=>a.chapter-b.chapter||a.verse-b.verse;
const sameVersion=(a:unknown,b:VersionRef)=>obj(a)&&a.id===b.id&&a.version===b.version;
const invalid=()=>{throw Error('Invalid draft availability evidence or reference/source binding');};
function immutable<T>(x:T):T{if(x&&typeof x==='object'){for(const v of Object.values(x))immutable(v);Object.freeze(x);}return x;}
/** Validate explicit, manually extracted interval assertions against the current registry.
 * No prose parser, inferred label, identity alias or complement is created here. */
export function bindAvailabilityEvidence(input:unknown,refs:ReferenceDataset,registry:EvidenceRegistry,actualSourceHashes:Readonly<Record<string,string>>):AvailabilityEvidence {
 if(!obj(input)||!str(input.id)||!str(input.version)||input.status!=='draft'||!str(input.work)||!sameVersion(input.edition,refs.edition)||!sameVersion(input.references,refs)||input.sourceEditionId!==registry.editionId||!Array.isArray(input.assertions)||!input.assertions.length||input.assertions.length>4096)throw Error('Invalid availability evidence dataset');
 // Hashing is an I/O adapter responsibility. Verify its snapshot identities before binding.
 if(!obj(input.sourceSnapshots)||!Object.keys(input.sourceSnapshots).length||!Object.entries(input.sourceSnapshots).every(([f,h])=>typeof h==='string'&&/^[a-f0-9]{64}$/u.test(h)&&Object.hasOwn(registry.collection.files,f)&&actualSourceHashes[f]===h))throw Error('Availability source snapshot mismatch');
 const pinned=input.sourceSnapshots,hasPin=(file:string)=>Object.hasOwn(pinned,file);
 const ids=new Set<string>(),assertions:BoundExtent[]=[];
 for(const a of input.assertions){
  if(!obj(a)||!str(a.id)||ids.has(a.id)||!str(a.siglum)||!str(a.catalogueSiglum)||!str(a.note)||!kinds.includes(a.kind as ExtentKind)||!(a.from===null||boundary(a.from))||!(a.through===null||boundary(a.through))||a.from===null&&a.through===null||!obj(a.source)||!str(a.source.file)||!str(a.source.recordId)||!str(a.source.paragraphId)||!idx(a.source.start)||!idx(a.source.end)||a.source.start>=a.source.end)throw Error('Invalid availability assertion');
  if(a.from&&a.through&&(cmp(a.from,a.through)>0||cmp(a.from,a.through)===0&&(!a.from.inclusive||!a.through.inclusive)))invalid();
  const source=a.source,loc=registry.getRecord({file:source.file as string,recordId:source.recordId as string}),p=loc?.paragraphs.find(x=>x.id===source.paragraphId);
  if(!loc||!hasPin(loc.ref.file)||!hasPin(loc.document.declaration.file)||!p||loc.record.notation!==a.catalogueSiglum||a.source.end>p.text.length||[a.source.start,a.source.end].some(n=>n>0&&n<p.text.length&&/[\uD800-\uDBFF]/u.test(p.text[n-1]!)&&/[\uDC00-\uDFFF]/u.test(p.text[n]!)))throw Error('Availability source anchor/notation mismatch');
  const matches=refs.assertions.filter(r=>r.siglum===a.siglum&&r.witness.kind==='manuscript');
  const catalogue=refs.assertions.filter(r=>r.siglum===a.catalogueSiglum&&r.witness.kind==='manuscript');
  if(matches.length!==1||catalogue.length!==1||matches[0]!.setMember?.kind==='identity-only'||catalogue[0]!.setMember!==undefined||idKey(matches[0]!.witness.id)!==idKey(catalogue[0]!.witness.id)||a.siglum!==a.catalogueSiglum&&matches[0]!.setMember?.kind!=='qualified')throw Error('Availability subject is not uniquely bound to a manuscript/qualified alias');
  const m=matches[0]!;
  // Keep the entire private anchor by coordinate, not by copying the source paragraph into the profile.
  const x=a as unknown as ExtentAssertion;ids.add(x.id);
  assertions.push({id:x.id,siglum:x.siglum,catalogueSiglum:x.catalogueSiglum,kind:x.kind,note:x.note,source:{file:x.source.file,recordId:x.source.recordId,paragraphId:x.source.paragraphId,start:x.source.start,end:x.source.end},from:x.from?{chapter:x.from.chapter,verse:x.from.verse,inclusive:x.from.inclusive}:null,through:x.through?{chapter:x.through.chapter,verse:x.through.verse,inclusive:x.through.inclusive}:null,witness:{kind:m.witness.kind,id:{...m.witness.id,edition:{...m.witness.id.edition}}},...(m.setMember?.kind==='qualified'?{qualification:m.setMember.qualification}:{}),sourceLink:loc.record.source,sourceDocument:{id:loc.document.declaration.id,sha256:loc.document.declaration.sha256}});
 }
 const headerDefinitions:HeaderDefinition[]=[];
 if(!Array.isArray(input.headerDefinitions)||input.headerDefinitions.length>256)throw Error('Invalid header definitions');
 for(const h of input.headerDefinitions){
  if(!obj(h)||!str(h.id)||ids.has(h.id)||!str(h.note)||!['present','fragmentary','starts','ends','excluded','opaque'].includes(h.notation as string)||h.notation==='opaque'&&!str(h.raw)||h.notation!=='opaque'&&h.raw!==undefined||!obj(h.source)||!str(h.source.file)||!str(h.source.recordId))throw Error('Invalid header definition');
  const loc=registry.getRecord({file:h.source.file,recordId:h.source.recordId});if(!loc||!hasPin(loc.ref.file)||!hasPin(loc.document.declaration.file)||typeof loc.record.meaning!=='string')throw Error('Header definition source not found');
  if(headerDefinitions.some(d=>d.notation===h.notation&&d.raw===h.raw))throw Error('Duplicate header selector');
  ids.add(h.id);headerDefinitions.push({id:h.id,notation:h.notation as HeaderTerm['notation'],...(str(h.raw)?{raw:h.raw}:{}),note:h.note,source:loc.ref,sourceLink:loc.record.source,sourceDocument:{id:loc.document.declaration.id,sha256:loc.document.declaration.sha256}});
 }
 const snapshot=JSON.stringify(refs);
 return immutable({id:input.id,version:input.version,status:'draft',work:input.work,edition:{...refs.edition},references:{id:refs.id,version:refs.version},sourceEditionId:registry.editionId,assertions,headerDefinitions,matchesReferences:(r:ReferenceDataset)=>JSON.stringify(r)===snapshot});
}
function candidates<T>(i:Interpretation<T>){return i.state==='resolved'?[i.selected]:i.candidates;}
function subjectMatches(f:BoundExtent,m:WitnessMember){return idKey(f.witness.id)===idKey(m.witness.id)&&f.qualification===m.qualification;}
function within(f:BoundExtent,at:{chapter:number;verse:number}){return (!f.from||cmp(at,f.from)>0||cmp(at,f.from)===0&&f.from.inclusive)&&(!f.through||cmp(at,f.through)<0||cmp(at,f.through)===0&&f.through.inclusive);}
interface HeaderObservation {readonly span:SourceSpan;readonly raw:string;readonly notation:HeaderTerm['notation'];readonly basis:'direct'|'group-member-candidate';readonly candidateIndex:number;readonly membershipState:string;readonly complete:boolean}
interface AttestationObservation {readonly span:SourceSpan;readonly siglumSpan:SourceSpan;readonly path:string;readonly qualifications:readonly SourceSpan[];readonly identityState:string;readonly availability:Attestation['availability']}
export interface ExtentObservation {readonly assertionId:string;readonly siglum:string;readonly kind:ExtentKind;readonly header:readonly HeaderObservation[];readonly headerUniverse:readonly {readonly state:string;readonly availability:string;readonly candidateIndex:number}[];readonly attestations:readonly AttestationObservation[];readonly reviewFlags:readonly ('header-candidate-vs-missing-text'|'explicit-notation-vs-missing-text'|'header-candidate-vs-not-collated'|'explicit-notation-vs-not-collated')[]}
export interface AvailabilityReview {readonly status:'draft-observations'|'passage-not-established'|'references-not-matched';readonly passage?:PassageRef;readonly observations:readonly ExtentObservation[];readonly headerDefinitions?:readonly {readonly id:string;readonly span:SourceSpan;readonly raw:string;readonly notation:HeaderTerm['notation']}[]}
/** Separately inspect the already parsed scopes. No updates to header, attestation, identity,
 * membership, universe, semantic model or remainder. An empty observation is not absence. */
export function inspectAvailability(run:SemanticWorkbenchResult,data:AvailabilityEvidence,refs:ReferenceDataset):AvailabilityReview {
 const at=run.semantics.completeMainTextPassage;
 if(!at||!sameVersion(at.edition,data.edition)||at.work!==data.work||!/^\d+$/u.test(at.chapter)||!/^\d+$/u.test(at.verse)||!pos(Number(at.chapter))||!pos(Number(at.verse))||run.semantics.status==='failed'||run.semantics.status==='not-configured')return {status:'passage-not-established',observations:[]};
 if(!data.matchesReferences(refs)||!sameVersion(refs,data.references)||!sameVersion(refs.edition,data.edition)||!run.semantics.references.some(r=>sameVersion(r,data.references)))return {status:'references-not-matched',observations:[]};
 const app=run.syntax.apparatus.source,header=run.semantics.kopfleiste;
 const mapped=(s:SourceSpan):SourceSpan=>app.parentSpan?{source:app.parentSpan.source,start:app.parentSpan.start+s.start,end:app.parentSpan.start+s.end}:s;
 const observations:ExtentObservation[]=[];
 const active=data.assertions.filter(f=>within(f,{chapter:Number(at.chapter),verse:Number(at.verse)})&&refs.assertions.some(a=>a.siglum===f.siglum&&idKey(a.witness.id)===idKey(f.witness.id)&&referenceScope(a.scope,refs.edition,at)!=='outside'));
 for(const f of active){
  const terms:HeaderObservation[]=[],attestations:AttestationObservation[]=[];
  for(const t of header?.terms??[]){
   if(!t.membership)continue;
   const direct=t.raw===f.siglum&&candidates(t.witness).length===1&&candidates(t.witness).some(x=>idKey(x.value.id)===idKey(f.witness.id));
   const group=candidates(t.witness).length===1&&candidates(t.witness)[0]!.value.kind==='group';
   if(!direct&&!group)continue;
   candidates(t.membership).forEach((m,i)=>{if(m.value.members.some(x=>subjectMatches(f,x)))terms.push({span:t.span,raw:t.raw,notation:t.notation,basis:direct?'direct':'group-member-candidate',candidateIndex:i,membershipState:t.membership!.state,complete:m.value.complete});});
  }
  function visit(a:Attestation,path:string){
   const end=a.qualifications[0]?.span.start??a.span.end,siglumSpan=makeSpan(app,a.span.start,end);
   const ids=candidates(a.witness);
   if(a.basis==='explicit'&&sourceText(app,siglumSpan)===f.siglum&&ids.length===1&&idKey(ids[0]!.value.id)===idKey(f.witness.id))attestations.push({span:mapped(a.span),siglumSpan:mapped(siglumSpan),path,qualifications:a.qualifications.map(q=>mapped(q.span)),identityState:a.witness.state,availability:a.availability});
   a.exclusions.forEach((v,i)=>visit(v,`${path}.exclusions.${i}`));
  }
  function evidence(e:SemanticEvidence,path:string){e.attestations.forEach((a,i)=>visit(a,`${path}.attestations.${i}`));e.linkedAttestations?.forEach((l,i)=>l.parts.forEach((a,j)=>visit(a,`${path}.linkedAttestations.${i}.parts.${j}`)));e.versionExclusions?.forEach((x,i)=>visit(x.version,`${path}.versionExclusions.${i}.version`));}
  function reading(r:SemanticReading,path:string){evidence(r,path);r.subreadings.forEach((s,i)=>reading(s,`${path}.subreadings.${i}`));r.counterEvidence?.forEach((c,i)=>evidence(c,`${path}.counterEvidence.${i}`));}
  run.semantics.entries.forEach((e,i)=>{if(e.syntax!=='matched')return;if(e.lemmaEvidence)evidence(e.lemmaEvidence,`entries.${i}.lemmaEvidence`);e.readings.forEach((r,j)=>reading(r,`entries.${i}.readings.${j}`));});
  const universe=header?candidates(header.universe).flatMap((c,i)=>c.value.filter(x=>subjectMatches(f,x)).map(x=>({state:header.universe.state,availability:x.availability,candidateIndex:i}))):[];
  const flags:ExtentObservation['reviewFlags'][number][]=[];
  // The page header is not a verse-level claim, and a draft group set is not a direct observation.
  if(f.kind==='missing-text'||f.kind==='not-collated'){
   if(universe.some(x=>x.availability==='available'))flags.push(f.kind==='missing-text'?'header-candidate-vs-missing-text':'header-candidate-vs-not-collated');
   if(attestations.some(a=>!a.qualifications.length&&!a.path.includes('.exclusions.')&&!a.path.includes('.versionExclusions.')&&!a.path.includes('.linkedAttestations.')))flags.push(f.kind==='missing-text'?'explicit-notation-vs-missing-text':'explicit-notation-vs-not-collated');
  }
  observations.push({assertionId:f.id,siglum:f.siglum,kind:f.kind,header:terms,headerUniverse:universe,attestations,reviewFlags:flags});
 }
 const headerDefinitions=(header?.terms??[]).flatMap(t=>data.headerDefinitions.filter(h=>h.notation===t.notation&&(h.raw===undefined||h.raw===t.raw)).map(h=>({id:h.id,span:t.span,raw:t.raw,notation:t.notation})));
 return {status:'draft-observations',passage:at,observations,headerDefinitions};
}
