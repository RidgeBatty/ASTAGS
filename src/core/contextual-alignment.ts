import {makeSpan, type SourceDocument, type SourceSpan} from './source.js';
import type {Candidate, Interpretation, LemmaTarget, Evidence} from './interpretation.js';
import type {SemanticRules} from './semantic-profile.js';
import type {LexicalToken} from './tokenizer.js';
import type {SemanticEntry} from './semantic.js';

// A second pass uses only original, independently resolved explicit anchors.
// Inclusive start bounds permit overlapping lemma spans. No cascading inference.
export interface ContextSlot {readonly entry?:SemanticEntry; readonly barrier:boolean}
const segment=(c:Candidate<LemmaTarget>):SourceSpan|undefined=>c.value.kind==='segments'&&c.value.segments.length===1?c.value.segments[0]:undefined;
const anchor=(s:ContextSlot)=>s.entry?.syntax==='matched'&&s.entry.lemma?.notation==='explicit'&&s.entry.lemma.target.state==='resolved'?s.entry.lemma:undefined;
const missing=(reason:string,candidates:readonly Candidate<LemmaTarget>[]=[]):Interpretation<LemmaTarget>=>({state:'unresolved',reason,candidates});
const ambiguous=(reason:string,candidates:Candidate<LemmaTarget>[]):Interpretation<LemmaTarget>=>candidates.length>=2?{state:'ambiguous',reason,candidates:candidates as [Candidate<LemmaTarget>,Candidate<LemmaTarget>,...Candidate<LemmaTarget>[]]}:missing(reason,candidates);
const MAX_WORDS=12, MAX_STEPS=100_000, MAX_CANDIDATES=64, MAX_WORD_LENGTH=64, MAX_EDIT_CELLS=1_000_000;
// This relaxed representation is exclusively for inferred readings, never explicit lemmas.
// Remove accents and breathings, but preserve diaeresis, subscript and other marks.
export const contextualComparisonKey=(t:LexicalToken)=>(t.comparison?.map(c=>c.text).join('')??t.raw).normalize('NFD').toLowerCase().replace(/[\u0300\u0301\u0342\u0313\u0314]/gu,'').replaceAll('ς','σ').normalize('NFC');
const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((x,i)=>x===b[i]);
function distance(a:string,b:string):number {
  const x=Array.from(a),y=Array.from(b);let row=y.map((_,i)=>i+1);row.unshift(0);
  for(let i=0;i<x.length;i++){const next=[i+1];for(let j=0;j<y.length;j++)next.push(Math.min(next[j]!+1,row[j+1]!+1,row[j]!+(x[i]===y[j]?0:1)));row=next;}
  return row[y.length]!;
}
export function contextualAlignment(slots:readonly ContextSlot[],main:SourceDocument,mainTokens:readonly LexicalToken[],appTokens:readonly LexicalToken[],config:SemanticRules):readonly ContextSlot[]{
  const policy=config.contextualAlignment;if(!policy)return slots;
  const words=new Set(config.wordRuleIds),gaps=new Set(config.gapRuleIds),punct=new Set(config.alignment?.mainTextPunctuationRuleIds??[]);
  const isWord=(t:LexicalToken)=>words.has(t.ruleId??'');
  const mainKeys=mainTokens.map(t=>isWord(t)?contextualComparisonKey(t):undefined);
  // Linear anchor indexing, stopping at unprojected/partial fragments and not treating
  // an unresolved explicit entry as an established ordering constraint.
  const left:(ReturnType<typeof anchor>)[]=[],right:(ReturnType<typeof anchor>)[]=[];
  let prev:ReturnType<typeof anchor>;
  for(let i=0;i<slots.length;i++){const s=slots[i]!;if(s.barrier)prev=undefined;left[i]=prev;if(!s.barrier)prev=anchor(s)??prev;}
  prev=undefined;
  for(let i=slots.length-1;i>=0;i--){const s=slots[i]!;if(s.barrier)prev=undefined;right[i]=prev;if(!s.barrier)prev=anchor(s)??prev;}
  return slots.map((slot,i)=>{
    const e=slot.entry,l=e?.lemma;if(slot.barrier||!e||!l||l.target.state==='resolved'||l.target.state==='invalid')return slot;
    const a=policy.orderedStarts?left[i]:undefined,b=policy.orderedStarts?right[i]:undefined;
    const low=a?.target.state==='resolved'?segment(a.target.selected):undefined,high=b?.target.state==='resolved'?segment(b.target.selected):undefined;
    if(low&&high&&low.start>high.start)return slot;
    const bounds=(s:SourceSpan)=>s.start>=(low?.start??0)&&s.start<=(high?.start??main.text.length);
    const context:Evidence[]=[...(a&&low?[{kind:'source' as const,description:'Previous independently resolved explicit lemma (inclusive start bound)',span:a.span},{kind:'rule' as const,description:'Previous main-text anchor',span:low}]:[]),...(b&&high?[{kind:'source' as const,description:'Following independently resolved explicit lemma (inclusive start bound)',span:b.span},{kind:'rule' as const,description:'Following main-text anchor',span:high}]:[])];
    const addContext=(c:Candidate<LemmaTarget>):Candidate<LemmaTarget>=>({value:c.value,evidence:[{kind:'rule',description:policy.source},...c.evidence,...context]});
    const replace=(target:Interpretation<LemmaTarget>,readings=e.readings):ContextSlot=>({...slot,entry:{...e,lemma:{...l,target},readings}});
    if(l.notation==='explicit'){
      // Do not reinterpret unavailable or conflicting ordinals, range failures, etc.
      if(l.target.state!=='ambiguous'||!low||!high)return slot;
      const candidates=l.target.candidates.filter(c=>{const s=segment(c);return s&&bounds(s);}).map(addContext);
      if(candidates.length===1)return replace({state:'resolved',selected:candidates[0]!,candidates:l.target.candidates});
      // Preserve complete candidate evidence if contextual assumptions contradict it.
      return slot;
    }
    const r=e.readings[0];if(e.readings.length!==1||!r||r.operation.state!=='unresolved'||r.textSpans.length!==1||r.variantNotation||r.subreadings.length)return slot;
    const text=r.textSpans[0]!,ts=appTokens.filter(t=>t.span.start>=text.start&&t.span.end<=text.end);
    if(ts.some(t=>!isWord(t)&&!gaps.has(t.ruleId??'')))return slot;
    const wanted=ts.filter(isWord).map(contextualComparisonKey);if(!wanted.length||wanted.length>MAX_WORDS||wanted.some(w=>Array.from(w).length>MAX_WORD_LENGTH))return slot;
    const sorted=[...wanted].sort(),exact:Candidate<LemmaTarget>[]=[],identical:Candidate<LemmaTarget>[]=[],approx:Candidate<LemmaTarget>[]=[];let steps=0,editCells=0;
    for(let start=0;start<mainTokens.length;start++){
      if(++steps>MAX_STEPS)return replace(missing('Implicit alignment search budget exceeded'));
      if(mainKeys[start]===undefined||!bounds(mainTokens[start]!.span))continue;
      let j=start;const actual=[mainKeys[j]!];
      while(actual.length<wanted.length){j++;while(j<mainTokens.length&&(gaps.has(mainTokens[j]!.ruleId??'')||punct.has(mainTokens[j]!.ruleId??''))){j++;if(++steps>MAX_STEPS)return replace(missing('Implicit alignment search budget exceeded'));}if(++steps>MAX_STEPS)return replace(missing('Implicit alignment search budget exceeded'));const k=mainKeys[j];if(k===undefined)break;actual.push(k);}
      if(actual.length!==wanted.length||actual.some(w=>Array.from(w).length>MAX_WORD_LENGTH))continue;
      const span=makeSpan(main,mainTokens[start]!.span.start,mainTokens[j]!.span.end);
      const sameOrder=wanted.length>1&&same(actual,wanted);
      const permutation=same([...actual].sort(),sorted)&&!same(actual,wanted);
      // Only a genuinely reordered equal multiset can establish an implicit transposition.
      // Similarity is candidate generation only, with bounded Unicode edit distance.
      let score=0;
      if(!permutation&&wanted.length===1){const x=actual[0]!,y=wanted[0]!,n=Math.max(Array.from(x).length,Array.from(y).length);if(n>=4){editCells+=Array.from(x).length*Array.from(y).length;if(editCells>MAX_EDIT_CELLS)return replace(missing('Implicit edit comparison budget exceeded'));score=1-distance(x,y)/n;}}
      if(!permutation&&!sameOrder&&score<0.75)continue;
      if(exact.length+identical.length+approx.length>=MAX_CANDIDATES)return replace(missing('Implicit alignment candidate budget exceeded'));
      const c:Candidate<LemmaTarget>={value:{kind:'segments',segments:[span]},evidence:[{kind:'rule',description:permutation?'Equal relaxed word multiset in different order':sameOrder?'Competing identical-order word sequence; not evidence for transposition':`Single-word relaxed edit similarity ${score.toFixed(3)}; candidate only`,span},{kind:'source',description:'Implicit reading words',span:text}]};
      (permutation?exact:sameOrder?identical:approx).push(addContext(c));
    }
    if(exact.length===1&&!identical.length&&(low||high)){
      const selected=exact[0]!;
      return replace({state:'resolved',selected},[{...r,operation:{state:'resolved',selected:{value:'transposition',evidence:[{kind:'rule',description:'Unique reordered word multiset within contextual start bounds (draft inference)',span:text},...selected.evidence]}}}]);
    }
    if(exact.length&&exact.length+identical.length>1)return replace(ambiguous('Competing reordered or identical-order word sequences; no implicit target selected',[...exact,...identical].sort((a,b)=>segment(a)!.start-segment(b)!.start)));
    if(identical.length)return replace(missing('Identical-order word sequence is not evidence for an implicit operation',identical));
    if(exact.length||approx.length)return replace(missing(exact.length?'Reordered word sequence requires an independently resolved neighbouring lemma':'Similar word candidates only; implicit target not established', [...exact,...approx]));
    return slot;
  });
}
