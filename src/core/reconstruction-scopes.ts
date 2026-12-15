import { type ReconstructionCandidate, mapReconstructionSpan } from './source-reconstruction.js';
import { idKey, type SourceSpan } from './source.js';
import type { SyntaxNode } from './interpretation.js';

/** A syntactic prerequisite for semantic interpretation, not a semantic assertion.
 * Original-coordinate ancestry distinguishes equal lexical roles in different readings.
 * All edits in the supporting candidate remain potential dependencies; membership in
 * a local scope alone cannot prove that an edit elsewhere was irrelevant. */
export interface ReconstructionScope {
  readonly token: {readonly kind:string; readonly ruleId?:string; readonly span:SourceSpan};
  readonly ancestry: readonly {readonly rule:string; readonly originalSpans:readonly SourceSpan[]}[];
}

/** Coalesce adjacent original pieces across a virtual insertion. The edit ledger
 * records the insertion separately. Never bridge deleted/replaced original text. */
function observedSpans(candidate:ReconstructionCandidate, span:SourceSpan):SourceSpan[]{
  const out:SourceSpan[]=[];
  for(const s of mapReconstructionSpan(candidate,span)){
    const last=out.at(-1);
    if(last && idKey(last.source)===idKey(s.source) && last.end===s.start)out[out.length-1]={...last,end:s.end};
    else out.push(s);
  }
  return out;
}

/** Original scalar offsets -> local token and complete enclosing grammar path.
 * Only uniquely matched fragments qualify. Ambiguous/unmatched/recovery fragments
 * abstain. A token containing virtual characters or bridging deleted text abstains
 * even when its unchanged constituent characters have a benchmark role. */
export function reconstructionScopeObservations(candidate:ReconstructionCandidate):ReadonlyMap<number,ReconstructionScope>{
  const result=new Map<number,ReconstructionScope>(),conflicts=new Set<number>();
  const tokens=new Map(candidate.parse.tokens.map(t=>[idKey(t.id),t]));
  function visit(node:SyntaxNode, ancestors:ReconstructionScope['ancestry']){
    const ancestry=[...ancestors,{rule:node.rule,originalSpans:observedSpans(candidate,node.span)}];
    for(const child of node.children){
      if(child.kind==='node'){visit(child.node,ancestry);continue;}
      if(child.kind!=='token')continue;
      const token=tokens.get(idKey(child.token));if(!token)continue;
      const mapped=observedSpans(candidate,child.span),span=mapped[0];
      if(mapped.length!==1||!span||span.end-span.start!==child.span.end-child.span.start)continue;
      const value:ReconstructionScope={token:{kind:token.kind,...(token.ruleId?{ruleId:token.ruleId}:{}),span},ancestry};
      let offset=span.start;
      for(const ch of candidate.parse.source.text.slice(child.span.start,child.span.end)){
        if(result.has(offset))conflicts.add(offset);
        result.set(offset,value);offset+=ch.length;
      }
    }
  }
  for(const f of candidate.parse.fragments)if(f.status==='matched'&&f.candidates.length===1)visit(f.candidates[0]!,[]);
  for(const offset of conflicts)result.delete(offset);
  return result;
}

/** Compare a wholly observed token's mapped scope against every retained
 * hypothesis. Partial and ambiguous hypotheses may abstain. The denominator
 * is the retained (not necessarily exhaustive) search, not independent evidence. */
export interface ReconstructionScopeComparison {
  readonly alternatives: readonly {readonly scope:ReconstructionScope;readonly candidateIds:readonly string[]}[];
  readonly abstentions:readonly string[];
}
export function compareReconstructionScope(
  scopes:readonly {readonly candidateId:string;readonly observations:ReadonlyMap<number,ReconstructionScope>}[],
  span:SourceSpan,
):ReconstructionScopeComparison {
  const alternatives=new Map<string,{scope:ReconstructionScope;candidateIds:string[]}>(),abstentions:string[]=[];
  for(const {candidateId,observations} of scopes){
    const scope=observations.get(span.start);
    // Do not compare a coincident offset from another source or a differently
    // tokenized span as if it were the same written terminal.
    if(!scope||idKey(scope.token.span.source)!==idKey(span.source)||scope.token.span.start!==span.start||scope.token.span.end!==span.end){abstentions.push(candidateId);continue;}
    const key=JSON.stringify(scope);let group=alternatives.get(key);
    if(!group){group={scope,candidateIds:[]};alternatives.set(key,group);}
    group.candidateIds.push(candidateId);
  }
  return {alternatives:[...alternatives.values()],abstentions};
}
