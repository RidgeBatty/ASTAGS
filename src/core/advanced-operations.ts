import {alignLemma,alignWordOccurrence,type OrdinalCountingBasis} from './alignment.js';
import {makeSpan,sourceText,type SourceDocument,type SourceSpan,type PassageRef} from './source.js';
import type {Candidate,Interpretation,LemmaTarget,SyntaxNode} from './interpretation.js';
import type {SemanticRules} from './semantic-profile.js';
import type {SemanticEntry,SemanticReading} from './semantic.js';
import type {LexicalToken} from './tokenizer.js';

const nodes=(n:SyntaxNode,rule:string):SyntaxNode[]=>n.rule===rule?[n]:n.children.flatMap(c=>c.kind==='node'?nodes(c.node,rule):[]);
const missing=(reason:string):Interpretation<LemmaTarget>=>({state:'unresolved',reason,candidates:[]});
const segment=(t:Interpretation<LemmaTarget>)=>t.state==='resolved'&&t.selected.value.kind==='segments'&&t.selected.value.segments.length===1?t.selected.value.segments[0]:undefined;
const op=(r:SemanticReading,name:string)=>r.operation.state==='resolved'&&r.operation.selected.value===name;

/** Advanced operation targets are a separate pass, not new contextual anchors.
 * A caller may explicitly attest complete single-passage scope; manual excerpts
 * and inherited apparatus associations must not imply passage boundaries. */
export function resolveAdvancedOperations(entry:SemanticEntry,head:SyntaxNode,main:SourceDocument,mainTokens:readonly LexicalToken[],app:SourceDocument,appTokens:readonly LexicalToken[],c:SemanticRules,completePassage:PassageRef|undefined,ordinalBasis?:OrdinalCountingBasis):SemanticEntry {
  const policy=c.advancedOperations,f=c.lemmaForms,l=entry.lemma;
  if(!policy||!f||!l||entry.syntax!=='matched')return entry;
  const resolved=(value:LemmaTarget,description:string,span:SourceSpan,parents:readonly Candidate<LemmaTarget>[]=[]):Interpretation<LemmaTarget>=>({state:'resolved',selected:{value,evidence:[{kind:'rule',description:`${description}; ${policy.source}`,span},...parents.flatMap(x=>x.evidence)]}});
  const selected=(t:Interpretation<LemmaTarget>)=>t.state==='resolved'?[t.selected]:[];
  const range=(start:number,end:number):LemmaTarget=>({kind:'segments',segments:[makeSpan(main,start,end)]});
  const insertion=(at:number):LemmaTarget=>({kind:'insertion',anchor:makeSpan(main,at,at)});
  const replace=(target:Interpretation<LemmaTarget>,readings=entry.readings):SemanticEntry=>({...entry,lemma:{...l,target},readings});
  const isWord=(t:LexicalToken)=>c.wordRuleIds.includes(t.ruleId??'');
  const isEdge=(t:LexicalToken)=>c.gapRuleIds.includes(t.ruleId??'')||policy.edgeRuleIds.includes(t.ruleId??'');
  const words=mainTokens.filter(isWord);
  const operand=(n:SyntaxNode)=>alignLemma(n,main,mainTokens,app,appTokens,c,ordinalBasis);
  const arc=c.arcOmission?nodes(head,c.arcOmission.entryRule):[];
  if(arc.length===1&&c.arcOmission){
    const a=nodes(arc[0]!,c.arcOmission.lemmaRule)[0];
    if(!a||nodes(a,policy.arcVerseRule).length)return replace(missing('Cross-passage homoioteleuton: second occurrence outside supplied passage'));
    const direct=a.children.flatMap(x=>x.kind==='node'?[x.node]:[]);
    const ws=direct.filter(n=>n.rule===f.wordsRule),ms=direct.filter(n=>n.rule===f.occurrenceRule);
    if(ws.length!==1||ms.length!==2||entry.readings.length!==1||!op(entry.readings[0]!,'omission'))return entry;
    const left=alignWordOccurrence(ws[0]!,ms[0],main,mainTokens,app,appTokens,c,ordinalBasis),right=alignWordOccurrence(ws[0]!,ms[1],main,mainTokens,app,appTokens,c,ordinalBasis);
    const x=segment(left),y=segment(right);
    if(!x||!y)return replace(missing('Homoioteleuton: repeated occurrence ordinals not uniquely established'));
    if(x.end>y.start)return replace(missing('Homoioteleuton: repeated anchors overlap or are reversed'));
    const last=words.filter(t=>t.span.start>=x.start&&t.span.end<=y.start).at(-1);
    if(!last||mainTokens.some(t=>t.span.start>=last.span.end&&t.span.end<=y.start&&!isEdge(t)))return replace(missing('Homoioteleuton: deletion boundary before repetition not established'));
    const parents=[...selected(left),...selected(right)];
    const target=resolved({kind:'segments',segments:[x,y]},'Both repeated homoioteleuton anchors (not the deletion span)',a.span,parents);
    const deletion=resolved(range(x.start,last.span.end),'Deletion from first repeated word through last word before second occurrence (draft convention)',a.span,parents);
    return replace(target,[{...entry.readings[0]!,target:deletion}]);
  }
  const tr=c.transposition?nodes(head,c.transposition.entryRule):[];
  if(tr.length===1&&c.transposition){
    const n=nodes(tr[0]!,c.transposition.targetRule)[0];if(!n||entry.readings.length!==1||!op(entry.readings[0]!,'transposition'))return entry;
    const operands=nodes(n,c.transposition.operandRule);if(operands.length!==2)return entry;
    const a=operand(operands[0]!),b=operand(operands[1]!),x=segment(a),y=segment(b);
    if(!x||!y)return replace(missing('Transposition: operands not independently and uniquely aligned'));
    const [first,second]=x.start<=y.start?[x,y]:[y,x];
    if(first.end>second.start)return replace(missing('Transposition: overlapping operands cannot establish a swap'));
    const target=resolved({kind:'segments',segments:[first,second]},'Swap exactly the two independently aligned operands; intervening text is not part of either operand',n.span,[...selected(a),...selected(b)]);
    return replace(target,[{...entry.readings[0]!,target}]);
  }
  const lemma=nodes(head,c.lemmaRule)[0];
  if(lemma&&f.boundaryRule&&nodes(lemma,f.boundaryRule).length){
    if(!completePassage)return entry;
    // Scoped editorial evidence can report a sign independently of the written reading.
    // Do not infer a passage-boundary operation target from such a composite reading.
    if((c.scopedNoteRules??[]).some(rule=>nodes(head,rule).length))return entry;
    const first=words[0],last=words.at(-1);
    const scopeDescription=`caller-declared complete ${completePassage.work} ${completePassage.chapter}:${completePassage.verse} main-text passage`;
    if(!first||!last||mainTokens.some(t=>(t.span.end<=first.span.start||t.span.start>=last.span.end)&&!isEdge(t)))return replace(missing('Passage boundary: non-word edge content not covered by profile'));
    const endpoints=nodes(lemma,f.endpointRule),ranges=nodes(lemma,f.rangeRule);
    const boundary=(n:SyntaxNode)=>{const b=nodes(n,f.boundaryRule!);if(b.length!==1)return undefined;const raw=sourceText(app,b[0]!.span);return raw===policy.boundaryStartLiteral?'start':raw===policy.boundaryEndLiteral?'end':undefined;};
    if(endpoints.length===1&&!ranges.length){
      const side=boundary(endpoints[0]!);
      if(!side||!entry.readings.length||entry.readings.some(r=>!op(r,'addition')||r.placement&&!(r.placement.state==='resolved'&&r.placement.selected.value===(side==='start'?'before':'after'))))return replace(missing('Passage boundary: insertion requires compatible explicit addition readings'));
      const target=resolved(insertion(side==='start'?first.span.start:last.span.end),`Insertion at word boundary of ${scopeDescription}`,lemma.span);
      return replace(target,entry.readings.map(r=>({...r,target})));
    }
    if(endpoints.length===2&&ranges.length===1){
      const left=boundary(endpoints[0]!),right=boundary(endpoints[1]!);
      if(left==='end'||right==='start'||!left&&!right)return entry;
      const a=left?undefined:operand(endpoints[0]!),b=right?undefined:operand(endpoints[1]!);
      const x=a?segment(a):first.span,y=b?segment(b):last.span;
      if(!x||!y||x.start>y.start||x.end>y.end)return replace(missing('Passage boundary: ordered range endpoints not uniquely established'));
      const target=resolved(range(x.start,y.end),`Inclusive lemma range bounded by first/last word of ${scopeDescription}`,lemma.span,[...(a?selected(a):[]),...(b?selected(b):[])]);
      return replace(target,entry.readings.map(r=>op(r,'omission')&&!r.target?{...r,target}:r));
    }
    return entry;
  }
  // Ordinary explicit prepend gets its own insertion target, never a replacement span.
  const x=segment(l.target);
  return x?{...entry,readings:entry.readings.map(r=>op(r,'addition')&&r.placement?.state==='resolved'?{...r,target:resolved(insertion(r.placement.selected.value==='before'?x.start:x.end),'Explicit addition placement relative to aligned lemma',r.span,selected(l.target))}:r)}:entry;
}
