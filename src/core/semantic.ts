import { runWorkbench, type WorkbenchResult } from './workbench.js';
import { validateSyntaxProfile } from './grammar-profile.js';
import { readSemanticRules, readReferenceDeclarations, validateReferenceDataset, assertionApplies, type SemanticRules } from './semantic-profile.js';
import { idKey, makeSpan, sourceText, type SourceSpan, type SourceDocument, type PassageRef, type VersionRef } from './source.js';
import type { Candidate, Interpretation, Diagnostic, SyntaxNode, Lemma, LemmaTarget, WitnessRef, Qualification, Attestation, Citation, Reading } from './interpretation.js';
import type { ReferenceDataset } from './profile.js';
import type { LexicalToken } from './tokenizer.js';
import type { ParseLimits } from './parser.js';

export interface SemanticNote { readonly span:SourceSpan; readonly meaning:Interpretation<string>; readonly targetNotation?:SourceSpan; readonly reference?:Interpretation<PassageRef> }
export interface WorkContinuation { readonly span:SourceSpan; readonly workNotation:readonly SourceSpan[]; readonly ranges:Citation['ranges']; readonly qualifications:readonly Qualification[]; readonly authorScope:Interpretation<WitnessRef> }
export interface VersionExclusion { readonly span:SourceSpan; readonly version:Attestation; readonly member:SourceSpan; readonly meaning:Interpretation<'exclusion'>; readonly memberIdentity:Interpretation<WitnessRef> }
export interface SemanticCitation extends Citation { readonly workContinuations?:readonly WorkContinuation[]; readonly rangeEvidence?:string; readonly workNotation?:readonly SourceSpan[]; readonly qualifications?:readonly Qualification[]; readonly extentNotation?:SourceSpan }
export interface LinkedAttestation { readonly span:SourceSpan; readonly parts:readonly Attestation[]; readonly relation:Interpretation<string> }
export interface SemanticAgreement { readonly span:SourceSpan; readonly targets:readonly SourceSpan[]; readonly meaning:Interpretation<'agreement'>; readonly scope:Interpretation<string> }
export interface SemanticEvidence { readonly versionExclusions?:readonly VersionExclusion[]; readonly attestations:readonly Attestation[]; readonly linkedAttestations?:readonly LinkedAttestation[]; readonly citations:readonly SemanticCitation[] }
export interface CounterEvidence extends SemanticEvidence { readonly span:SourceSpan; readonly preceding:SourceSpan; readonly meaning:Interpretation<'lemma-support'>; readonly relation:Interpretation<string>; readonly locatorNotation:readonly SourceSpan[] }
export interface SemanticReading extends Reading { readonly subreadings:readonly SemanticReading[]; readonly versionExclusions?:readonly VersionExclusion[]; readonly nestedScope?:Interpretation<string>; readonly counterEvidence?:readonly CounterEvidence[]; readonly variantNotation?:{readonly spans:readonly SourceSpan[];readonly expansion:Interpretation<string>}; readonly transpositionOperands?:readonly SourceSpan[]; readonly placement?:Interpretation<'before'|'after'>; readonly omissionCause?:Interpretation<'homoioteleuton'>; readonly agreements?:readonly SemanticAgreement[]; readonly linkedAttestations?:readonly LinkedAttestation[]; readonly contextualNotes:readonly SemanticNote[]; readonly citations:readonly SemanticCitation[] }
export interface SemanticEntry { readonly span:SourceSpan; readonly syntax:'matched'|'partial'; readonly lemma?:Lemma; readonly lemmaEvidence?:SemanticEvidence & {readonly span:SourceSpan}; readonly readings:readonly SemanticReading[]; readonly unsupported:readonly SourceSpan[] }
export interface SemanticResult { readonly status:'complete'|'partial'|'failed'|'not-configured'; readonly ruleVersion?:string; readonly references:readonly VersionRef[]; readonly entries:readonly SemanticEntry[]; readonly diagnostics:readonly Diagnostic[] }
export interface SemanticWorkbenchResult { readonly syntax:WorkbenchResult; readonly semantics:SemanticResult; readonly diagnostics:readonly Diagnostic[] }
const missing=<T>(reason:string,candidates:readonly Candidate<T>[]=[]):Interpretation<T>=>({state:'unresolved',reason,candidates});
function choose<T>(candidates:Candidate<T>[],reason:string):Interpretation<T>{
  if(candidates.length===1)return {state:'resolved',selected:candidates[0]!};
  if(candidates.length>1)return {state:'ambiguous',candidates:candidates as [Candidate<T>,Candidate<T>,...Candidate<T>[]],reason};
  return missing(reason);
}
function nodes(node:SyntaxNode, rule:string):SyntaxNode[]{return node.rule===rule?[node]:node.children.flatMap(c=>c.kind==='node'?nodes(c.node,rule):[]);}
function scopedNodes(node:SyntaxNode,rule:string,stop:ReadonlySet<string>):SyntaxNode[]{return node.rule===rule?[node]:node.children.flatMap(c=>c.kind==='node'&&!stop.has(c.node.rule)?scopedNodes(c.node,rule,stop):[]);}

const comparison=(t:LexicalToken)=>t.comparison?.map(c=>c.text).join('')??t.raw;
const candidate=<T>(value:T,description:string,span:SourceSpan,authority?:VersionRef):Candidate<T>=>({value,evidence:[{kind:authority?'reference':'rule',description,span,...(authority?{authority}:{})}]});
function exactLemma(node:SyntaxNode, main:SourceDocument, mainTokens:readonly LexicalToken[], appTokens:readonly LexicalToken[], config:SemanticRules, compareWord:(t:LexicalToken)=>string=comparison, description='Exact configured Unicode comparison of contiguous explicit lemma words'):Interpretation<LemmaTarget>{
  const lemmaTokens=appTokens.filter(t=>t.span.start>=node.span.start&&t.span.end<=node.span.end);
  if(lemmaTokens.some(t=>!config.wordRuleIds.includes(t.ruleId??'')&&!config.gapRuleIds.includes(t.ruleId??'')))return missing('Explicit lemma includes unsupported non-word notation');
  const wanted=lemmaTokens.filter(t=>config.wordRuleIds.includes(t.ruleId??'')).map(compareWord);
  if(!wanted.length)return missing('No lexical words in explicit lemma');
  const result:Candidate<LemmaTarget>[]=[];
  for(let i=0;i<mainTokens.length;i++){
    const first=mainTokens[i]!;
    if(!config.wordRuleIds.includes(first.ruleId??'')||compareWord(first)!==wanted[0])continue;
    let j=i, n=1;
    while(n<wanted.length){j++;while(j<mainTokens.length&&config.gapRuleIds.includes(mainTokens[j]!.ruleId??''))j++;const t=mainTokens[j];if(!t||!config.wordRuleIds.includes(t.ruleId??'')||compareWord(t)!==wanted[n])break;n++;}
    if(n===wanted.length){const span=makeSpan(main,first.span.start,mainTokens[j]!.span.end);result.push(candidate({kind:'segments',segments:[span]},description,span));}
  }
  return choose(result,result.length?'Multiple exact main-text occurrences; no occurrence inferred':'No exact contiguous main-text occurrence');
}
/** Resolve only the declared endpoints against the supplied passage; never guess across verses. */
function findLemma(node:SyntaxNode, main:SourceDocument, mainTokens:readonly LexicalToken[], app:SourceDocument, appTokens:readonly LexicalToken[], config:SemanticRules):Interpretation<LemmaTarget>{
  const forms=config.lemmaForms;
  if(!forms)return exactLemma(node,main,mainTokens,appTokens,config);
  if(forms.boundaryRule&&nodes(node,forms.boundaryRule).length)return missing('Passage boundary notation recognized; exact target or insertion anchor requires context');
  if(forms.abbreviationRule&&nodes(node,forms.abbreviationRule).length)return missing('Abbreviated lemma recognized; expansion and main-text alignment not established');
  const endpoints=nodes(node,forms.endpointRule), ranges=nodes(node,forms.rangeRule);
  if(endpoints.length!==(ranges.length===1?2:1)||ranges.length>1)return missing('Lemma endpoint structure not established');
  const sets:Candidate<LemmaTarget>[][]=[];
  for(const endpoint of endpoints){
    const words=nodes(endpoint,forms.wordsRule),markers=nodes(endpoint,forms.occurrenceRule);
    if(words.length!==1||markers.length>1)return missing('Lemma words or occurrence marker not unique');
    const target=exactLemma(words[0]!,main,mainTokens,appTokens,config);
    let candidates=target.state==='resolved'?[target.selected]:[...target.candidates];
    if(markers.length){
      const marker=markers[0]!,raw=sourceText(app,marker.span);
      const ts=appTokens.filter(t=>t.span.start>=marker.span.start&&t.span.end<=marker.span.end);
      const requested=ts.length===2&&ts[0]!.ruleId===forms.ordinalNumberRuleId&&ts[1]!.raw===forms.ordinalSuffix?Number(ts[0]!.raw):NaN;
      const last=raw===forms.lastLiteral;
      if(!last&&(!Number.isSafeInteger(requested)||requested<1))return missing('Occurrence marker invalid');
      const selected=candidates[(last?candidates.length:requested)-1];
      // A relaxed comparison only detects potentially missed occurrences. It never proves a target.
      if(forms.comparisonCheck==='case-and-acute-grave'){
        const folded=(t:LexicalToken)=>comparison(t).normalize('NFD').toLowerCase().replaceAll('\u0300','\u0301').normalize('NFC');
        const possible=exactLemma(words[0]!,main,mainTokens,appTokens,config,folded,'Candidate only: canonical lowercasing and acute/grave equivalence');
        const choices=possible.state==='resolved'?[possible.selected]:[...possible.candidates];
        const alternative=choices[(last?choices.length:requested)-1];
        if(JSON.stringify(selected?.value)!==JSON.stringify(alternative?.value)){
          const uncertain=[selected,alternative].filter((x):x is Candidate<LemmaTarget>=>x!==undefined);
          return missing('Occurrence count may change under case/accent comparison; exact ordinal not established',ranges.length?[]:uncertain);
        }
      }
      if(!selected)return missing('Occurrence marker unavailable in supplied main text');
      candidates=[{value:selected.value,evidence:[...selected.evidence,{kind:'rule',description:`Explicit occurrence selection (${raw}); ${forms.source}`,span:marker.span}]}];
    }
    if(!candidates.length)return missing('No exact main-text occurrence for a lemma endpoint');
    sets.push(candidates);
  }
  if(!ranges.length)return choose(sets[0]!,'Multiple exact main-text occurrences; no occurrence inferred');
  const result:Candidate<LemmaTarget>[]=[];
  let attempts=0;
  for(const left of sets[0]!)for(const right of sets[1]!){
    if(++attempts>4096)return missing('Range combination budget exceeded; no candidate selected');
    if(left.value.kind!=='segments'||right.value.kind!=='segments')continue;
    const a=left.value.segments[0],b=right.value.segments[0];
    if(a.end>b.start)continue;
    const span=makeSpan(main,a.start,b.end);
    if(result.length>=64)return missing('Too many possible range targets; no candidate selected');
    result.push({value:{kind:'segments',segments:[span]},evidence:[{kind:'rule',description:'Ordered exact endpoints of an inclusive same-passage range',span:ranges[0]!.span},...left.evidence,...right.evidence]});
  }
  return choose(result,result.length?'Multiple ordered range targets':'No ordered nonoverlapping exact range endpoints');
}
/** Semantic projection is opt-in via explicit profile role mappings. No inference from ambiguous syntax. */
export function runSemanticWorkbench(main:SourceDocument, app:SourceDocument, inputProfile:unknown, datasets:readonly unknown[]=[], at?:PassageRef, limits?:Partial<ParseLimits>, section?:number):SemanticWorkbenchResult {
  const syntax=runWorkbench(main,app,inputProfile,limits), diagnostics:Diagnostic[]=[], entries:SemanticEntry[]=[];
  let refs:ReferenceDataset[]=[], config:SemanticRules|undefined;
  const result=(status:SemanticResult['status']):SemanticWorkbenchResult=>({syntax,semantics:{status,entries,diagnostics,references:refs.map(({id,version})=>({id,version})),...(config?{ruleVersion:config.version}:{})},diagnostics:[...syntax.diagnostics,...diagnostics]});
  if(syntax.status==='failed')return result('failed');
  const p=validateSyntaxProfile(inputProfile);if(p.status==='failed')return result('failed');
  try{config=readSemanticRules(p.profile.semantics,p.profile);if(!config)return result('not-configured');const declarations=readReferenceDeclarations(p.profile.references??[]);refs=datasets.map(d=>validateReferenceDataset(d,p.profile.edition,declarations));if(new Set(refs.map(d=>d.id)).size!==refs.length)throw Error('Duplicate supplied dataset');if(declarations.some(d=>!refs.some(r=>r.id===d.id&&r.version===d.version)))diagnostics.push({code:'SEM_REFERENCE_MISSING',severity:'warning',message:'One or more declared reference datasets were not supplied'});}
  catch(e){diagnostics.push({code:'SEM_CONFIG',severity:'error',message:e instanceof Error?e.message:String(e)});return result('failed');}
  const c=config, profileStatus=p.profile.status;
  if(section!==undefined&&!c.sections.includes(section)){diagnostics.push({code:'SEM_SECTION_UNSUPPORTED',severity:'warning',message:'Semantic rules do not cover the selected apparatus section'});return result('not-configured');}
  const warn=(code:string,message:string,span:SourceSpan)=>diagnostics.push({code,severity:'warning',message,span});
  function identity(raw:string,span:SourceSpan,kind:'witness'|'author'):Interpretation<WitnessRef>{
    const matches=refs.flatMap(dataset=>dataset.assertions.filter(a=>a.siglum===raw&&(kind==='author'?a.witness.kind==='patristic-source':a.witness.kind!=='patristic-source')).map(a=>({a,dataset})));
    const candidates=matches.map(({a,dataset})=>candidate(a.witness,`${a.source} · ${a.status} · ${a.scope.kind}`,span,{id:dataset.id,version:dataset.version}));
    // Draft/unknown-scope matches remain evidence, never selected. Conflicting records are retained.
    if(matches.length===1&&matches[0]!.a.status!=='draft'&&assertionApplies(matches[0]!.a,at)&&(matches[0]!.a.status!=='synthetic'||profileStatus==='synthetic'))return choose(candidates,'');
    const reason=matches.length>1?'Multiple reference assertions; no unique identity selected':matches.length?'Reference assertion is draft or not established for this passage':'No applicable reference assertion';
    warn('SEM_REFERENCE_UNRESOLVED',`${raw}: ${reason}`,span);return matches.length>1?choose(candidates,reason):missing(reason,candidates);
  }
  const contains=(outer:SyntaxNode,inner:SyntaxNode)=>outer.span.start<=inner.span.start&&outer.span.end>=inner.span.end;
  // Scoped traversal: evidence attached to a counter-clause must never be projected as evidence for the variant.
  function evidence(n:SyntaxNode):SemanticEvidence {
    const stop=new Set([...(c.counterEvidence?.clauses??[]),...(c.nestedReading?[c.nestedReading.blockRule]:[])]);
    const scoped=(root:SyntaxNode,rule:string)=>scopedNodes(root,rule,stop);
    function attestation(w:SyntaxNode):Attestation {
      const qs=nodes(w,c.qualificationRule);
      const sigSpan=makeSpan(app,w.span.start,qs[0]?.span.start??w.span.end),raw=sourceText(app,sigSpan);
      const qualifications:Qualification[]=qs.map(q=>{const notation=sourceText(app,q.span),def=c.qualificationMeanings.find(x=>x.notation===notation);return {span:q.span,meaning:def?{state:'resolved',selected:candidate(def.meaning,def.source,q.span)}:missing('Qualification notation not mapped')};});
      return {span:w.span,basis:'explicit',witness:identity(raw,sigSpan,'witness'),qualifications,exclusions:[],availability:missing('Kopfleiste/group availability not resolved')};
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
    const citations:SemanticCitation[]=scoped(n,c.citation.rule).map(q=>{
      const continuationRules=new Set(c.citation.workContinuationRules??[]);
      const local=(root:SyntaxNode,role:string)=>scopedNodes(root,role,continuationRules);
      const authorRoles=[c.citation.authorRule,c.citation.singleAuthorRule,c.citation.continuedAuthorRule,c.citation.continuedSingleAuthorRule,...(c.citation.additionalAuthorRules??[])].filter((r):r is string=>r!==undefined);
      const authors=authorRoles.flatMap(role=>local(q,role));
      const workSpans=(root:SyntaxNode)=>(c.citation.workRules??[]).flatMap(role=>local(root,role)).map(v=>v.span).sort((a,b)=>a.start-b.start);
      const workNotation=workSpans(q);
      const author=authors.length===1?sourceText(app,authors[0]!.span):'';
      const authorIdentity=authors.length===1?identity(author,authors[0]!.span,'author'):missing<WitnessRef>('Citation author not uniquely established');
      // A different cited work/edition does not automatically inherit locator units from the author alone.
      const units=workNotation.length?undefined:c.citation.rangeUnits.find(x=>x.author===author);
      const qualificationsFor=(root:SyntaxNode)=>(c.citation.qualificationRule?local(root,c.citation.qualificationRule):[]).map(v=>{const def=c.qualificationMeanings.find(x=>x.notation===sourceText(app,v.span));return {span:v.span,meaning:def?choose([candidate(def.meaning,def.source,v.span)],''):missing<string>('Citation qualification notation not mapped')};});
      const rangesFor=(root:SyntaxNode,qualifications:readonly Qualification[],unitMapping?:typeof units):Citation['ranges']=>{
        const first=local(root,c.citation.volumeRule),second=local(root,c.citation.pageRule),other=(c.citation.additionalLocatorRules??[]).flatMap(role=>local(root,role));
        return [...first.map(v=>({span:v.span,value:sourceText(app,v.span),unit:unitMapping?.first??'other' as const})),...second.map(v=>{const qualification=qualifications.find(q=>q.span.start>=v.span.start&&q.span.end===v.span.end);const span=qualification?makeSpan(app,v.span.start,qualification.span.start):v.span;return {span,value:sourceText(app,span),unit:unitMapping?.second??'other' as const};}),...other.map(v=>({span:v.span,value:sourceText(app,v.span),unit:'other' as const}))].sort((a,b)=>a.span.start-b.span.start);
      };
      const citationQualifications=qualificationsFor(q),ranges=rangesFor(q,citationQualifications,units);
      const workContinuations:WorkContinuation[]=[...continuationRules].flatMap(role=>nodes(q,role)).sort((a,b)=>a.span.start-b.span.start).map(x=>{
        const qualifications=qualificationsFor(x);
        warn('SEM_CITATION_CONTINUATION_SCOPE','Repeated work notation retained separately; inherited author/work and locator scope require verification',x.span);
        return {span:x.span,workNotation:workSpans(x),ranges:rangesFor(x,qualifications),qualifications,authorScope:missing('Repeated work follows a configured author; inherited identity and exact scope not established',authorIdentity.state==='resolved'?[authorIdentity.selected]:authorIdentity.candidates)};
      });
      if(ranges.some(x=>x.unit==='other'))warn('SEM_CITATION_UNITS_UNRESOLVED','Bibliographic numbers recognized; exact locator units require verification',q.span);
      if(workNotation.length)warn('SEM_CITATION_WORK_UNRESOLVED','Cited work/edition notation recognized; bibliographic identity not established',q.span);
      const extents=c.citation.extentRule?nodes(q,c.citation.extentRule):[];
      if(extents.length)warn('SEM_CITATION_EXTENT_UNRESOLVED','Citation extent notation recognized; exact locations not established',q.span);
      return {span:q.span,...(workContinuations.length?{workContinuations}:{}),...(extents.length===1?{extentNotation:extents[0]!.span}:{}),...(units?{rangeEvidence:units.source}:{}),...(workNotation.length?{workNotation,work:missing('Cited work/edition identity not independently established')}:{}),...(citationQualifications.length?{qualifications:citationQualifications}:{}),author:authorIdentity,ranges};
    });
    return {attestations,...(versionExclusions.length?{versionExclusions}:{}),...(linkedAttestations.length?{linkedAttestations}:{}),citations};
  }
  function reading(n:SyntaxNode, implicit=false):SemanticReading {
    const nested=c.nestedReading,stop=new Set([...(nested?[nested.blockRule]:[]),...(c.counterEvidence?.clauses??[])]);
    const local=(rule:string)=>scopedNodes(n,rule,stop);
    const variants=local(nested&&n.rule===nested.readingRule?nested.childVariantRule:c.variantRule),nestedVariants=nested?local(nested.variantRule):[],op=c.operations.flatMap(o=>local(o.rule).map(node=>({o,node})));
    const subreadings:SemanticReading[]=nested?scopedNodes(n,nested.blockRule,new Set(c.counterEvidence?.clauses??[])).flatMap(b=>nodes(b,nested.readingRule)).map(child=>{
      const r=reading(child,true);warn('SEM_NESTED_READING_SCOPE','Parenthesized alternative has independent evidence; exact attachment and full variant unresolved',child.span);
      return {...r,nestedScope:missing(nested.source),target:missing('Exact attachment to surrounding variant not established')};
    }):[];

    const operation:Reading['operation']=op.length===1?{state:'resolved',selected:candidate(op[0]!.o.meaning,op[0]!.o.source,op[0]!.node.span)}:!implicit&&op.length===0&&(variants.length===1||nestedVariants.length===1)?{state:'resolved',selected:candidate(c.defaultOperation.meaning,c.defaultOperation.source,(nestedVariants[0]??variants[0]!).span)}:missing('Reading operation not uniquely established');
    if(operation.state!=='resolved')warn('SEM_OPERATION_UNRESOLVED','Reading operation not established',n.span);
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
        counterEvidence.push({span:clause.span,preceding:preceding.node.span,meaning:choose([candidate('lemma-support' as const,cfg.source,clause.span)],''),relation:missing('Exact membership, availability or inherited citation scope not established'),locatorNotation,...evidence(clause)});
      }
    }
    const notation=[...(c.variantNotationRules??[]).flatMap(rule=>local(rule)).map(x=>x.span),...nestedVariants.map(x=>x.span)].sort((a,b)=>a.start-b.start);
    if(notation.length)warn('SEM_VARIANT_EXPANSION_UNRESOLVED','Abbreviated or suffix variant recognized; full reading text not established',n.span);
    const transpositionOperands=c.transposition?local(c.transposition.targetRule).flatMap(t=>nodes(t,c.transposition!.operandRule)).map(t=>t.span):[];
    const agreements:SemanticAgreement[]=c.agreement?local(c.agreement.rule).map(a=>{const targets=nodes(a,c.agreement!.targetRule).map(t=>t.span);warn('SEM_AGREEMENT_SCOPE_UNRESOLVED','Trailing agreement notation recognized; scope and reference identity not established',a.span);return {span:a.span,targets,meaning:choose([candidate('agreement' as const,c.agreement!.source,a.span)],''),scope:missing('Agreement scope and target identity not established')};}):[];
    const arcMarkers=c.arcOmission?local(c.arcOmission.markerRule):[];
    const omissionCause=arcMarkers.length===1&&c.arcOmission?choose([candidate('homoioteleuton' as const,c.arcOmission.source,arcMarkers[0]!.span)],''):undefined;
    const placement=op.length===1&&op[0]!.o.placement?choose([candidate(op[0]!.o.placement,op[0]!.o.source,op[0]!.node.span)],'') : undefined;
    const contextualNotes:SemanticNote[]=local(c.noteRule).map(note=>{const structured=(c.structuredNotes??[]).filter(x=>nodes(note,x.rule).length===1);if(structured.length===1){const def=structured[0]!;warn('SEM_NOTE_SCOPE_UNRESOLVED','Structured note recognized; target or scope not established',note.span);const targets=def.targetRule?nodes(note,def.targetRule):[];return {span:note.span,meaning:missing('Exact target or scope not established',[candidate(def.meaning,def.source,note.span)]),...(targets.length===1?{targetNotation:targets[0]!.span,reference:missing<PassageRef>('Cross-reference destination not established')}: {})};}const def=c.noteMeanings.find(x=>x.notation===sourceText(app,note.span));const candidates=def?.meanings.map(x=>candidate(x,def.source,note.span))??[];warn('SEM_NOTE_UNRESOLVED','Contextual notation retained; role and scope require evidence',note.span);return {span:note.span,meaning:candidates.length>1?choose(candidates,'Multiple documented roles; context not established'):missing('Context and scope not established',candidates)};});
    return {id:{edition:app.id.edition,kind:'reading',localId:JSON.stringify([idKey(app.id),n.span.start,n.span.end])},span:n.span,operation,...(placement?{placement}:{}),...(omissionCause?{omissionCause}:{}),...(agreements.length?{agreements}:{}),textSpans:variants.map(v=>v.span),...(notation.length?{variantNotation:{spans:notation,expansion:missing<string>('Full reading text not established')}}:{}),...(transpositionOperands.length?{transpositionOperands}:{}),...ev,...(counterEvidence.length?{counterEvidence}:{}),notes:contextualNotes.map(x=>({span:x.span,...(x.reference?{reference:x.reference}:{})})),contextualNotes,subreadings};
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
    if(arcs.length===1&&c.arcOmission){const arc=arcs[0]!,lemmas=nodes(arc,c.arcOmission.lemmaRule);if(lemmas.length!==1){warn('SEM_LEMMA_STRUCTURE','No unique arc lemma',f.span);continue;}const l=lemmas[0]!,target=missing<LemmaTarget>('Homoioteleuton omission: exact deletion boundaries and surviving occurrence not established');warn('SEM_LEMMA_UNRESOLVED',target.state==='unresolved'?target.reason:'Arc omission',l.span);entries.push({span:f.span,syntax:'matched',lemma:{notation:'explicit',span:l.span,target},readings:[reading(arc)],unsupported:[]});continue;}
    const transpositions=c.transposition&&f.status==='matched'?nodes(head,c.transposition.entryRule):[];
    if(transpositions.length===1&&c.transposition){const t=transpositions[0]!,targets=nodes(t,c.transposition.targetRule);if(targets.length!==1){warn('SEM_LEMMA_STRUCTURE','Transposition targets not unique',f.span);continue;}const l=targets[0]!,target=missing<LemmaTarget>('Transposition operands recognized; exact target and resulting order not established');warn('SEM_LEMMA_UNRESOLVED','Transposition operands require contextual alignment',l.span);entries.push({span:f.span,syntax:'matched',lemma:{notation:'explicit',span:l.span,target},readings:[reading(t)],unsupported:[]});continue;}
    const lemmas=nodes(head,c.lemmaRule);if(lemmas.length!==1){warn('SEM_LEMMA_STRUCTURE','No unique explicit lemma node',f.span);continue;}
    const l=lemmas[0]!,target=findLemma(l,main,syntax.mainTokens.tokens,app,syntax.apparatus.tokens,c);
    if(target.state!=='resolved')warn('SEM_LEMMA_UNRESOLVED',target.reason,l.span);
    const unsupported=f.recovery?.filter(x=>x.role==='reading'&&x.candidates.length!==1).map(x=>x.span)??[];
    const lemmaEvidenceNodes=c.lemmaEvidenceRule?nodes(head,c.lemmaEvidenceRule):[];
    const lemmaEvidence=lemmaEvidenceNodes.length===1?{span:lemmaEvidenceNodes[0]!.span,...evidence(lemmaEvidenceNodes[0]!)}:undefined;
    if(lemmaEvidence)warn('SEM_LEMMA_EVIDENCE_SCOPE_UNRESOLVED','Explicit lemma-side evidence retained separately; passage availability not established',lemmaEvidenceNodes[0]!.span);
    entries.push({span:f.span,...(lemmaEvidence?{lemmaEvidence}:{}),syntax:f.status==='matched'?'matched':'partial',lemma:{notation:'explicit',span:l.span,target},readings:(omissions.length===1?omissions:readingNodes).map(n=>reading(n)),unsupported});
  }
  const unresolved=entries.some(e=>e.lemma?.target.state!=='resolved'||e.readings.some(r=>r.operation.state!=='resolved'||!!r.linkedAttestations?.length||r.agreements?.some(a=>a.scope.state!=='resolved')||r.attestations.some(a=>a.witness.state!=='resolved'||a.availability.state!=='resolved'||a.qualifications.some(q=>q.meaning.state!=='resolved'))||r.citations.some(q=>q.author.state!=='resolved'||q.work&&q.work.state!=='resolved'||q.qualifications?.some(x=>x.meaning.state!=='resolved')||q.ranges.some(x=>x.unit==='other'))||r.contextualNotes.some(n=>n.meaning.state!=='resolved')));
  return result(syntax.status!=='complete'||diagnostics.length||unresolved||!entries.length?'partial':'complete');
}
