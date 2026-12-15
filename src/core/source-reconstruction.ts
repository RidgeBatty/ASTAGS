import { validateSyntaxProfile } from './grammar-profile.js';
import { parseSyntax, DEFAULT_PARSE_LIMITS, type SyntaxParseResult } from './parser.js';
import { inspectApparatusAnomalies, type SourceAnomaly } from './source-context.js';
import { idKey, makeSpan, sourceText, type SourceDocument, type SourceSpan, type FormatRun } from './source.js';

/** Engineering hypotheses only. These ceilings can be lowered, never raised by callers. */
export const RECONSTRUCTION_LIMITS = Object.freeze({maxCharacters:2048,maxEdits:2,maxTrials:192,maxSteps:3000000,maxCandidates:96});
export type ReconstructionLimits = {readonly [K in keyof typeof RECONSTRUCTION_LIMITS]:number};
export interface ReconstructionEdit {
  readonly operation:'insert'|'delete'|'substitute';
  /** Coordinates in the original document, including zero-width insertion anchors. */
  readonly originalSpan:SourceSpan;
  readonly original:string;
  readonly proposed:string;
  readonly reason:SourceAnomaly['kind'];
  readonly anomalySpan:SourceSpan;
  readonly observedRuleId:string;
  readonly expectedRuleId?:string;
}
export interface ReconstructionSegment {readonly original:SourceSpan;readonly start:number;readonly end:number}
export interface ReconstructionCandidate {
  readonly id:string;
  readonly status:'proposed';
  readonly reviewStatus:'unreviewed';
  readonly match:'complete'|'partial'|'ambiguous';
  readonly edits:readonly ReconstructionEdit[];
  readonly segments:readonly ReconstructionSegment[];
  readonly parse:SyntaxParseResult;
}
export interface ReconstructionReview {
  readonly status:'not-applicable'|'blocked'|'searched'|'truncated';
  readonly reason:string;
  readonly limits:ReconstructionLimits;
  readonly trials:number;
  readonly steps:number;
  readonly rejected:{readonly guard:number;readonly unmatched:number;readonly incomplete:number};
  readonly candidates:readonly ReconstructionCandidate[];
}
type LocalEdit={start:number;end:number;proposed:string;anomaly:SourceAnomaly};
const originalSpan=(s:SourceDocument,start:number,end:number):SourceSpan=>{
  const local=makeSpan(s,start,end);
  return s.parentSpan?{source:s.parentSpan.source,start:s.parentSpan.start+start,end:s.parentSpan.start+end}:local;
};
/** Only unchanged source pieces map to original characters. Insertions and replacements
 * have no observed character mapping; their original anchors are in the edit ledger. */
export function mapReconstructionSpan(candidate:ReconstructionCandidate,span:SourceSpan):readonly SourceSpan[]{
  sourceText(candidate.parse.source,span);
  return candidate.segments.flatMap(s=>{
    const lo=Math.max(s.start,span.start),hi=Math.min(s.end,span.end);
    return lo<hi?[{source:s.original.source,start:s.original.start+lo-s.start,end:s.original.start+hi-s.start}]:[];
  });
}
function view(source:SourceDocument,edits:readonly LocalEdit[],id:string){
  let cursor=0,text='';const segments:ReconstructionSegment[]=[],runs:FormatRun[]=[];
  function copy(end:number){
    if(end===cursor)return;
    const start=text.length;text+=source.text.slice(cursor,end);
    segments.push({original:originalSpan(source,cursor,end),start,end:text.length});
    if(source.formatting.status==='provided')for(const r of source.formatting.runs){const lo=Math.max(r.start,cursor),hi=Math.min(r.end,end);if(lo<hi)runs.push({...r,start:start+lo-cursor,end:start+hi-cursor});}
    cursor=end;
  }
  for(const e of edits){copy(e.start);text+=e.proposed;cursor=e.end;}
  copy(source.text.length);
  const virtual:SourceDocument={id:{...source.id,localId:`${source.id.localId}:reconstruction:${id}`},role:source.role,text,provenance:{...source.provenance,locator:'Unreviewed virtual delimiter reconstruction'},formatting:source.formatting.status==='provided'?{status:'provided',runs}:{status:'not-provided'}};
  return {virtual,segments};
}
const guardAnomaly=(a:SourceAnomaly)=>['unclosed-guard','unexpected-closer','conflicting-closer'].includes(a.kind);
/** A deliberately narrow first pass: only observed guard anomalies in unmatched
 * fragments, literal profile guard signs, token edges in the nearest raw boundary
 * window, at most one edit per observed anomaly. No words, sigla or digits proposed.
 * Raw boundary tokens limit the search, not establish a variation-unit boundary. */
export function inspectReconstruction(source:SourceDocument,inputProfile:unknown,requested:Partial<ReconstructionLimits>={}):ReconstructionReview{
  const limits:ReconstructionLimits={...RECONSTRUCTION_LIMITS,...requested};
  for(const k of Object.keys(RECONSTRUCTION_LIMITS) as (keyof ReconstructionLimits)[])if(!Number.isSafeInteger(limits[k])||limits[k]<1||limits[k]>RECONSTRUCTION_LIMITS[k])throw RangeError(`Invalid reconstruction limit: ${k}`);
  const candidates:ReconstructionCandidate[]=[],rejected={guard:0,unmatched:0,incomplete:0};let trials=0,steps=0;
  const result=(status:ReconstructionReview['status'],reason:string):ReconstructionReview=>({status,reason,limits,trials,steps,rejected,candidates});
  if(source.parentSpan && source.parentSpan.end-source.parentSpan.start!==source.text.length)return result('blocked','Invalid contiguous source mapping');
  if(source.role!=='apparatus')return result('not-applicable','Apparatus only');
  if(source.text.length>limits.maxCharacters)return result('blocked','Reconstruction character limit');
  const checked=validateSyntaxProfile(inputProfile);if(checked.status==='failed')return result('blocked','Invalid syntax profile');
  const framing=checked.profile.grammar.framing;if(!framing)return result('not-applicable','No configured guard pairs');
  const baseline=parseSyntax(source,inputProfile,{maxSteps:Math.min(DEFAULT_PARSE_LIMITS.maxSteps,limits.maxSteps)});steps+=baseline.steps;
  if(baseline.status==='failed'||baseline.fragments.some(f=>f.status==='incomplete')||baseline.diagnostics.some(d=>d.code.includes('BUDGET')))return result('blocked','Strict baseline failed or exhausted limits');
  const anomalies=inspectApparatusAnomalies(baseline,inputProfile).filter(guardAnomaly);
  if(!anomalies.length)return result('not-applicable','No observed guard anomalies');
  const literal=(id:string|undefined)=>{const m=checked.profile.lexicalRules.find(r=>r.id===id)?.match;return m?.kind==='literal'&&/^[\p{P}\p{S}]{1,4}$/u.test(m.value)?m.value:undefined;};
  const choices:LocalEdit[][]=[];
  for(const a of anomalies){
    const f=baseline.fragments.find(f=>f.status==='unmatched'&&f.span.start<=a.span.start&&f.span.end>=a.span.end);
    if(!f)continue;
    const tokens=baseline.tokens.slice(f.tokenStart,f.tokenEnd),t=tokens.find(t=>t.span.start===a.span.start&&t.span.end===a.span.end);
    if(!t||literal(a.ruleId)!==t.raw)continue;
    const list:LocalEdit[]=[{start:a.span.start,end:a.span.end,proposed:'',anomaly:a}];
    const prior=tokens.filter(t=>t.ruleId===framing.boundaryRuleId&&t.span.end<=a.span.start).at(-1)?.span.end??f.span.start;
    const next=tokens.find(t=>t.ruleId===framing.boundaryRuleId&&t.span.start>=a.span.end)?.span.start??f.span.end;
    const edges=[...new Set(tokens.flatMap(t=>[t.span.start,t.span.end]))].sort((a,b)=>a-b);
    if(a.kind==='unclosed-guard'){
      const close=literal(a.expectedRuleId);if(close)for(const p of edges.filter(p=>p>=a.span.end&&p<=next))list.push({start:p,end:p,proposed:close,anomaly:a});
    }else{
      const open=literal(framing.guardPairs.find(p=>p.closeRuleId===a.ruleId)?.openRuleId);
      if(open)for(const p of edges.filter(p=>p>=prior&&p<=a.span.start))list.push({start:p,end:p,proposed:open,anomaly:a});
      const close=literal(a.expectedRuleId);if(close&&close!==t.raw)list.push({start:a.span.start,end:a.span.end,proposed:close,anomaly:a});
    }
    choices.push(list);
  }
  if(!choices.length)return result('blocked','No eligible literal guard anomaly in unmatched fragment');
  // More anomalies than the edit ceiling cannot be cleanly repaired in this slice.
  if(choices.length>RECONSTRUCTION_LIMITS.maxEdits)return result('blocked','More than two eligible guard observations');
  const seen=new Set<string>();let stop='';
  function attempt(raw:readonly LocalEdit[]){
    const edits=[...raw].sort((a,b)=>a.start-b.start||a.end-b.end);
    if(edits.some((e,i)=>i>0&&(edits[i-1]!.end>e.start||edits[i-1]!.start===e.start)))return;
    const key=JSON.stringify(edits.map(e=>[e.start,e.end,e.proposed]));if(seen.has(key))return;seen.add(key);
    if(trials>=limits.maxTrials||steps>=limits.maxSteps||candidates.length>=limits.maxCandidates){stop='Candidate search ceiling';return;}
    trials++;const id=edits.map(e=>`${e.start}-${e.end}-${[...e.proposed].map(c=>c.codePointAt(0)!.toString(16)).join('.')||'delete'}`).join('+');
    const {virtual,segments}=view(source,edits,id);
    const parse=parseSyntax(virtual,inputProfile,{maxSteps:Math.min(DEFAULT_PARSE_LIMITS.maxSteps,limits.maxSteps-steps)});steps+=parse.steps;
    if(parse.status==='failed'||parse.fragments.some(f=>f.status==='incomplete')||parse.diagnostics.some(d=>d.code.includes('BUDGET'))){rejected.incomplete++;return;}
    if(inspectApparatusAnomalies(parse,inputProfile).some(guardAnomaly)){rejected.guard++;return;}
    // Require a newly inspectable unit touching an originally unmatched fragment,
    // not merely a matched prefix that was already known.
    const unmatched=baseline.fragments.filter(f=>f.status==='unmatched').map(f=>originalSpan(source,f.span.start,f.span.end));
    if(!parse.fragments.some(f=>(f.status==='matched'||f.status==='ambiguous')&&segments.some(s=>{
      const lo=Math.max(s.start,f.span.start),hi=Math.min(s.end,f.span.end);
      return lo<hi&&unmatched.some(u=>u.start<s.original.start+hi-s.start&&s.original.start+lo-s.start<u.end);
    }))){rejected.unmatched++;return;}
    const match=parse.fragments.some(f=>f.status==='unmatched')?'partial':parse.fragments.some(f=>f.status==='ambiguous')?'ambiguous':'complete';
    candidates.push({id,status:'proposed',reviewStatus:'unreviewed',match,segments,parse,edits:edits.map(e=>({operation:e.start===e.end?'insert':e.proposed?'substitute':'delete',originalSpan:originalSpan(source,e.start,e.end),original:source.text.slice(e.start,e.end),proposed:e.proposed,reason:e.anomaly.kind,anomalySpan:originalSpan(source,e.anomaly.span.start,e.anomaly.span.end),observedRuleId:e.anomaly.ruleId!,...(e.anomaly.expectedRuleId?{expectedRuleId:e.anomaly.expectedRuleId}:{})}))});
  }
  // Try single edits first, then combinations, retaining competing viable results.
  for(const list of choices){for(const e of list){attempt([e]);if(stop)break;}if(stop)break;}
  if(!stop&&choices.length===2&&limits.maxEdits===2){
    const [left,right]=choices as [LocalEdit[],LocalEdit[]];
    for(let d=0;d<left.length+right.length-1&&!stop;d++)for(let i=Math.max(0,d-right.length+1);i<=Math.min(d,left.length-1)&&!stop;i++)attempt([left[i]!,right[d-i]!]);
  }
  return result(stop||rejected.incomplete?'truncated':'searched',stop|| (rejected.incomplete?'At least one strict reparse exhausted its budget':'Enumerated configured local guard-edit proposals'));
}

/** Explicit display coordinates for hypothetical edits. Original positions are
 * excerpt-local here; virtual positions belong only to the candidate source.
 * Validate the ledger against both texts before exposing a selectable preview. */
export function reconstructionEditViews(source:SourceDocument,candidate:ReconstructionCandidate):readonly {
  readonly edit:ReconstructionEdit;readonly local:SourceSpan;readonly virtual:SourceSpan;
}[]{
  const base=source.parentSpan?.start??0,originalId=source.parentSpan?.source??source.id;
  let cursor=0,virtualCursor=0;
  const result=[];
  for(const edit of candidate.edits){
    if(idKey(edit.originalSpan.source)!==idKey(originalId))throw Error('Reconstruction edit belongs to another source');
    const local=makeSpan(source,edit.originalSpan.start-base,edit.originalSpan.end-base);
    if(local.start<cursor||sourceText(source,local)!==edit.original)throw Error('Reconstruction edit does not match original text');
    const unchanged=source.text.slice(cursor,local.start);
    if(candidate.parse.source.text.slice(virtualCursor,virtualCursor+unchanged.length)!==unchanged)throw Error('Reconstruction unchanged segment mismatch');
    virtualCursor+=unchanged.length;
    const virtual=makeSpan(candidate.parse.source,virtualCursor,virtualCursor+edit.proposed.length);
    if(sourceText(candidate.parse.source,virtual)!==edit.proposed)throw Error('Reconstruction proposed text mismatch');
    result.push({edit,local,virtual});cursor=local.end;virtualCursor=virtual.end;
  }
  if(candidate.parse.source.text.slice(virtualCursor)!==source.text.slice(cursor))throw Error('Reconstruction trailing text mismatch');
  return result;
}
