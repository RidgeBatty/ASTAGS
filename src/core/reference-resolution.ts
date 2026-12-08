import type { CitationReferenceUse } from './evidence-provenance.js';
import type { EvidenceBindings } from './evidence-bindings.js';
import type { ReferenceDataset, ReferenceScope, ReviewStatus, WorkAssertion } from './profile.js';
import type { Candidate, Interpretation, WitnessRef, Evidence, Citation, SyntaxNode, Qualification } from './interpretation.js';
import { idKey, makeSpan, sourceText, type SourceDocument, type QualifiedId, type PassageRef, type SourceSpan, type VersionRef } from './source.js';
import { referenceScope, type SemanticRules } from './semantic-profile.js';

interface Assertion {readonly source:string;readonly status:ReviewStatus;readonly reviewer?:string;readonly scope:ReferenceScope}
interface Match<T> {readonly value:T;readonly id:QualifiedId;readonly assertion:Assertion;readonly dataset:ReferenceDataset;readonly description?:string}
export interface ReferenceContext {readonly datasets:readonly ReferenceDataset[];readonly declarations:readonly VersionRef[];readonly profileStatus:ReviewStatus;readonly passage?:PassageRef|undefined}
export function reviewAllows(a:{status?:ReviewStatus},profileStatus:ReviewStatus):boolean {
  return a.status==='reviewed'||a.status==='synthetic'&&profileStatus==='synthetic';
}
function allSupplied(c:ReferenceContext):boolean {return c.declarations.every(d=>c.datasets.some(r=>r.id===d.id&&r.version===d.version));}
function resolve<T>(matches:readonly Match<T>[],span:SourceSpan,c:ReferenceContext,selectionAllowed=true):Interpretation<T>{
  const classified=matches.map(m=>({...m,applicability:referenceScope(m.assertion.scope,m.dataset.edition,c.passage)}));
  const plausible=classified.filter(m=>m.applicability!=='outside');
  // Retain excluded evidence if nothing is applicable, but never let it compete with an applicable identity.
  const pool=plausible.length?plausible:classified;
  const grouped=new Map<string,{value:T;evidence:Evidence[]}>();
  for(const m of pool){
    const key=idKey(m.id),group=grouped.get(key)??{value:m.value,evidence:[]};
    group.evidence.push({kind:'reference',description:`${m.description?m.description+' · ':''}${m.assertion.source} · ${m.assertion.status}${m.assertion.reviewer?' · reviewer: '+m.assertion.reviewer:''} · ${m.assertion.scope.kind} · ${m.applicability}`,span,authority:{id:m.dataset.id,version:m.dataset.version}});
    grouped.set(key,group);
  }
  const candidates:Candidate<T>[]=[...grouped.values()].map(g=>({value:g.value,evidence:g.evidence as [Evidence,...Evidence[]]}));
  const reason=plausible.length===0?'No applicable reference assertion':candidates.length>1?'Multiple possible reference identities for this passage':!allSupplied(c)?'Declared reference datasets missing':!selectionAllowed?'Author identity not resolved':'Reference assertion is draft or scope/review not established';
  if(plausible.length&&candidates.length>1)return {state:'ambiguous',candidates:candidates as [Candidate<T>,Candidate<T>,...Candidate<T>[]],reason};
  if(selectionAllowed&&allSupplied(c)&&candidates.length===1&&plausible.some(m=>m.applicability==='applicable'&&reviewAllows(m.assertion,c.profileStatus)))return {state:'resolved',selected:candidates[0]!};
  return {state:'unresolved',candidates,reason};
}
/** Exact siglum, contextual role, scoped assertions and distinct identities; no group expansion. */
export function resolveReferenceIdentity(raw:string,span:SourceSpan,role:'witness'|'author',c:ReferenceContext):Interpretation<WitnessRef>{
  return resolve(c.datasets.flatMap(dataset=>dataset.assertions.filter(a=>a.siglum===raw&&(role==='author'?a.witness.kind==='patristic-source':a.witness.kind!=='patristic-source')).map(a=>({value:a.witness,id:a.witness.id,assertion:a,dataset}))),span,c);
}
/** Consume only the exact existing manuscript assertion behind a single identity candidate.
 * Unknown passage scope permits a draft catalogue classification, not passage availability.
 * Competing or out-of-scope assertions cannot authorize actual use. */
export function resolveManuscriptClassification(raw:string,span:SourceSpan,witness:Interpretation<WitnessRef>,c:ReferenceContext,bindings?:EvidenceBindings):Pick<import('./interpretation.js').Attestation,'manuscriptClassification'|'referenceUse'>{
  if(!bindings||!allSupplied(c))return {};
  const possible=witness.state==='resolved'?[witness.selected]:witness.state==='unresolved'?witness.candidates:[];
  if(possible.length!==1||possible[0]!.value.kind!=='manuscript')return {};
  const identity=possible[0]!.value.id;
  const matches=c.datasets.flatMap(dataset=>dataset.assertions.filter(a=>a.siglum===raw&&a.witness.kind==='manuscript'&&idKey(a.witness.id)===idKey(identity)&&referenceScope(a.scope,dataset.edition,c.passage)!=='outside').map(a=>({a,dataset})));
  if(matches.length!==1)return {};
  const {dataset}=matches[0]!;
  const use=bindings.get({kind:'reference',dataset:{id:dataset.id,version:dataset.version},siglum:raw,witnessKind:'manuscript',localId:identity.localId})?.manuscriptProvenance;
  if(!use)return {};
  return {referenceUse:use,manuscriptClassification:{state:'unresolved',reason:'Manuscript catalogue classification requires scholarly review; passage availability is separate',candidates:[{value:use.definition.manuscriptKind,evidence:[{kind:'reference',description:`Draft manuscript catalogue classification · ${use.catalogFile}#${use.recordId}`,span,authority:use.dataset}]}]}};
}
/** Retain the exact version catalogue definition, never expand a version-local source
 * into a Greek manuscript, parent version or available witness. */
export function resolveVersionDefinition(raw:string,witness:Interpretation<WitnessRef>,c:ReferenceContext,bindings?:EvidenceBindings):Pick<import('./interpretation.js').Attestation,'versionDefinition'>{
  if(!bindings||!allSupplied(c))return {};
  const possible=witness.state==='resolved'?[witness.selected]:witness.state==='unresolved'?witness.candidates:[];
  if(possible.length!==1||possible[0]!.value.kind!=='version')return {};
  const identity=possible[0]!.value.id;
  const matches=c.datasets.flatMap(dataset=>dataset.assertions.filter(a=>a.siglum===raw&&a.witness.kind==='version'&&idKey(a.witness.id)===idKey(identity)&&referenceScope(a.scope,dataset.edition,c.passage)!=='outside').map(a=>({a,dataset})));
  if(matches.length!==1)return {};
  const {dataset}=matches[0]!;
  const use=bindings.get({kind:'reference',dataset:{id:dataset.id,version:dataset.version},siglum:raw,witnessKind:'version',localId:identity.localId})?.versionProvenance;
  return use?{versionDefinition:use}:{};
}
/** Consume catalogue descriptions only for uniquely supported existing author/default-work candidates.
 * No selection, locator mapping, or inherited continuation scope follows from draft descriptions. */
export function resolveCitationDefinitions(raw:string,author:Interpretation<WitnessRef>,work:Interpretation<QualifiedId>|undefined,hasNamedWork:boolean,c:ReferenceContext,bindings?:EvidenceBindings,namedNotation?:string):readonly CitationReferenceUse[]{
  if(!bindings||!allSupplied(c))return [];
  const possible=author.state==='resolved'?[author.selected]:author.state==='unresolved'?author.candidates:[];
  if(possible.length!==1||possible[0]!.value.kind!=='patristic-source')return [];
  const identity=possible[0]!.value.id;
  const matches=c.datasets.flatMap(dataset=>dataset.assertions.filter(a=>a.siglum===raw&&a.witness.kind==='patristic-source'&&idKey(a.witness.id)===idKey(identity)&&referenceScope(a.scope,dataset.edition,c.passage)!=='outside').map(a=>({a,dataset})));
  if(matches.length!==1)return [];
  const {dataset}=matches[0]!,ref={id:dataset.id,version:dataset.version};
  const authorUse=bindings.get({kind:'reference',dataset:ref,siglum:raw,witnessKind:'patristic-source',localId:identity.localId})?.citationProvenance;
  const uses:CitationReferenceUse[]=authorUse?.kind==='author-definition'?[authorUse]:[];
  const works=work?.state==='resolved'?[work.selected]:work?.state==='unresolved'?work.candidates:[];
  if(works.length!==1||hasNamedWork&&namedNotation===undefined)return uses;
  const selected=works[0]!.value;
  const assertions=c.datasets.flatMap(d=>(d.works??[]).filter(w=>idKey(w.author)===idKey(identity)&&w.notation===(hasNamedWork?namedNotation:undefined)&&idKey(w.work)===idKey(selected)&&referenceScope(w.scope,d.edition,c.passage)!=='outside').map(w=>({w,d})));
  if(assertions.length!==1||assertions[0]!.d!==dataset)return uses;
  const target={dataset:ref,authorSiglum:raw,authorId:identity.localId,workId:selected.localId};
  const workUse=bindings.get(hasNamedWork?{kind:'named-work',...target,workNotation:namedNotation!}:{kind:'work',...target})?.citationProvenance;
  if(workUse?.kind===(hasNamedWork?'named-work-definition':'work-definition'))uses.push(workUse);
  return uses;
}
/** Work notation is interpreted only within the candidate author identities, never globally. */
export function resolveCitationWork(author:Interpretation<WitnessRef>,notation:string|undefined,span:SourceSpan,c:ReferenceContext):{work:Interpretation<QualifiedId>;rangeUnits?:NonNullable<WorkAssertion['rangeUnits']>&{source:string}}{
  const authors=author.state==='resolved'?[author.selected]:author.candidates;
  const keys=new Set(authors.map(a=>idKey(a.value.id)));
  const matches=c.datasets.flatMap(dataset=>(dataset.works??[]).filter(a=>keys.has(idKey(a.author))&&a.notation===notation).map(a=>({value:a.work,id:a.work,assertion:a,dataset,description:a.title})));
  const work=resolve(matches,span,c,author.state==='resolved');
  if(work.state!=='resolved')return {work};
  // Do not infer units when applicable assertions disagree or a competing assertion has unknown scope.
  const applicable=matches.filter(m=>referenceScope(m.assertion.scope,m.dataset.edition,c.passage)!=='outside');
  const units=applicable[0]?.assertion.rangeUnits;
  if(!units||!applicable.every(m=>referenceScope(m.assertion.scope,m.dataset.edition,c.passage)==='applicable'&&reviewAllows(m.assertion,c.profileStatus)&&m.assertion.rangeUnits?.first===units.first&&m.assertion.rangeUnits.second===units.second))return {work};
  return {work,rangeUnits:{...units,source:applicable.map(m=>m.assertion.source).join(' · ')}};
}

/** Review applies to the semantic qualification, not to the underlying witness availability. */
export function resolveQualificationMeaning(raw:string,span:SourceSpan,definitions:SemanticRules['qualificationMeanings'],profileStatus:ReviewStatus):Interpretation<string>{
  const def=definitions.find(x=>x.notation===raw);
  if(!def)return {state:'unresolved',reason:'Qualification notation not mapped',candidates:[]};
  const evidence:Candidate<string>={value:def.meaning,evidence:[{kind:'rule',description:`${def.source}${def.status?' · '+def.status:''}${def.reviewer?' · reviewer: '+def.reviewer:''}`,span}]};
  // Older profiles lack review metadata; preserve their prior mapping behavior.
  return def.status===undefined||reviewAllows(def,profileStatus)?{state:'resolved',selected:evidence}:{state:'unresolved',reason:'Qualification mapping requires scholarly review',candidates:[evidence]};
}

/** Consume a direct, explicitly selected draft definition only in witness context.
 * A draft source cannot authorize selection, identity, availability or complement inference.
 */
export function resolveWitnessQualificationWithProvenance(raw:string,span:SourceSpan,definitions:SemanticRules['qualificationMeanings'],profileStatus:ReviewStatus,witness:Interpretation<WitnessRef>,bindings?:EvidenceBindings,allowContextual=false):Qualification{
  const def=definitions.find(x=>x.notation===raw);
  const bound=def&&bindings?.get({kind:'qualification',notation:raw,meaning:def.meaning});
  const definition=bound?.qualificationDefinition;
  if(!def||!bound||!definition||!bound.qualificationProvenance)return {span,meaning:resolveQualificationMeaning(raw,span,definitions,profileStatus)};
  if(definition.context){
    const meaning=resolveQualificationMeaning(raw,span,definitions,profileStatus);
    const possible=witness.state==='resolved'?[witness.selected]:witness.state==='unresolved'?witness.candidates:[];
    // Contextual source corroborates only an already mapped, local manuscript specification.
    // Keep the prior interpretation (including membership proof) exactly intact.
    if(!allowContextual||possible.length!==1||possible[0]!.value.kind!=='manuscript'||meaning.state!=='unresolved'||meaning.candidates.length!==1||meaning.candidates[0]!.value!==definition.context.meaning)return {span,meaning};
    return {span,meaning,referenceUse:{...bound.qualificationProvenance,outcome:'candidate-retained'}};
  }
  const location=bound.records[0]!;
  const candidate:Candidate<string>={value:def.meaning,evidence:[{kind:'rule',description:`${definition.meaning} · applies to: ${definition.appliesTo.join(', ')} · ${location.ref.file}#${location.ref.recordId} · ${location.document.declaration.original} · draft source evidence`,span}]};
  const possible=witness.state==='resolved'?[witness.selected]:witness.candidates;
  if(possible.length&&possible.every(c=>!definition.appliesTo.includes(c.value.kind)))return {span,referenceUse:{...bound.qualificationProvenance,outcome:'candidate-withheld'},meaning:{state:'unresolved',reason:`Qualification definition does not apply to the candidate witness kinds (applies to: ${definition.appliesTo.join(', ')}; ${location.ref.file}#${location.ref.recordId})`,candidates:[]}};
  return {span,referenceUse:{...bound.qualificationProvenance,outcome:'candidate-retained'},meaning:{state:'unresolved',reason:witness.state!=='resolved'||!definition.appliesTo.includes(witness.selected.value.kind)?'Qualification applicability requires established witness identity and scholarly review':'Qualification definition requires scholarly review',candidates:[candidate]}};
}

/** Compatibility entry point for callers that need only the interpretation. */
export function resolveWitnessQualification(raw:string,span:SourceSpan,definitions:SemanticRules['qualificationMeanings'],profileStatus:ReviewStatus,witness:Interpretation<WitnessRef>,bindings?:EvidenceBindings):Interpretation<string>{
  return resolveWitnessQualificationWithProvenance(raw,span,definitions,profileStatus,witness,bindings).meaning;
}

export type CitationUnits=NonNullable<WorkAssertion['rangeUnits']>&{source:string};
/** Author-only mappings are the legacy explicit convention, never a fallback for named/ambiguous works. */
export function citationRangeUnits(workResult:ReturnType<typeof resolveCitationWork>|undefined,hasNamedWork:boolean,author:Interpretation<WitnessRef>,rawAuthor:string,config:SemanticRules['citation']):CitationUnits|undefined {
  const work=workResult?.work;
  return workResult?.rangeUnits??(hasNamedWork||work?.state==='resolved'||work?.state==='ambiguous'||author.state==='ambiguous'?undefined:config.rangeUnits.find(x=>x.author===rawAuthor));
}
export function citationLocalNodes(root:SyntaxNode,role:string,config:SemanticRules['citation']):SyntaxNode[]{
  const stop=new Set(config.workContinuationRules??[]);
  function visit(n:SyntaxNode):SyntaxNode[]{return n.rule===role?[n]:n.children.flatMap(x=>x.kind==='node'&&!stop.has(x.node.rule)?visit(x.node):[]);}
  return visit(root);
}
/** Project only syntactically scoped locators, preserving their source order and exact text. */
export function citationRanges(root:SyntaxNode,app:SourceDocument,config:SemanticRules['citation'],qualifications:readonly Qualification[],units?:CitationUnits):Citation['ranges']{
  const local=(role:string)=>citationLocalNodes(root,role,config);
  const first=local(config.volumeRule),second=local(config.pageRule),other=(config.additionalLocatorRules??[]).flatMap(local);
  return [...first.map(v=>({span:v.span,value:sourceText(app,v.span),unit:units?.first??'other' as const})),...second.map(v=>{const qualification=qualifications.find(q=>q.span.start>=v.span.start&&q.span.end===v.span.end);const span=qualification?makeSpan(app,v.span.start,qualification.span.start):v.span;return {span,value:sourceText(app,span),unit:units?.second??'other' as const};}),...other.map(v=>({span:v.span,value:sourceText(app,v.span),unit:'other' as const}))].sort((a,b)=>a.span.start-b.span.start);
}
