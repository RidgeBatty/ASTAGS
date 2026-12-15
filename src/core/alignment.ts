import {makeSpan, sourceText, type SourceDocument, type SourceSpan} from './source.js';
import type {Candidate, Interpretation, LemmaTarget, SyntaxNode} from './interpretation.js';
import type {SemanticRules} from './semantic-profile.js';
import type {LexicalToken} from './tokenizer.js';

// Limits apply per endpoint scan, independently of grammar search limits. A truncated
// candidate set is never used to establish uniqueness or an occurrence number.
const MAX_CANDIDATES=4096, MAX_STEPS=1_000_000;
const missing=(reason:string,candidates:readonly Candidate<LemmaTarget>[]=[]):Interpretation<LemmaTarget>=>({state:'unresolved',reason,candidates});
function choose(candidates:Candidate<LemmaTarget>[],reason:string):Interpretation<LemmaTarget>{
  if(candidates.length===1)return {state:'resolved',selected:candidates[0]!};
  if(candidates.length>1)return {state:'ambiguous',candidates:candidates as [Candidate<LemmaTarget>,Candidate<LemmaTarget>,...Candidate<LemmaTarget>[]],reason};
  return missing(reason);
}
function nodes(node:SyntaxNode,rule:string):SyntaxNode[]{return node.rule===rule?[node]:node.children.flatMap(c=>c.kind==='node'?nodes(c.node,rule):[]);}
const comparison=(t:LexicalToken)=>t.comparison?.map(c=>c.text).join('')??t.raw;
// Deliberately retain breathings, circumflex, diaeresis, subscript and other marks.
const folded=(t:LexicalToken)=>comparison(t).normalize('NFD').toLowerCase().replaceAll('\u0300','\u0301').normalize('NFC');
const within=(tokens:readonly LexicalToken[],span:SourceSpan)=>tokens.filter(t=>t.span.start>=span.start&&t.span.end<=span.end);
export interface OrdinalCountingBasis {readonly description:string}
type Scan = {status:'complete';candidates:Candidate<LemmaTarget>[]}|{status:'limited';reason:string};

/** Compare a declared word sequence against the supplied main-text excerpt only.
 * Comparison keys never overwrite source tokens; each result points to original text.
 * Only configured main-text punctuation can be skipped, and only between matched words.
 */
function scan(node:SyntaxNode,main:SourceDocument,mainTokens:readonly LexicalToken[],appTokens:readonly LexicalToken[],config:SemanticRules,mode:'exact'|'configured'|'legacy-guard'):Scan {
  const words=new Set(config.wordRuleIds),gaps=new Set(config.gapRuleIds);
  const isWord=(t:LexicalToken)=>words.has(t.ruleId??'');
  const lemmaTokens=within(appTokens,node.span);
  const abbreviation=config.contextualAlignment&&config.lemmaForms?.abbreviationRule?nodes(node,config.lemmaForms.abbreviationRule):[];
  const marked=new Set<number>(),markers=new Set<number>();
  for(const a of abbreviation){
    const ts=within(appTokens,a.span);
    if(ts.length!==2||!isWord(ts[0]!)||ts[1]!.ruleId!==config.contextualAlignment!.abbreviationMarkerRuleId||ts[0]!.span.end!==ts[1]!.span.start)return {status:'complete',candidates:[]};
    marked.add(ts[0]!.span.start);markers.add(ts[1]!.span.start);
  }
  // The grammar identifies an attached elision sign in apparatus words. In the
  // main text use the same explicitly declared marks, only when adjacent to a word.
  // Retain the mark in the target span and never equate a bare word with an elided one.
  const elision=config.alignment?.elision;
  const appMarks=new Map<number,LexicalToken>();
  for(const n of elision?nodes(node,elision.rule):[]){
    const ts=within(appTokens,n.span);
    if(ts.length!==2||!isWord(ts[0]!)||!elision!.markRuleIds.includes(ts[1]!.ruleId??'')||ts[0]!.span.end!==ts[1]!.span.start||marked.has(ts[0]!.span.start))return {status:'complete',candidates:[]};
    appMarks.set(ts[0]!.span.start,ts[1]!);markers.add(ts[1]!.span.start);
  }
  if(lemmaTokens.some(t=>!isWord(t)&&!gaps.has(t.ruleId??'')&&!markers.has(t.span.start)))return {status:'complete',candidates:[]};
  const policy=mode==='configured'?config.alignment:undefined;
  const compareWord=policy?.comparison==='case-and-acute-grave'||mode==='legacy-guard'?folded:comparison;
  const wanted=lemmaTokens.filter(isWord).map(t=>({key:compareWord(t),prefix:marked.has(t.span.start),mark:appMarks.get(t.span.start)}));
  const punctuation=new Set(policy?.mainTextPunctuationRuleIds??[]);
  const mainWords=mainTokens.map((t,i)=>{
    if(!isWord(t))return undefined;
    const next=mainTokens[i+1];
    const mark=elision&&next&&t.span.end===next.span.start&&elision.markRuleIds.includes(next.ruleId??'')?next:undefined;
    return {key:compareWord(t),mark,endIndex:mark?i+1:i};
  });
  const matches=(word:typeof mainWords[number],w:typeof wanted[number])=>word!==undefined&&
    (!!word.mark===!!w.mark)&&(!w.mark||policy!==undefined||word.mark!.raw===w.mark.raw)&&
    (w.prefix?word.key.startsWith(w.key)&&/^\p{L}/u.test(word.key.slice(w.key.length)):word.key===w.key);
  if(!wanted.length)return {status:'complete',candidates:[]};
  const result:Candidate<LemmaTarget>[]=[];let steps=0;
  for(let i=0;i<mainTokens.length;i++){
    if(++steps>MAX_STEPS)return {status:'limited',reason:'Alignment search budget exceeded; no candidate selected'};
    if(!matches(mainWords[i],wanted[0]!))continue;
    const first=mainTokens[i]!;let j=mainWords[i]!.endIndex,n=1;
    while(n<wanted.length){
      j++;
      while(j<mainTokens.length&&(gaps.has(mainTokens[j]!.ruleId??'')||punctuation.has(mainTokens[j]!.ruleId??''))){
        if(++steps>MAX_STEPS)return {status:'limited',reason:'Alignment search budget exceeded; no candidate selected'};
        j++;
      }
      if(++steps>MAX_STEPS)return {status:'limited',reason:'Alignment search budget exceeded; no candidate selected'};
      if(!matches(mainWords[j],wanted[n]!))break;j=mainWords[j]!.endIndex;n++;
    }
    if(n===wanted.length){
      if(result.length>=MAX_CANDIDATES)return {status:'limited',reason:'Alignment candidate budget exceeded; no candidate selected'};
      const span=makeSpan(main,first.span.start,mainTokens[j]!.span.end);
      const description=mode==='legacy-guard'?'Candidate only: canonical lowercasing and acute/grave equivalence':policy?`Configured word alignment (${policy.comparison}); ${policy.source}`:'Exact configured Unicode comparison of contiguous explicit lemma words';
      result.push({value:{kind:'segments',segments:[span]},evidence:[{kind:'rule',description,span},{kind:'source',description:'Explicit apparatus lemma words',span:node.span},...Array.from(appMarks.values()).map(m=>({kind:'rule' as const,description:`Attached elision mark retained in aligned word; ${elision!.source}`,span:m.span})),...mainTokens.slice(i,j+1).filter(t=>elision?.markRuleIds.includes(t.ruleId??'')).map(t=>({kind:'rule' as const,description:'Written main-text elision mark retained',span:t.span})),...abbreviation.map(a=>({kind:'rule' as const,description:`Marked strict word-prefix expansion; ${config.contextualAlignment!.source}`,span:a.span})),...mainTokens.slice(i,j+1).filter(t=>punctuation.has(t.ruleId??'')).map(t=>({kind:'rule' as const,description:'Configured intervening main-text punctuation retained in target span',span:t.span}))]});
    }
  }
  return {status:'complete',candidates:result};
}

/** Resolve explicit endpoints and configured marked abbreviations; implied lemmas and passage-boundary
 * notation are handled separately or deferred. Occurrence counting retains the existing conservative guard:
 * if exact and expanded comparisons select different targets, do not assert an ordinal.
 */
export function alignLemma(node:SyntaxNode,main:SourceDocument,mainTokens:readonly LexicalToken[],app:SourceDocument,appTokens:readonly LexicalToken[],config:SemanticRules,ordinalBasis?:OrdinalCountingBasis):Interpretation<LemmaTarget>{
  const forms=config.lemmaForms;
  const mode=config.alignment?'configured':'exact';
  if(!forms){const r=scan(node,main,mainTokens,appTokens,config,mode);return r.status==='limited'?missing(r.reason):choose(r.candidates,r.candidates.length?'Multiple main-text occurrences; no occurrence inferred':'No matching contiguous main-text occurrence');}
  if(forms.boundaryRule&&nodes(node,forms.boundaryRule).length)return missing('Passage boundary notation recognized; exact target or insertion anchor requires context');
  if(!config.contextualAlignment&&forms.abbreviationRule&&nodes(node,forms.abbreviationRule).length)return missing('Abbreviated lemma recognized; expansion and main-text alignment not established');
  const endpoints=nodes(node,forms.endpointRule),ranges=nodes(node,forms.rangeRule);
  if(endpoints.length!==(ranges.length===1?2:1)||ranges.length>1)return missing('Lemma endpoint structure not established');
  const sets:Candidate<LemmaTarget>[][]=[];
  for(const endpoint of endpoints){
    const words=nodes(endpoint,forms.wordsRule),markers=nodes(endpoint,forms.occurrenceRule);
    if(words.length!==1||markers.length>1)return missing('Lemma words or occurrence marker not unique');
    const target=alignWordOccurrence(words[0]!,markers[0],main,mainTokens,app,appTokens,config,ordinalBasis);
    if(target.state==='unresolved'||target.state==='invalid')return ranges.length?missing(target.reason):target;
    const candidates=target.state==='resolved'?[target.selected]:[...target.candidates];
    sets.push(candidates);
  }
  if(!ranges.length)return choose(sets[0]!,'Multiple main-text occurrences; no occurrence inferred');
  const result:Candidate<LemmaTarget>[]=[];let attempts=0;
  for(const left of sets[0]!)for(const right of sets[1]!){
    if(++attempts>4096)return missing('Range combination budget exceeded; no candidate selected');
    if(left.value.kind!=='segments'||right.value.kind!=='segments')continue;
    const a=left.value.segments[0],b=right.value.segments[0];if(a.end>b.start)continue;
    if(result.length>=64)return missing('Too many possible range targets; no candidate selected');
    result.push({value:{kind:'segments',segments:[makeSpan(main,a.start,b.end)]},evidence:[{kind:'rule',description:'Ordered endpoints of an inclusive same-passage range',span:ranges[0]!.span},...left.evidence,...right.evidence]});
  }
  return choose(result,result.length?'Multiple ordered range targets':'No ordered nonoverlapping range endpoints');
}

/** Shared explicit word/ordinal resolution for advanced operations. */
export function alignWordOccurrence(words:SyntaxNode,marker:SyntaxNode|undefined,main:SourceDocument,mainTokens:readonly LexicalToken[],app:SourceDocument,appTokens:readonly LexicalToken[],config:SemanticRules,ordinalBasis?:OrdinalCountingBasis):Interpretation<LemmaTarget>{
    const forms=config.lemmaForms; if(!forms)return missing('Lemma form mapping missing');
    const mode=config.alignment?'configured':'exact';
    const target=scan(words,main,mainTokens,appTokens,config,mode);
    if(target.status==='limited')return missing(target.reason);
    let candidates=target.candidates;
    if(marker!==undefined){
      const raw=sourceText(app,marker.span),ts=within(appTokens,marker.span);
      const requested=ts.length===2&&ts[0]!.ruleId===forms.ordinalNumberRuleId&&ts[1]!.raw===forms.ordinalSuffix?Number(ts[0]!.raw):NaN;
      const last=raw===forms.lastLiteral;
      if(!last&&(!Number.isSafeInteger(requested)||requested<1))return missing('Occurrence marker invalid');
      const pick=(cs:Candidate<LemmaTarget>[])=>cs[(last?cs.length:requested)-1];
      let selected=pick(candidates);
      if(config.alignment||forms.comparisonCheck==='case-and-acute-grave'){
        const exact=config.alignment?scan(words,main,mainTokens,appTokens,config,'exact'):target;
        const possible=config.alignment?target:scan(words,main,mainTokens,appTokens,config,'legacy-guard');
        if(exact.status==='limited')return missing(exact.reason);if(possible.status==='limited')return missing(possible.reason);
        const a=pick(exact.candidates),b=pick(possible.candidates);
        if(JSON.stringify(a?.value)!==JSON.stringify(b?.value)){
          const uncertain=[a,b].filter((x):x is Candidate<LemmaTarget>=>x!==undefined);
          // Only a single, unmarked word; the exact ledger must be entirely empty.
          // A complete-passage caller supplies an explicit basis (review or hypothesis).
          const ts=within(appTokens,words.span);
          if(!ordinalBasis||config.alignment?.comparison!=='case-and-acute-grave'||exact.candidates.length!==0||!b||ts.length!==1||!config.wordRuleIds.includes(ts[0]!.ruleId??''))return missing('Occurrence count may change under case/accent or punctuation comparison; exact ordinal not established',uncertain);
          selected={...b,evidence:[...b.evidence,{kind:'rule',description:ordinalBasis.description,span:marker.span}]};
        }else{
          selected=b;
        }
        // If a profile retains the legacy guard alongside its new comparison mode,
        // it must not be weakened by an exact-only policy.
        if(config.alignment&&forms.comparisonCheck==='case-and-acute-grave'&&config.alignment.comparison==='exact'){
          const guard=scan(words,main,mainTokens,appTokens,config,'legacy-guard');
          if(guard.status==='limited')return missing(guard.reason);
          const g=pick(guard.candidates);
          if(JSON.stringify(a?.value)!==JSON.stringify(g?.value))return missing('Occurrence count may change under case/accent comparison; exact ordinal not established',[a,g].filter((x):x is Candidate<LemmaTarget>=>x!==undefined));
        }
      }
      if(!selected)return missing('Occurrence marker unavailable in supplied main text');
      candidates=[{value:selected.value,evidence:[...selected.evidence,{kind:'rule',description:`Explicit occurrence selection (${raw}); ${forms.source}`,span:marker.span}]}];
    }
    if(!candidates.length)return missing(forms.abbreviationRule&&nodes(words,forms.abbreviationRule).length?'Abbreviated lemma: no matching strict word-prefix expansion':'No matching main-text occurrence for a lemma endpoint');
    return choose(candidates,'Multiple main-text occurrences; no occurrence inferred');
}

/** Review-only occurrence ledger. Uses the identical ordinary endpoint scanner,
 * without selecting an ordinal or changing a semantic target. */
export function inspectWordOccurrences(words:SyntaxNode,main:SourceDocument,mainTokens:readonly LexicalToken[],appTokens:readonly LexicalToken[],config:SemanticRules){
  const modes:('exact'|'configured'|'legacy-guard')[]=['exact'];
  if(config.alignment)modes.push('configured');
  if(config.lemmaForms?.comparisonCheck==='case-and-acute-grave'&&(!config.alignment||config.alignment.comparison==='exact'))modes.push('legacy-guard');
  return modes.map(mode=>({mode,...scan(words,main,mainTokens,appTokens,config,mode)}));
}
