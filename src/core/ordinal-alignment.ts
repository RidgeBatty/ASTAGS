import {alignLemma,type OrdinalCountingBasis} from './alignment.js';
import {resolveAdvancedOperations} from './advanced-operations.js';
import type {SemanticEntry,SemanticWorkbenchResult} from './semantic.js';
import type {SemanticRules} from './semantic-profile.js';
import type {SyntaxNode,LemmaTarget,Candidate} from './interpretation.js';
import {sourceText,type SourceDocument,type SourceSpan,type PassageRef} from './source.js';
import type {LexicalToken} from './tokenizer.js';

const nodes=(n:SyntaxNode,rule:string):SyntaxNode[]=>n.rule===rule?[n]:n.children.flatMap(x=>x.kind==='node'?nodes(x.node,rule):[]);
const HYPOTHESIS='Unreviewed hypothesis: count configured single-word equivalents only when the exact occurrence ledger is empty';
/** Evaluate one explicit, matched entry independently, after ordinary contextual alignment.
 * Do not change an established target or make the proposed target a contextual anchor. */
export function evaluateOrdinalAlignment(entry:SemanticEntry,head:SyntaxNode,main:SourceDocument,mt:readonly LexicalToken[],app:SourceDocument,at:readonly LexicalToken[],c:SemanticRules,passage:PassageRef|undefined,basis:OrdinalCountingBasis):SemanticEntry {
  const l=entry.lemma;
  if(!passage||entry.syntax!=='matched'||!l||l.notation!=='explicit'||l.target.state!=='unresolved'||!c.lemmaForms||c.alignment?.comparison!=='case-and-acute-grave'||mt.some(t=>t.ruleId===undefined))return entry;
  const ls=nodes(head,c.lemmaRule),arc=c.arcOmission&&nodes(head,c.arcOmission.entryRule).length===1;
  if(!arc&&(ls.length!==1||ls[0]!.span.start!==l.span.start||ls[0]!.span.end!==l.span.end))return entry;
  const target=arc?l.target:alignLemma(ls[0]!,main,mt,app,at,c,basis);
  const proposed:SemanticEntry={...entry,lemma:{...l,target}};
  const next=resolveAdvancedOperations(proposed,head,main,mt,app,at,c,passage,basis);
  const result=next.lemma?.target;
  // Require the hypothesized/reviewed rule to occur in the actual selected target,
  // not merely somewhere in a candidate that was discarded by the resolver.
  if(result?.state!=='resolved'||!result.selected.evidence.some(e=>e.description===basis.description))return entry;
  // Never replace an already established reading-local target.
  if(entry.readings.some((r,i)=>r.target?.state==='resolved'&&JSON.stringify(r.target)!==JSON.stringify(next.readings[i]?.target)))return entry;
  return next;
}
function written(doc:SourceDocument,s:SourceSpan){return {text:sourceText(doc,s),span:doc.parentSpan?{source:doc.parentSpan.source,start:doc.parentSpan.start+s.start,end:doc.parentSpan.start+s.end}:s};}
function reportTarget(doc:SourceDocument,c:Candidate<LemmaTarget>){return c.value.kind==='segments'?{kind:c.value.kind,segments:c.value.segments.map(s=>written(doc,s))}:{kind:c.value.kind,anchor:written(doc,c.value.anchor)};}
/** Diagnostic-only counterfactual. No selected target escapes into the ordinary run. */
export function inspectOrdinalAlignment(run:SemanticWorkbenchResult,c:SemanticRules){
  const {mainText:main,mainTokens,apparatus:parse}=run.syntax,app=parse.source,passage=run.semantics.completeMainTextPassage;
  const scope=passage?'asserted-complete-passage':'excerpt-only';
  const fragments=new Map(parse.fragments.filter(f=>f.status==='matched'&&f.candidates.length===1).map(f=>[`${f.span.start}:${f.span.end}`,f.candidates[0]!]));
  const hypotheses=run.semantics.entries.flatMap((e,entry)=>{
    const head=fragments.get(`${e.span.start}:${e.span.end}`);if(!head)return [];
    const next=evaluateOrdinalAlignment(e,head,main,mainTokens.tokens,app,parse.tokens,c,passage,{description:HYPOTHESIS});
    const t=next.lemma?.target;if(next===e||t?.state!=='resolved'||!e.lemma)return [];
    return [{entry,status:'unreviewed-hypothesis' as const,lemma:written(app,e.lemma.span),target:reportTarget(main,t.selected),dependentMarkers:t.selected.evidence.filter(x=>x.description===HYPOTHESIS&&x.span).map(x=>written(app,x.span!)),readingTargets:next.readings.flatMap((r,i)=>r.target?.state==='resolved'&&r.target.selected.evidence.some(x=>x.description===HYPOTHESIS)?[{reading:i,source:written(app,r.span),target:reportTarget(main,r.target.selected)}]:[])}];
  });
  return {scope,hypotheses};
}
