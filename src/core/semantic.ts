import { applyCompoundEvidence } from './compound-evidence.js';
import type { CompoundReferenceUse } from './evidence-provenance.js';
import type { EvidenceBindings, EditorialScope } from './evidence-bindings.js';
import { runWorkbench, type WorkbenchResult } from './workbench.js';
import { validateSyntaxProfile } from './grammar-profile.js';
import { readSemanticRules, readReferenceDeclarations, validateReferenceDataset, type SemanticRules } from './semantic-profile.js';
import { idKey, makeSpan, sourceText, type SourceSpan, type SourceDocument, type PassageRef, type VersionRef } from './source.js';
import type { EditorialMarker, Candidate, Interpretation, Diagnostic, SyntaxNode, Lemma, LemmaTarget, WitnessRef, Qualification, Attestation, Citation, Reading, WitnessSet } from './interpretation.js';
import type { ReferenceDataset } from './profile.js';
import { resolveReferenceIdentity, resolveManuscriptClassification, resolveVersionDefinition, resolveCitationDefinitions, resolveCitationWork, resolveQualificationMeaning, resolveWitnessQualificationWithProvenance, citationRangeUnits, citationRanges, type ReferenceContext } from './reference-resolution.js';
import { alignLemma } from './alignment.js';
import { resolveAdvancedOperations } from './advanced-operations.js';
import { evaluateOrdinalAlignment } from './ordinal-alignment.js';
import { contextualAlignment } from './contextual-alignment.js';
import { applyWitnessSets, applyScopedRemainders, interpretKopfleiste, validKopfleisteInput, type KopfleisteInput, type KopfleisteResult } from './witness-sets.js';
import type { ParseLimits } from './parser.js';

export interface SemanticNote { readonly editorialDefinitions?:readonly EditorialMarker[]; readonly span:SourceSpan; readonly meaning:Interpretation<string>; readonly targetNotation?:SourceSpan; readonly reference?:Interpretation<PassageRef> }
export interface WorkContinuation { readonly span:SourceSpan; readonly workNotation:readonly SourceSpan[]; readonly ranges:Citation['ranges']; readonly qualifications:readonly Qualification[]; readonly authorScope:Interpretation<WitnessRef> }
export interface VersionExclusion { readonly span:SourceSpan; readonly version:Attestation; readonly member:SourceSpan; readonly meaning:Interpretation<'exclusion'>; readonly memberIdentity:Interpretation<WitnessRef>; readonly compoundDefinition?:CompoundReferenceUse }
export interface SemanticCitation extends Citation { readonly workContinuations?:readonly WorkContinuation[]; readonly rangeEvidence?:string; readonly workNotation?:readonly SourceSpan[]; readonly qualifications?:readonly Qualification[]; readonly extentNotation?:SourceSpan }
export interface LinkedAttestation { readonly span:SourceSpan; readonly parts:readonly Attestation[]; readonly relation:Interpretation<string>; readonly witnessSet?:Interpretation<WitnessSet>; readonly compoundDefinition?:CompoundReferenceUse }
export interface SemanticAgreement { readonly span:SourceSpan; readonly targets:readonly SourceSpan[]; readonly meaning:Interpretation<'agreement'>; readonly scope:Interpretation<string> }
/** A written remainder expression is not an individual witness or a resolved membership set. */
export interface RemainderEvidence { readonly span:SourceSpan; readonly meaning:Interpretation<'remainder'>; readonly witnessSet:Interpretation<WitnessSet>; readonly scope?:{readonly kind:'exclusive-substitution-unit';readonly entry:SourceSpan;readonly header:SourceSpan;readonly available:readonly WitnessRef[];readonly excluded:readonly WitnessRef[]} }
export interface SemanticEvidence { readonly remainders?:readonly RemainderEvidence[]; readonly versionExclusions?:readonly VersionExclusion[]; readonly attestations:readonly Attestation[]; readonly linkedAttestations?:readonly LinkedAttestation[]; readonly citations:readonly SemanticCitation[] }
export interface CounterEvidence extends SemanticEvidence { readonly editorialDefinitions?:readonly EditorialMarker[]; readonly span:SourceSpan; readonly preceding:SourceSpan; readonly meaning:Interpretation<'lemma-support'>; readonly relation:Interpretation<string>; readonly locatorNotation:readonly SourceSpan[] }
export interface SemanticReading extends Reading { readonly remainders?:readonly RemainderEvidence[]; readonly subreadings:readonly SemanticReading[]; readonly versionExclusions?:readonly VersionExclusion[]; readonly nestedScope?:Interpretation<string>; readonly counterEvidence?:readonly CounterEvidence[]; readonly variantNotation?:{readonly spans:readonly SourceSpan[];readonly expansion:Interpretation<string>}; readonly transpositionOperands?:readonly SourceSpan[]; readonly placement?:Interpretation<'before'|'after'>; readonly omissionCause?:Interpretation<'homoioteleuton'>; readonly agreements?:readonly SemanticAgreement[]; readonly linkedAttestations?:readonly LinkedAttestation[]; readonly contextualNotes:readonly SemanticNote[]; readonly citations:readonly SemanticCitation[] }
export interface SemanticEntry { readonly span:SourceSpan; readonly syntax:'matched'|'partial'; readonly lemma?:Lemma; readonly lemmaEvidence?:SemanticEvidence & {readonly span:SourceSpan}; readonly readings:readonly SemanticReading[]; readonly unsupported:readonly SourceSpan[] }
export interface SemanticResult { readonly status:'complete'|'partial'|'failed'|'not-configured'; readonly ruleVersion?:string; readonly qualificationEvidence?:'bound'|'profile-only'; readonly manuscriptEvidence?:'bound'|'profile-only'; readonly versionEvidence?:'bound'|'profile-only'; readonly citationEvidence?:'bound'|'profile-only'; readonly operationEvidence?:'bound'|'profile-only'; readonly compoundEvidence?:'bound'|'profile-only'; readonly editorialEvidence?:'bound'|'profile-only'; readonly completeMainTextPassage?:PassageRef; readonly completeApparatusUnits?:true; readonly kopfleiste?:KopfleisteResult; readonly witnessSetLimits?:Partial<ParseLimits>; readonly references:readonly VersionRef[]; readonly entries:readonly SemanticEntry[]; readonly diagnostics:readonly Diagnostic[] }
export interface SemanticWorkbenchResult { readonly syntax:WorkbenchResult; readonly semantics:SemanticResult; readonly diagnostics:readonly Diagnostic[] }
const missing=<T>(reason:string,candidates:readonly Candidate<T>[]=[]):Interpretation<T>=>({state:'unresolved',reason,candidates});
function choose<T>(candidates:Candidate<T>[],reason:string):Interpretation<T>{
  if(candidates.length===1)return {state:'resolved',selected:candidates[0]!};
  if(candidates.length>1)return {state:'ambiguous',candidates:candidates as [Candidate<T>,Candidate<T>,...Candidate<T>[]],reason};
  return missing(reason);
}
function nodes(node:SyntaxNode, rule:string):SyntaxNode[]{return node.rule===rule?[node]:node.children.flatMap(c=>c.kind==='node'?nodes(c.node,rule):[]);}
function editorialMarkers(root:SyntaxNode,scope:EditorialScope,app:SourceDocument,bindings?:EvidenceBindings):{editorialDefinitions?:readonly EditorialMarker[]}{
  const out:EditorialMarker[]=[];
  for(const entry of bindings?.entries??[]){
    const t=entry.target,use=entry.editorialProvenance;
    if(t.kind!=='editorial'||t.scope!==scope||!use)continue;
    const matches=scope==='counter'?root.children.flatMap(x=>x.kind==='node'&&x.node.rule===t.rule?[x.node]:[]):nodes(root,t.rule);
    for(const n of matches){
      const spans=scope==='counter'?[n.span]:n.children.flatMap(x=>x.kind==='token'?[x.span]:[]);
      for(const span of spans)if(sourceText(app,span)===t.notation)out.push({span,referenceUse:use});
    }
  }
  out.sort((a,b)=>a.span.start-b.span.start||a.span.end-b.span.end);
  return out.length?{editorialDefinitions:out}:{};
}
function scopedNodes(node:SyntaxNode,rule:string,stop:ReadonlySet<string>):SyntaxNode[]{return node.rule===rule?[node]:node.children.flatMap(c=>c.kind==='node'&&!stop.has(c.node.rule)?scopedNodes(c.node,rule,stop):[]);}

const candidate=<T>(value:T,description:string,span:SourceSpan,authority?:VersionRef):Candidate<T>=>({value,evidence:[{kind:authority?'reference':'rule',description,span,...(authority?{authority}:{})}]});
/** Semantic projection is opt-in via explicit profile role mappings. No inference from ambiguous syntax. */
export function runSemanticWorkbench(main:SourceDocument, app:SourceDocument, inputProfile:unknown, datasets:readonly unknown[]=[], at?:PassageRef, limits?:Partial<ParseLimits>, section?:number, mainTextScope?:'complete-passage', kopfleisteInput?:KopfleisteInput, apparatusScope?:'complete-units', evidenceBindings?:EvidenceBindings):SemanticWorkbenchResult {
  const syntax=runWorkbench(main,app,inputProfile,limits), diagnostics:Diagnostic[]=[], entries:SemanticEntry[]=[];
  let editorialEvidence:SemanticResult['editorialEvidence'];
  let qualificationEvidence:SemanticResult['qualificationEvidence'];
  let manuscriptEvidence:SemanticResult['manuscriptEvidence'];
  let versionEvidence:SemanticResult['versionEvidence'];
  let citationEvidence:SemanticResult['citationEvidence'];
  let operationEvidence:SemanticResult['operationEvidence'];
  let compoundEvidence:SemanticResult['compoundEvidence'];
  let refs:ReferenceDataset[]=[], config:SemanticRules|undefined,completeMainTextPassage:PassageRef|undefined,completeApparatusUnits: true|undefined,kopfleiste:KopfleisteResult|undefined;
  const result=(status:SemanticResult['status']):SemanticWorkbenchResult=>({syntax,semantics:{status,entries,diagnostics,references:refs.map(({id,version})=>({id,version})),...(config?{ruleVersion:config.version}:{}),...(qualificationEvidence?{qualificationEvidence}:{}),...(manuscriptEvidence?{manuscriptEvidence}:{}),...(versionEvidence?{versionEvidence}:{}),...(citationEvidence?{citationEvidence}:{}),...(operationEvidence?{operationEvidence}:{}),...(compoundEvidence?{compoundEvidence}:{}),...(editorialEvidence?{editorialEvidence}:{}),...(completeMainTextPassage?{completeMainTextPassage}:{}),...(completeApparatusUnits?{completeApparatusUnits}:{}),...(kopfleiste?{kopfleiste}:{}),...((config?.witnessSets||config?.remainder||qualificationEvidence==='bound'||manuscriptEvidence==='bound'||versionEvidence==='bound'||citationEvidence==='bound'||operationEvidence==='bound'||compoundEvidence==='bound'||editorialEvidence==='bound')&&limits?{witnessSetLimits:limits}:{})},diagnostics:[...syntax.diagnostics,...diagnostics]});
  if(syntax.status==='failed')return result('failed');
  const p=validateSyntaxProfile(inputProfile);if(p.status==='failed')return result('failed');
  try{config=readSemanticRules(p.profile.semantics,p.profile);if(!config)return result('not-configured');const declarations=readReferenceDeclarations(p.profile.references??[]);refs=datasets.map(d=>validateReferenceDataset(d,p.profile.edition,declarations));if(new Set(refs.map(d=>d.id)).size!==refs.length)throw Error('Duplicate supplied dataset');if(declarations.some(d=>!refs.some(r=>r.id===d.id&&r.version===d.version)))diagnostics.push({code:'SEM_REFERENCE_MISSING',severity:'warning',message:'One or more declared reference datasets were not supplied'});}
  catch(e){diagnostics.push({code:'SEM_CONFIG',severity:'error',message:e instanceof Error?e.message:String(e)});return result('failed');}
  if(evidenceBindings&&!evidenceBindings.matches(p.profile,refs)){
    diagnostics.push({code:'SEM_EVIDENCE_CONFIG',severity:'error',message:'Evidence bindings do not match the active profile and reference dataset snapshots'});return result('failed');
  }
  if(p.profile.evidenceBindings!==undefined){qualificationEvidence=evidenceBindings?.entries.some(b=>b.qualificationDefinition)?'bound':'profile-only';manuscriptEvidence=evidenceBindings?.entries.some(b=>b.manuscriptProvenance)?'bound':'profile-only';versionEvidence=evidenceBindings?.entries.some(b=>b.versionProvenance)?'bound':'profile-only';citationEvidence=evidenceBindings?.entries.some(b=>b.citationProvenance)?'bound':'profile-only';operationEvidence=evidenceBindings?.entries.some(b=>b.operationProvenance)?'bound':'profile-only';compoundEvidence=evidenceBindings?.entries.some(b=>b.compoundProvenance)?'bound':'profile-only';editorialEvidence=evidenceBindings?.entries.some(b=>b.editorialProvenance)?'bound':'profile-only';}
  const c=config, profileStatus=p.profile.status;
  if(section!==undefined&&!c.sections.includes(section)){diagnostics.push({code:'SEM_SECTION_UNSUPPORTED',severity:'warning',message:'Semantic rules do not cover the selected apparatus section'});return result('not-configured');}
  const warn=(code:string,message:string,span:SourceSpan)=>diagnostics.push({code,severity:'warning',message,span});
  const referenceContext:ReferenceContext={datasets:refs,declarations:readReferenceDeclarations(p.profile.references??[]),profileStatus,passage:at};
  function identity(raw:string,span:SourceSpan,kind:'witness'|'author'):Interpretation<WitnessRef>{
    const value=resolveReferenceIdentity(raw,span,kind,referenceContext);
    if(value.state!=='resolved')warn('SEM_REFERENCE_UNRESOLVED',`${raw}: ${value.reason}`,span);
    return value;
  }
  function qualification(span:SourceSpan):Qualification {
    return {span,meaning:resolveQualificationMeaning(sourceText(app,span),span,c.qualificationMeanings,profileStatus)};
  }
  const contains=(outer:SyntaxNode,inner:SyntaxNode)=>outer.span.start<=inner.span.start&&outer.span.end>=inner.span.end;
  // Scoped traversal: evidence attached to a counter-clause must never be projected as evidence for the variant.
  function evidence(n:SyntaxNode):SemanticEvidence {
    const stop=new Set([...(c.counterEvidence?.clauses??[]),...(c.nestedReading?[c.nestedReading.blockRule]:[]),...(c.scopedNoteRules??[])]);
    const scoped=(root:SyntaxNode,rule:string)=>scopedNodes(root,rule,stop);
    function attestation(w:SyntaxNode):Attestation {
      const qs=nodes(w,c.qualificationRule);
      const sigSpan=makeSpan(app,w.span.start,qs[0]?.span.start??w.span.end),raw=sourceText(app,sigSpan);
      const witness=identity(raw,sigSpan,'witness');
      const qualifications=qs.map(q=>resolveWitnessQualificationWithProvenance(sourceText(app,q.span),q.span,c.qualificationMeanings,profileStatus,witness,evidenceBindings,qs.length===1&&q.span.start>w.span.start&&q.span.end===w.span.end&&referenceContext.declarations.every(d=>refs.some(r=>r.id===d.id&&r.version===d.version))));
      return {span:w.span,basis:'explicit',witness,...resolveManuscriptClassification(raw,sigSpan,witness,referenceContext,evidenceBindings),...resolveVersionDefinition(raw,witness,referenceContext,evidenceBindings),qualifications,exclusions:[],availability:missing('Kopfleiste/group availability not resolved')};
    }
    const witnessNodes=c.witnessRules.flatMap(rule=>scoped(n,rule)).sort((a,b)=>a.span.start-b.span.start);
    const linkedNodes=c.linkedWitnessRule?scoped(n,c.linkedWitnessRule):[];
    const attestations=witnessNodes.filter(w=>!linkedNodes.some(link=>contains(link,w))).map(attestation);
    const linkedAttestations:LinkedAttestation[]=linkedNodes.map(link=>{
      warn('SEM_WITNESS_LINK_UNRESOLVED','Linked sigla: membership versus exclusion requires contextual evidence; parts are not asserted as independent positive attestations',link.span);
      return {span:link.span,parts:witnessNodes.filter(w=>contains(link,w)).map(attestation),relation:missing('Group membership or other contextual evidence needed to distinguish conjunction and exclusion')};
    });
    const versionExclusions:VersionExclusion[]=[];
    if(c.versionExclusion){const cfg=c.versionExclusion;for(const x of scoped(n,cfg.rule)){
      const bases=nodes(x,cfg.baseRule),members=nodes(x,cfg.memberRule);
      if(bases.length!==1||members.length!==1){warn('SEM_VERSION_EXCLUSION_SCOPE','Version-local exclusion structure not uniquely established',x.span);continue;}
      const base=bases[0]!,member=members[0]!;
      warn('SEM_VERSION_EXCLUSION_SCOPE','Version-local exclusion retained; exact member identity and passage availability not established',x.span);
      versionExclusions.push({span:x.span,version:attestation(base),member:member.span,meaning:choose([candidate('exclusion' as const,cfg.source,x.span)],''),memberIdentity:missing('Version-local member identity requires edition-specific evidence')});
    }}
    const citations:SemanticCitation[]=[c.citation.rule,...(c.citation.additionalCitationRules??[])].flatMap(rule=>scoped(n,rule)).sort((a,b)=>a.span.start-b.span.start).map(q=>{
      const continuationRules=new Set(c.citation.workContinuationRules??[]);
      const local=(root:SyntaxNode,role:string)=>scopedNodes(root,role,continuationRules);
      const authorRoles=[c.citation.authorRule,c.citation.singleAuthorRule,c.citation.continuedAuthorRule,c.citation.continuedSingleAuthorRule,...(c.citation.additionalAuthorRules??[])].filter((r):r is string=>r!==undefined);
      const authors=authorRoles.flatMap(role=>local(q,role));
      const workSpans=(root:SyntaxNode)=>(c.citation.workRules??[]).flatMap(role=>local(root,role)).map(v=>v.span).sort((a,b)=>a.start-b.start);
      const workNotation=workSpans(q);
      const author=authors.length===1?sourceText(app,authors[0]!.span):'';
      const authorIdentity=authors.length===1?identity(author,authors[0]!.span,'author'):missing<WitnessRef>('Citation author not uniquely established');
      // A different cited work/edition does not automatically inherit locator units from the author alone.
      const workSpan=workNotation.length===1?workNotation[0]:undefined;
      const workResult=authors.length===1&&(workSpan||!workNotation.length)?resolveCitationWork(authorIdentity,workSpan?sourceText(app,workSpan):undefined,workSpan??authors[0]!.span,referenceContext):undefined;
      const work=workResult?.work;
      const referenceUses=resolveCitationDefinitions(author,authorIdentity,work,workNotation.length>0,referenceContext,evidenceBindings,workSpan?sourceText(app,workSpan):undefined);
      // A named work must not inherit generic author-only locator rules.
      const units=citationRangeUnits(workResult,workNotation.length>0,authorIdentity,author,c.citation);
      const qualificationsFor=(root:SyntaxNode)=>[...(c.citation.qualificationRule?[c.citation.qualificationRule]:[]),...(c.citation.additionalQualificationRules??[])].flatMap(role=>local(root,role)).sort((a,b)=>a.span.start-b.span.start).map(v=>qualification(v.span));
      const rangesFor=(root:SyntaxNode,qualifications:readonly Qualification[],unitMapping?:typeof units):Citation['ranges']=>citationRanges(root,app,c.citation,qualifications,unitMapping);
      const citationQualifications=qualificationsFor(q),ranges=rangesFor(q,citationQualifications,units);
      const workContinuations:WorkContinuation[]=[...continuationRules].flatMap(role=>nodes(q,role)).sort((a,b)=>a.span.start-b.span.start).map(x=>{
        const qualifications=qualificationsFor(x);
        warn('SEM_CITATION_CONTINUATION_SCOPE','Repeated work notation retained separately; inherited author/work and locator scope require verification',x.span);
        return {span:x.span,workNotation:workSpans(x),ranges:rangesFor(x,qualifications),qualifications,authorScope:missing('Repeated work follows a configured author; inherited identity and exact scope not established',authorIdentity.state==='resolved'?[authorIdentity.selected]:authorIdentity.candidates)};
      });
      if(ranges.some(x=>x.unit==='other'))warn('SEM_CITATION_UNITS_UNRESOLVED','Bibliographic numbers recognized; exact locator units require verification',q.span);
      if((workNotation.length||work?.state==='ambiguous'||work?.state==='unresolved'&&work.candidates.length)&&work?.state!=='resolved')warn('SEM_CITATION_WORK_UNRESOLVED','Cited work/edition notation recognized; bibliographic identity not established',q.span);
      const extents=c.citation.extentRule?nodes(q,c.citation.extentRule):[];
      if(extents.length)warn('SEM_CITATION_EXTENT_UNRESOLVED','Citation extent notation recognized; exact locations not established',q.span);
      return {span:q.span,...(referenceUses.length?{referenceUses}:{}),...(workContinuations.length?{workContinuations}:{}),...(extents.length===1?{extentNotation:extents[0]!.span}:{}),...(units?{rangeEvidence:units.source}:{}),...(workNotation.length?{workNotation}:{}),...(workNotation.length||work?.state==='resolved'||work?.candidates?.length?{work:work??missing('Cited work/edition identity not independently established')}:{}),...(citationQualifications.length?{qualifications:citationQualifications}:{}),author:authorIdentity,ranges};
    });
    const remainders:RemainderEvidence[]=c.remainder?scoped(n,c.remainder.rule).map(x=>{
      const reason='Remainder attestation requires a complete reviewed witness universe and established scope of all other evidence in the variation unit';
      warn('SEM_REMAINDER_UNRESOLVED',reason,x.span);
      return {span:x.span,meaning:choose([candidate('remainder' as const,`${c.remainder!.source} · ${c.remainder!.status}`,x.span)],''),witnessSet:missing<WitnessSet>(reason)};
    }):[];
    return {attestations,...(remainders.length?{remainders}:{}),...(versionExclusions.length?{versionExclusions}:{}),...(linkedAttestations.length?{linkedAttestations}:{}),citations};
  }
  function reading(n:SyntaxNode, implicit=false):SemanticReading {
    const nested=c.nestedReading,stop=new Set([...(nested?[nested.blockRule]:[]),...(c.counterEvidence?.clauses??[]),...(c.scopedNoteRules??[])]);
    const local=(rule:string)=>scopedNodes(n,rule,stop);
    const foreign=c.foreignVariantRule?local(c.foreignVariantRule):[];
    const variants=[...local(nested&&n.rule===nested.readingRule?nested.childVariantRule:c.variantRule),...foreign].sort((a,b)=>a.span.start-b.span.start),nestedVariants=nested?local(nested.variantRule):[],op=c.operations.flatMap(o=>local(o.rule).map(node=>({o,node})));
    const subreadings:SemanticReading[]=nested?scopedNodes(n,nested.blockRule,new Set([...(c.counterEvidence?.clauses??[]),...(c.scopedNoteRules??[])])).flatMap(b=>scopedNodes(b,nested.readingRule,new Set([nested.blockRule,...(c.counterEvidence?.clauses??[]),...(c.scopedNoteRules??[])]))).map(child=>{
      const r=reading(child,true);warn('SEM_NESTED_READING_SCOPE','Parenthesized alternative has independent evidence; exact attachment and full variant unresolved',child.span);
      return {...r,nestedScope:missing(nested.source),target:missing('Exact attachment to surrounding variant not established')};
    }):[];

    const explicit=op.length===1?op[0]:undefined;
    const operands=explicit?.o.operandRule?nodes(explicit.node,explicit.o.operandRule):[];
    const operation:Reading['operation']=explicit?explicit.o.operandRule&&operands.length!==1?missing('Written operation operand not uniquely established'):{state:'resolved',selected:{value:explicit.o.meaning,evidence:[...candidate(explicit.o.meaning,explicit.o.source,explicit.node.span).evidence,...operands.map(x=>({kind:'source' as const,description:'Written reading-local operand (not aligned)',span:x.span}))]}}:!implicit&&!foreign.length&&op.length===0&&(variants.length===1||nestedVariants.length===1)?{state:'resolved',selected:candidate(c.defaultOperation.meaning,c.defaultOperation.source,(nestedVariants[0]??variants[0]!).span)}:missing('Reading operation not uniquely established');
    // Bind only the first terminal of the uniquely established written operation.
    // Never use variant text, inferred operation evidence, or an entire operand clause as a lookup key.
    const marker=explicit?.node.children[0];
    const operationUse=explicit&&operation.state==='resolved'&&marker?.kind==='token'&&marker.span.start===explicit.node.span.start&&!variants.some(v=>v.span.start<marker.span.end&&marker.span.start<v.span.end)?evidenceBindings?.get({kind:'operation',rule:explicit.o.rule,notation:sourceText(app,marker.span),meaning:explicit.o.meaning})?.operationProvenance:undefined;
    const operationDefinition=operationUse&&marker?.kind==='token'?{span:marker.span,referenceUse:operationUse}:undefined;
    if(operation.state!=='resolved')warn('SEM_OPERATION_UNRESOLVED','Reading operation not established',n.span);
    const localTarget=op.length===1&&op[0]!.o.scope==='reading-local'?missing<LemmaTarget>('Written reading-local operation retained; exact operand, destination or resulting text not established'):undefined;
    if(localTarget)warn('SEM_LOCAL_OPERATION_TARGET','Reading-local operation target requires independent interpretation',op[0]!.node.span);
    const ev=evidence(n);
    const counterEvidence:CounterEvidence[]=[];
    if(c.counterEvidence){const cfg=c.counterEvidence;
      for(const attachment of cfg.attachments.flatMap(rule=>local(rule)).sort((a,b)=>a.span.start-b.span.start)){
        const clauses=cfg.clauses.flatMap(rule=>nodes(attachment,rule));
        const preceding=attachment.children.find(x=>x.kind==='node'&&!cfg.clauses.includes(x.node.rule));
        if(clauses.length!==1||preceding?.kind!=='node'){warn('SEM_COUNTER_SCOPE_UNRESOLVED','Counter-attestation scope not uniquely established',attachment.span);continue;}
        const clause=clauses[0]!,isLocator=clause.rule===cfg.locatorClause;
        const locatorNotation=isLocator?[c.citation.volumeRule,c.citation.pageRule,...(c.citation.additionalLocatorRules??[])].flatMap(rule=>nodes(clause,rule)).map(x=>x.span).sort((a,b)=>a.start-b.start):[];
        warn('SEM_COUNTER_SCOPE_UNRESOLVED','Counter-attestation retained separately from variant evidence; preceding group membership or citation scope not established',clause.span);
        counterEvidence.push({...editorialMarkers(clause,'counter',app,evidenceBindings),span:clause.span,preceding:preceding.node.span,meaning:choose([candidate('lemma-support' as const,cfg.source,clause.span)],''),relation:missing('Exact membership, availability or inherited citation scope not established'),locatorNotation,...evidence(clause)});
      }
    }
    const notation=[...(c.variantNotationRules??[]).flatMap(rule=>local(rule)).map(x=>x.span),...nestedVariants.map(x=>x.span),...foreign.map(x=>x.span)].sort((a,b)=>a.start-b.start);
    if(notation.length)warn('SEM_VARIANT_EXPANSION_UNRESOLVED',foreign.length?'Foreign-language reading retained as written; Greek equivalent not established':'Abbreviated or suffix variant recognized; full reading text not established',n.span);
    const transpositionOperands=c.transposition?local(c.transposition.targetRule).flatMap(t=>nodes(t,c.transposition!.operandRule)).map(t=>t.span):[];
    const agreements:SemanticAgreement[]=c.agreement?local(c.agreement.rule).map(a=>{const targets=nodes(a,c.agreement!.targetRule).map(t=>t.span);warn('SEM_AGREEMENT_SCOPE_UNRESOLVED','Trailing agreement notation recognized; scope and reference identity not established',a.span);return {span:a.span,targets,meaning:choose([candidate('agreement' as const,c.agreement!.source,a.span)],''),scope:missing('Agreement scope and target identity not established')};}):[];
    const arcMarkers=c.arcOmission?local(c.arcOmission.markerRule):[];
    const omissionCause=arcMarkers.length===1&&c.arcOmission?choose([candidate('homoioteleuton' as const,c.arcOmission.source,arcMarkers[0]!.span)],''):undefined;
    const placement=op.length===1&&op[0]!.o.placement?choose([candidate(op[0]!.o.placement,op[0]!.o.source,op[0]!.node.span)],'') : undefined;
    const contextualNotes:SemanticNote[]=[...local(c.noteRule),...(c.scopedNoteRules??[]).flatMap(rule=>scopedNodes(n,rule,new Set([...(nested?[nested.blockRule]:[]),...(c.counterEvidence?.clauses??[])])))].sort((a,b)=>a.span.start-b.span.start).map(note=>{const structured=(c.structuredNotes??[]).filter(x=>nodes(note,x.rule).length===1);if(structured.length===1){const def=structured[0]!;warn('SEM_NOTE_SCOPE_UNRESOLVED','Structured note recognized; target or scope not established',note.span);const targets=def.targetRule?nodes(note,def.targetRule):[];return {...editorialMarkers(nodes(note,def.rule)[0]!,'note',app,evidenceBindings),span:note.span,meaning:missing('Exact target or scope not established',[candidate(def.meaning,def.source,note.span)]),...(targets.length===1?{targetNotation:targets[0]!.span,reference:missing<PassageRef>('Cross-reference destination not established')}: {})};}const def=c.noteMeanings.find(x=>x.notation===sourceText(app,note.span));const candidates=def?.meanings.map(x=>candidate(x,def.source,note.span))??[];warn('SEM_NOTE_UNRESOLVED','Contextual notation retained; role and scope require evidence',note.span);return {span:note.span,meaning:candidates.length>1?choose(candidates,'Multiple documented roles; context not established'):missing('Context and scope not established',candidates)};});
    return {id:{edition:app.id.edition,kind:'reading',localId:JSON.stringify([idKey(app.id),n.span.start,n.span.end])},span:n.span,operation,...(operationDefinition?{operationDefinition}:{}),...(localTarget?{target:localTarget}:{}),...(placement?{placement}:{}),...(omissionCause?{omissionCause}:{}),...(agreements.length?{agreements}:{}),textSpans:variants.map(v=>v.span),...(notation.length?{variantNotation:{spans:notation,expansion:missing<string>(foreign.length?'Greek equivalent of foreign-language reading not established':'Full reading text not established')}}:{}),...(transpositionOperands.length?{transpositionOperands}:{}),...ev,...(counterEvidence.length?{counterEvidence}:{}),notes:contextualNotes.map(x=>({span:x.span,...(x.reference?{reference:x.reference}:{})})),contextualNotes,subreadings};
  }
  for(const f of syntax.apparatus.fragments){
    if(f.status==='boundary'||f.status==='padding')continue;
    const head=f.status==='matched'?f.candidates[0]:f.recovery?.find(x=>x.role==='head'&&x.candidates.length===1)?.candidates[0];
    const readingNodes=f.status==='matched'&&head?nodes(head,c.readingRule):f.recovery?.filter(x=>x.role==='reading'&&x.candidates.length===1).map(x=>x.candidates[0]!)??[];
    if(!head)continue;
    const forms=c.lemmaForms;
    const implicit=forms&&f.status==='matched'?nodes(head,forms.implicitReadingRule):[];
    const omissions=forms&&f.status==='matched'?nodes(head,forms.standaloneOmissionRule):[];
    if(implicit.length===1){const anchor=makeSpan(app,implicit[0]!.span.start,implicit[0]!.span.start);const target=missing<LemmaTarget>('Implicit lemma: no explicit target; contextual alignment not established');warn('SEM_LEMMA_UNRESOLVED',target.state==='unresolved'?target.reason:'Implicit lemma',anchor);entries.push({span:f.span,syntax:'matched',lemma:{notation:'implicit',span:anchor,target},readings:[reading(implicit[0]!,true)],unsupported:[]});continue;}
    const arcs=c.arcOmission&&f.status==='matched'?nodes(head,c.arcOmission.entryRule):[];
    if(arcs.length===1&&c.arcOmission){const arc=arcs[0]!,lemmas=nodes(arc,c.arcOmission.lemmaRule);if(lemmas.length!==1){warn('SEM_LEMMA_STRUCTURE','No unique arc lemma',f.span);continue;}const l=lemmas[0]!,target=missing<LemmaTarget>('Homoioteleuton omission: exact deletion boundaries and surviving occurrence not established');warn('SEM_LEMMA_UNRESOLVED',target.state==='unresolved'?target.reason:'Arc omission',l.span);entries.push({span:f.span,syntax:'matched',lemma:{notation:'explicit',span:l.span,target,...editorialMarkers(l,'lemma-occurrence',app,evidenceBindings)},readings:[reading(arc)],unsupported:[]});continue;}
    const transpositions=c.transposition&&f.status==='matched'?nodes(head,c.transposition.entryRule):[];
    if(transpositions.length===1&&c.transposition){const t=transpositions[0]!,targets=nodes(t,c.transposition.targetRule);if(targets.length!==1){warn('SEM_LEMMA_STRUCTURE','Transposition targets not unique',f.span);continue;}const l=targets[0]!,target=missing<LemmaTarget>('Transposition operands recognized; exact target and resulting order not established');warn('SEM_LEMMA_UNRESOLVED','Transposition operands require contextual alignment',l.span);entries.push({span:f.span,syntax:'matched',lemma:{notation:'explicit',span:l.span,target,...editorialMarkers(l,'lemma-occurrence',app,evidenceBindings)},readings:[reading(t)],unsupported:[]});continue;}
    const lemmas=nodes(head,c.lemmaRule);if(lemmas.length!==1){warn('SEM_LEMMA_STRUCTURE','No unique explicit lemma node',f.span);continue;}
    const l=lemmas[0]!,target=alignLemma(l,main,syntax.mainTokens.tokens,app,syntax.apparatus.tokens,c);
    if(target.state!=='resolved')warn('SEM_LEMMA_UNRESOLVED',target.reason,l.span);
    const unsupported=f.recovery?.filter(x=>x.role==='reading'&&x.candidates.length!==1).map(x=>x.span)??[];
    const lemmaEvidenceNodes=c.lemmaEvidenceRule?nodes(head,c.lemmaEvidenceRule):[];
    const lemmaEvidence=lemmaEvidenceNodes.length===1?{span:lemmaEvidenceNodes[0]!.span,...evidence(lemmaEvidenceNodes[0]!)}:undefined;
    if(lemmaEvidence)warn('SEM_LEMMA_EVIDENCE_SCOPE_UNRESOLVED','Explicit lemma-side evidence retained separately; passage availability not established',lemmaEvidenceNodes[0]!.span);
    entries.push({span:f.span,...(lemmaEvidence?{lemmaEvidence}:{}),syntax:f.status==='matched'?'matched':'partial',lemma:{notation:'explicit',span:l.span,target,...editorialMarkers(l,'lemma-occurrence',app,evidenceBindings)},readings:(omissions.length===1?omissions:readingNodes).map(n=>reading(n)),unsupported});
  }
  if(c.contextualAlignment){
    const bySpan=new Map(entries.map(e=>[`${e.span.start}:${e.span.end}`,e]));
    const slots=syntax.apparatus.fragments.filter(f=>f.status!=='boundary'&&f.status!=='padding').map(f=>{
      const entry=bySpan.get(`${f.span.start}:${f.span.end}`);
      // A recognized local operation with unestablished scope cannot supply an ordering anchor to neighbouring units.
      return {...(entry?{entry}:{}),barrier:f.status!=='matched'||!entry||entry.readings.some(r=>r.target!==undefined)};
    });
    const aligned=contextualAlignment(slots,main,syntax.mainTokens.tokens,syntax.apparatus.tokens,c);
    entries.splice(0,entries.length,...aligned.flatMap(s=>s.entry?[s.entry]:[]));
    // Replace only the preliminary lemma/implicit operation diagnostics from this pass.
    for(let i=diagnostics.length-1;i>=0;i--){const d=diagnostics[i]!;
      if(d.code==='SEM_LEMMA_UNRESOLVED'||d.code==='SEM_OPERATION_UNRESOLVED'&&entries.some(e=>e.lemma?.notation==='implicit'&&e.readings.some(r=>r.operation.state==='resolved'&&r.span.start===d.span?.start&&r.span.end===d.span?.end)))diagnostics.splice(i,1);
    }
    for(const e of entries)if(e.lemma&&e.lemma.target.state!=='resolved')warn('SEM_LEMMA_UNRESOLVED',e.lemma.target.reason,e.lemma.span);
  }
  // Only an explicit caller assertion of complete passage scope permits init/fin or remainder resolution.
  if(c.advancedOperations||c.remainder?.scope||c.alignment?.ordinalCounting)completeMainTextPassage=mainTextScope==='complete-passage'&&!!at&&at.edition?.id===main.id.edition.id&&at.edition?.version===main.id.edition.version&&typeof at.work==='string'&&!!at.work&&(!p.profile.documentLayout||at.work===p.profile.documentLayout.work)&&[at.chapter,at.verse].every(x=>typeof x==='string'&&/^\d+$/.test(x)&&Number.isSafeInteger(Number(x))&&Number(x)>0)?at:undefined;
  // A complete main-text verse is not proof of complete apparatus variation units.
  // Only an explicit caller assertion of both, with a known section, permits subtraction.
  if(c.remainder?.scope&&apparatusScope==='complete-units'&&completeMainTextPassage&&section!==undefined)completeApparatusUnits=true;
  if(c.advancedOperations){
    const matched=new Map(syntax.apparatus.fragments.filter(f=>f.status==='matched').map(f=>[`${f.span.start}:${f.span.end}`,f.candidates[0]!]));
    for(let i=0;i<entries.length;i++){
      const e=entries[i]!,head=matched.get(`${e.span.start}:${e.span.end}`);if(!head)continue;
      const next=resolveAdvancedOperations(e,head,main,syntax.mainTokens.tokens,app,syntax.apparatus.tokens,c,completeMainTextPassage);
      entries[i]=next;
      if(next.lemma?.target!==e.lemma?.target&&next.lemma){
        for(let j=diagnostics.length-1;j>=0;j--){const d=diagnostics[j]!;if(d.code==='SEM_LEMMA_UNRESOLVED'&&d.span?.start===next.lemma.span.start&&d.span.end===next.lemma.span.end)diagnostics.splice(j,1);}
        if(next.lemma.target.state!=='resolved')warn('SEM_LEMMA_UNRESOLVED',next.lemma.target.reason,next.lemma.span);
      }
    }
  }
  // Reviewed counting is a non-cascading second pass. Without a reviewed profile
  // policy and complete passage assertion, the original guard remains in force.
  if(c.alignment?.ordinalCounting&&completeMainTextPassage){
    const policy=c.alignment.ordinalCounting, basis={description:`Reviewed single-word ordinal counting when exact ledger is empty; ${policy.source}; reviewer: ${policy.reviewer}`};
    const matched=new Map(syntax.apparatus.fragments.filter(f=>f.status==='matched'&&f.candidates.length===1).map(f=>[`${f.span.start}:${f.span.end}`,f.candidates[0]!]));
    for(let i=0;i<entries.length;i++){
      const e=entries[i]!,head=matched.get(`${e.span.start}:${e.span.end}`);if(!head)continue;
      const next=evaluateOrdinalAlignment(e,head,main,syntax.mainTokens.tokens,app,syntax.apparatus.tokens,c,completeMainTextPassage,basis);
      if(next===e||!next.lemma)continue;
      entries[i]=next;
      for(let j=diagnostics.length-1;j>=0;j--){const d=diagnostics[j]!;if(d.code==='SEM_LEMMA_UNRESOLVED'&&d.span?.start===next.lemma.span.start&&d.span.end===next.lemma.span.end)diagnostics.splice(j,1);}
    }
  }
  if(c.witnessSets){
    // Indexed header text must be explicitly associated with the selected passage; never use inherited associations.
    if(kopfleisteInput&&at&&validKopfleisteInput(kopfleisteInput,app))kopfleiste=interpretKopfleiste(kopfleisteInput,c.witnessSets,referenceContext);
    else if(kopfleisteInput)diagnostics.push({code:'SEM_HEADER_CONTEXT',severity:'warning',message:'Header not attached to an explicit passage in the same original document'});
    const expanded=applyWitnessSets(entries,c.witnessSets,referenceContext,app,kopfleiste);
    entries.splice(0,entries.length,...applyScopedRemainders(expanded,c,referenceContext,app,kopfleiste,completeApparatusUnits===true));
    // Retire preliminary warnings only for the exact successfully resolved scope.
    for(const e of entries)for(const r of e.readings)for(const x of r.remainders??[])if(x.witnessSet.state==='resolved'){
      for(let i=diagnostics.length-1;i>=0;i--){const d=diagnostics[i]!,span=d.code==='SEM_REMAINDER_UNRESOLVED'?x.span:d.code==='SEM_LEMMA_EVIDENCE_SCOPE_UNRESOLVED'?e.lemmaEvidence?.span:undefined;
        if(span&&d.span?.start===span.start&&d.span.end===span.end)diagnostics.splice(i,1);
      }
    }
    // Earlier projection warnings refer to the unprocessed link; report the actual interpretation now.
    for(let i=diagnostics.length-1;i>=0;i--)if(diagnostics[i]!.code==='SEM_WITNESS_LINK_UNRESOLVED')diagnostics.splice(i,1);
    function checkSets(v:unknown):void{
      if(!v||typeof v!=='object')return;if(Array.isArray(v)){v.forEach(checkSets);return;}
      const x=v as {span?:SourceSpan;witnessSet?:Interpretation<WitnessSet>;relation?:Interpretation<string>};
      if(x.span&&x.witnessSet&&x.witnessSet.state!=='resolved')warn(x.relation?'SEM_WITNESS_LINK_UNRESOLVED':'SEM_WITNESS_SET_UNRESOLVED',x.witnessSet.reason,x.span);
      for(const k of ['readings','subreadings','lemmaEvidence','attestations','linkedAttestations','parts','counterEvidence','versionExclusions','version','exclusions'])checkSets((v as Record<string,unknown>)[k]);
    }
    checkSets(entries);
  }
  if(compoundEvidence==='bound'&&evidenceBindings)entries.splice(0,entries.length,...applyCompoundEvidence(entries,c,app,evidenceBindings));
  // A resolved complement does not settle other interpretations in the same unit
  // (e.g. group-level availability remains distinct from expanded membership).
  function hasUnresolved(v:unknown):boolean{
    if(!v||typeof v!=='object')return false;
    if(Array.isArray(v))return v.some(hasUnresolved);
    const o=v as Record<string,unknown>;
    if(['unresolved','ambiguous','invalid'].includes(String(o.state)))return true;
    return Object.values(o).some(hasUnresolved);
  }
  const unresolved=entries.some(e=>e.readings.some(r=>r.remainders?.some(x=>x.witnessSet.state==='resolved'))&&hasUnresolved(e))||entries.some(e=>e.lemma?.target.state!=='resolved'||e.readings.some(r=>r.operation.state!=='resolved'||!!r.linkedAttestations?.length||r.agreements?.some(a=>a.scope.state!=='resolved')||r.attestations.some(a=>a.witness.state!=='resolved'||a.availability.state!=='resolved'||a.qualifications.some(q=>q.meaning.state!=='resolved'))||r.citations.some(q=>q.author.state!=='resolved'||q.work&&q.work.state!=='resolved'||q.qualifications?.some(x=>x.meaning.state!=='resolved')||q.ranges.some(x=>x.unit==='other'))||r.contextualNotes.some(n=>n.meaning.state!=='resolved')));
  return result(syntax.status!=='complete'||diagnostics.length||unresolved||!entries.length?'partial':'complete');
}
