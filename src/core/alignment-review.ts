import {alignLemma,inspectWordOccurrences} from './alignment.js';
import {contextualComparisonKey} from './contextual-alignment.js';
import {idKey,makeSpan,sourceText,type SourceDocument,type SourceSpan} from './source.js';
import type {SyntaxNode} from './interpretation.js';
import type {SemanticWorkbenchResult} from './semantic.js';
import type {SemanticRules} from './semantic-profile.js';
import type {LexicalToken} from './tokenizer.js';

// Diagnostic comparisons only, never a correction or a second semantic resolver.
export const ALIGNMENT_REVIEW_LIMITS={maxTokens:4000,maxWords:12,maxWordScalars:64,maxCandidates:64,maxSteps:100_000} as const;
const nodes=(n:SyntaxNode,rule:string):SyntaxNode[]=>n.rule===rule?[n]:n.children.flatMap(c=>c.kind==='node'?nodes(c.node,rule):[]);
const within=(ts:readonly LexicalToken[],s:SourceSpan)=>ts.filter(t=>t.span.start>=s.start&&t.span.end<=s.end);
const orig=(doc:SourceDocument,s:SourceSpan):SourceSpan=>{
  // Validate local coordinates, including Unicode scalar boundaries and ownership.
  sourceText(doc,s);return doc.parentSpan?{source:doc.parentSpan.source,start:doc.parentSpan.start+s.start,end:doc.parentSpan.start+s.end}:s;
};
const written=(doc:SourceDocument,s:SourceSpan)=>({span:orig(doc,s),text:sourceText(doc,s)});
/** Convert an original-coordinate review observation back into the exact
 * current excerpt for navigation. Never search for the written text. */
export function alignmentReviewLocalSpan(doc:SourceDocument,observation:{readonly span:SourceSpan;readonly text:string}):SourceSpan {
  const parent=doc.parentSpan, origin=parent?.source??doc.id;
  if(idKey(observation.span.source)!==idKey(origin))throw new RangeError('Alignment observation belongs to another source');
  const offset=parent?.start??0;
  const local=makeSpan(doc,observation.span.start-offset,observation.span.end-offset);
  if(sourceText(doc,local)!==observation.text)throw new RangeError('Alignment observation no longer matches the source');
  return local;
}
const equal=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((x,i)=>x===b[i]);
// One Unicode-scalar insertion, deletion or substitution. Neither direction is privileged.
function oneDifference(a:string,b:string):boolean{
  const x=Array.from(a),y=Array.from(b);if(Math.abs(x.length-y.length)>1||Math.min(x.length,y.length)<4)return false;
  if(x.length===y.length)return x.filter((v,i)=>v!==y[i]).length===1;
  const short=x.length<y.length?x:y,long=x.length<y.length?y:x;
  let i=0;while(i<short.length&&short[i]===long[i])i++;
  return short.slice(i).every((v,j)=>v===long[i+j+1]);
}
type Anchor={readonly lemma:ReturnType<typeof written>;readonly main:ReturnType<typeof written>};
type Bounds={readonly previous?:Anchor;readonly following?:Anchor;readonly status:'unavailable'|'one-sided'|'two-sided'|'conflicting'};
function position(doc:SourceDocument,s:SourceSpan,b:Bounds){
  const n=orig(doc,s).start;
  if(b.status==='conflicting'||b.status==='unavailable')return 'not-constrained';
  return (b.previous===undefined||n>=b.previous.main.span.start)&&(b.following===undefined||n<=b.following.main.span.start)?'within':'outside';
}
type MatchKind='relaxed-same-order'|'relaxed-reordered'|'single-scalar-difference';
interface WindowCandidate {readonly kind:MatchKind;readonly main:ReturnType<typeof written>;readonly context:string;readonly words:readonly {readonly apparatus:ReturnType<typeof written>;readonly main:ReturnType<typeof written>}[]}
function windows(main:SourceDocument,mt:readonly LexicalToken[],app:SourceDocument,at:readonly LexicalToken[],span:SourceSpan,c:SemanticRules,b:Bounds,implicit:boolean){
  const limit=ALIGNMENT_REVIEW_LIMITS, isWord=(t:LexicalToken)=>c.wordRuleIds.includes(t.ruleId??''),gap=(t:LexicalToken)=>c.gapRuleIds.includes(t.ruleId??'');
  const query=within(at,span);
  const stopped=(status:'unsupported'|'limited',reason:string)=>({status,reason,candidates:[] as WindowCandidate[]});
  if(!c.contextualAlignment||query.some(t=>!isWord(t)&&!gap(t)))return stopped('unsupported','Only unmarked written word sequences under the configured contextual comparison policy');
  const qs=query.filter(isWord),wanted=qs.map(contextualComparisonKey);
  if(!qs.length)return stopped('unsupported','No written words');
  if(mt.length>limit.maxTokens||at.length>limit.maxTokens||qs.length>limit.maxWords||wanted.some(w=>Array.from(w).length>limit.maxWordScalars))return stopped('limited','Review word or token limit exceeded');
  const candidates:WindowCandidate[]=[],punct=new Set(c.alignment?.mainTextPunctuationRuleIds??[]),sorted=[...wanted].sort();let steps=0;
  for(let i=0;i<mt.length;i++){
    if(++steps>limit.maxSteps)return stopped('limited','Window scan step limit exceeded');
    if(!isWord(mt[i]!))continue;
    const found=[mt[i]!];let j=i;
    while(found.length<qs.length){
      j++;while(j<mt.length&&(gap(mt[j]!)||punct.has(mt[j]!.ruleId??''))){j++;if(++steps>limit.maxSteps)return stopped('limited','Window scan step limit exceeded');}
      if(++steps>limit.maxSteps)return stopped('limited','Window scan step limit exceeded');
      if(j>=mt.length||!isWord(mt[j]!))break;found.push(mt[j]!);
    }
    if(found.length!==qs.length)continue;
    const actual=found.map(contextualComparisonKey);if(actual.some(w=>Array.from(w).length>limit.maxWordScalars))return stopped('limited','Main-text comparison word limit exceeded');
    const same=equal(actual,wanted),permutation=implicit&&!same&&equal([...actual].sort(),sorted);
    const differences=actual.flatMap((w,k)=>w===wanted[k]?[]:[k]);
    const discrepancy=differences.length===1&&oneDifference(actual[differences[0]!]!,wanted[differences[0]!]!);
    if(!same&&!permutation&&!discrepancy)continue;
    if(candidates.length>=limit.maxCandidates)return stopped('limited','Window candidate limit exceeded; no truncated winner');
    const s=makeSpan(main,found[0]!.span.start,found.at(-1)!.span.end);
    // Positional pairings are not word alignments for a reordered multiset.
    candidates.push({kind:same?'relaxed-same-order':permutation?'relaxed-reordered':'single-scalar-difference',main:written(main,s),context:position(main,s,b),words:permutation?[]:qs.map((q,k)=>({apparatus:written(app,q.span),main:written(main,found[k]!.span)}))});
  }
  return {status:'complete' as const,candidates};
}

type Written=ReturnType<typeof written>;
type Occurrence=Written & {readonly context:string};
type Comparison={readonly mode:string;readonly status:'limited';readonly reason:string}|{readonly mode:string;readonly status:'complete';readonly occurrences:readonly Occurrence[];readonly requestedOccurrence:Occurrence|null};
interface EndpointCheck {readonly ordinalStatus:string;readonly query:Written;readonly marker:Written|null;readonly ordinal:number|'last'|null;readonly comparisons:readonly Comparison[];readonly windows:ReturnType<typeof windows>}
interface ReviewBase {readonly entry:number;readonly lemma:Written;readonly entrySpan:SourceSpan;readonly notation:'explicit'|'implicit';readonly priorState:'ambiguous'|'unresolved'|'invalid';readonly reason:string;readonly priorCandidateCount:number;readonly bounds:Bounds;readonly status:'unreviewed-candidates'}
export type AlignmentReview=ReviewBase & ({readonly kind:'deferred';readonly deferredReason:string}|{readonly kind:'implicit';readonly query:Written;readonly windows:ReturnType<typeof windows>}|{readonly kind:'explicit';readonly checks:readonly EndpointCheck[]});

/** Review unresolved lemma targets in a completed ordinary run. Independent ordinary
 * anchors are recomputed from the original syntax, never from inferred targets.
 * All reported spans use original document coordinates when available. */
export function inspectAlignment(run:SemanticWorkbenchResult,c:SemanticRules){
  const {mainText:main,mainTokens,apparatus:parse}=run.syntax,app=parse.source,mt=mainTokens.tokens,at=parse.tokens,f=c.lemmaForms;
  const scope=run.semantics.completeMainTextPassage?'asserted-complete-passage':'excerpt-only';
  if(!f||run.semantics.status==='failed'||run.semantics.status==='not-configured')return {scope,reviews:[]};
  const entries=new Map(run.semantics.entries.map((e,i)=>[`${e.span.start}:${e.span.end}`,{e,i}]));
  const slots=parse.fragments.filter(x=>x.status!=='boundary'&&x.status!=='padding').map(fragment=>{
    const row=entries.get(`${fragment.span.start}:${fragment.span.end}`),e=row?.e,head=fragment.status==='matched'?fragment.candidates[0]:undefined;
    const barrier=!head||!e||e.readings.some(r=>r.target!==undefined);
    let anchor:Anchor|undefined;
    if(!barrier&&head&&e?.lemma?.notation==='explicit'&&e.lemma.target.state==='resolved'){
      const ls=nodes(head,c.lemmaRule);if(ls.length===1&&ls[0]!.span.start===e.lemma.span.start&&ls[0]!.span.end===e.lemma.span.end){
        const t=alignLemma(ls[0]!,main,mt,app,at,c);
        if(t.state==='resolved'&&JSON.stringify(t.selected.value)===JSON.stringify(e.lemma.target.selected.value)&&t.selected.value.kind==='segments'&&t.selected.value.segments.length===1)anchor={lemma:written(app,ls[0]!.span),main:written(main,t.selected.value.segments[0])};
      }
    }
    return {row,head,barrier,anchor};
  });
  const left:(Anchor|undefined)[]=[],right:(Anchor|undefined)[]=[];let prior:Anchor|undefined;
  for(let i=0;i<slots.length;i++){const s=slots[i]!;if(s.barrier)prior=undefined;left[i]=prior;if(!s.barrier)prior=s.anchor??prior;}
  prior=undefined;for(let i=slots.length-1;i>=0;i--){const s=slots[i]!;if(s.barrier)prior=undefined;right[i]=prior;if(!s.barrier)prior=s.anchor??prior;}
  const reviews=slots.flatMap<AlignmentReview>((slot,i)=>{
    const e=slot.row?.e,l=e?.lemma;if(!e||!l||l.target.state==='resolved')return [];
    const previous=c.contextualAlignment?.orderedStarts?left[i]:undefined,following=c.contextualAlignment?.orderedStarts?right[i]:undefined;
    const bounds:Bounds={...(previous?{previous}:{}),...(following?{following}:{}),status:previous&&following?previous.main.span.start>following.main.span.start?'conflicting':'two-sided':previous||following?'one-sided':'unavailable'};
    const base={entry:slot.row!.i,lemma:written(app,l.span),entrySpan:orig(app,e.span),notation:l.notation,priorState:l.target.state,reason:l.target.reason,priorCandidateCount:l.target.candidates.length,bounds,status:'unreviewed-candidates' as const};
    const defer=(reason:string)=>[{...base,kind:'deferred' as const,deferredReason:reason}];
    if(!slot.head)return defer('Only uniquely matched syntax is eligible');
    if(mt.length>ALIGNMENT_REVIEW_LIMITS.maxTokens||at.length>ALIGNMENT_REVIEW_LIMITS.maxTokens)return defer('Review token limit exceeded');
    if(l.notation==='implicit'){
      const r=e.readings[0];if(e.readings.length!==1||!r||r.operation.state!=='unresolved'||r.textSpans.length!==1||r.variantNotation||r.subreadings.length||r.target!==undefined)return defer('Complex or independently scoped implicit reading');
      return [{...base,kind:'implicit' as const,query:written(app,r.textSpans[0]!),windows:windows(main,mt,app,at,r.textSpans[0]!,c,bounds,true)}];
    }
    // Only structurally recognized endpoint words; do not strip arbitrary markers
    // from the lemma string. An arc's two written ordinals are reviewed separately.
    const arc=c.arcOmission?nodes(slot.head,c.arcOmission.entryRule):[];
    const ls=arc.length===1&&c.arcOmission?nodes(arc[0]!,c.arcOmission.lemmaRule):nodes(slot.head,c.lemmaRule);
    if(ls.length!==1||ls[0]!.span.start!==l.span.start||ls[0]!.span.end!==l.span.end)return defer('Nonstandard or non-unique lemma structure');
    const ln=ls[0]!;
    if(arc.length&&(!c.advancedOperations||nodes(ln,c.advancedOperations.arcVerseRule).length))return defer('Cross-passage repeated anchor requires another verified passage selection');
    const endpoints=arc.length?[ln]:nodes(ln,f.endpointRule);
    if(!endpoints.length)return defer('No ordinary word endpoints');
    const checks=endpoints.flatMap((ep,endpointIndex)=>{
      const ws=nodes(ep,f.wordsRule),ms=nodes(ep,f.occurrenceRule);if(ws.length!==1||ms.length>(arc.length?2:1))return [];
      const wordNode=ws[0]!,markers=ms.length?ms:[undefined];
      const ledgers=inspectWordOccurrences(wordNode,main,mt,at,c);
      return markers.map((marker,markerIndex)=>{
        // Ordering constrains lemma starts only, not subsequent endpoints.
        const endpointBounds:Bounds=endpointIndex===0&&markerIndex===0?bounds:{status:'unavailable'};
        const ts=marker?within(at,marker.span):[],last=marker&&sourceText(app,marker.span)===f.lastLiteral;
        const n=marker&&ts.length===2&&ts[0]!.ruleId===f.ordinalNumberRuleId&&ts[1]!.raw===f.ordinalSuffix?Number(ts[0]!.raw):undefined;
        const ordinal:EndpointCheck['ordinal']=last?'last':n!==undefined&&Number.isSafeInteger(n)&&n>=1?n:null;
        const comparisons=ledgers.map(ledger=>{
          if(ledger.status==='limited')return {mode:ledger.mode,status:'limited' as const,reason:ledger.reason};
          if(ledger.candidates.length>ALIGNMENT_REVIEW_LIMITS.maxCandidates)return {mode:ledger.mode,status:'limited' as const,reason:'Occurrence review candidate limit exceeded'};
          const occurrences=ledger.candidates.flatMap(candidate=>candidate.value.kind==='segments'&&candidate.value.segments.length===1?[{...written(main,candidate.value.segments[0]),context:position(main,candidate.value.segments[0],endpointBounds)}]:[]);
          const ordinalIndex=ordinal==='last'?occurrences.length-1:typeof ordinal==='number'?ordinal-1:-1;
          return {mode:ledger.mode,status:'complete' as const,occurrences,requestedOccurrence:occurrences[ordinalIndex]??null};
        });
        const complete=comparisons.every(c=>c.status==='complete');
        const selected=comparisons.flatMap(c=>c.status==='complete'?[c.requestedOccurrence?.span.start??null]:[]);
        const ordinalStatus=ordinal===null?'not-requested':!complete?'limited':selected.length<2?'single-mode':new Set(selected).size>1?'disagree':selected[0]===null?'unavailable':'agree';
        return {ordinalStatus,query:written(app,wordNode.span),marker:marker?written(app,marker.span):null,ordinal,comparisons,windows:windows(main,mt,app,at,wordNode.span,c,endpointBounds,false)};
      });
    });
    if(!checks.length)return defer('No supported endpoint word and marker structure');
    return [{...base,kind:'explicit' as const,checks}];
  });
  return {scope,reviews};
}
