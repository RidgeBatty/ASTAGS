import { excerptDocument, type DocumentIndex, type DocumentRecord } from './document-index.js';
import { validateSyntaxProfile } from './grammar-profile.js';
import { parseSyntax, type SyntaxParseResult, type SyntaxFragment } from './parser.js';
import { idKey, makeSpan, sourceText, type SourceDocument, type SourceSpan, type FormatRun } from './source.js';

/** Observations only. None establishes a transcription error, and none proposes an edit. */
export interface SourceAnomaly {
  readonly kind: 'unclosed-guard' | 'unexpected-closer' | 'conflicting-closer' | 'unrecognized-character' | 'uncertain-boundary';
  readonly span: SourceSpan;
  readonly ruleId?: string;
  readonly expectedRuleId?: string;
  readonly relatedSpan?: SourceSpan;
}

/** Use the edition's actual lexical guard rules, not a punctuation regex. An allowed
 * unpaired closer (e.g. a lemma delimiter) is not itself an anomaly. At an excerpt
 * edge an unclosed guard may indicate missing context rather than damaged text. */
export function inspectApparatusAnomalies(parse: SyntaxParseResult, inputProfile: unknown): readonly SourceAnomaly[] {
  const checked = validateSyntaxProfile(inputProfile);
  if (checked.status === 'failed' || !parse.profile || parse.profile.id !== checked.profile.id || parse.profile.version !== checked.profile.version) throw Error('Matching syntax profile required for anomaly inspection');
  const framing = checked.profile.grammar.framing;
  const opens = new Map(framing?.guardPairs.map(p => [p.openRuleId, p]));
  const closes = new Map(framing?.guardPairs.map(p => [p.closeRuleId, p]));
  const stack: {span: SourceSpan; ruleId: string; expectedRuleId: string}[] = [];
  const rows: SourceAnomaly[] = [];
  for (const token of parse.tokens) {
    const id = token.ruleId;
    if (!id) { rows.push({kind:'unrecognized-character',span:token.span}); continue; }
    const opener = opens.get(id), closer = closes.get(id);
    if (opener) stack.push({span:token.span,ruleId:id,expectedRuleId:opener.closeRuleId});
    else if (closer) {
      const top = stack.at(-1);
      if (top?.expectedRuleId === id) stack.pop();
      else if (top) rows.push({kind:'conflicting-closer',span:token.span,ruleId:id,expectedRuleId:top.expectedRuleId,relatedSpan:top.span});
      else if (!closer.allowUnpairedClose) rows.push({kind:'unexpected-closer',span:token.span,ruleId:id});
    }
  }
  for (const open of stack) rows.push({kind:'unclosed-guard',...open});
  for (const d of parse.diagnostics) if (d.code === 'PARSE_BOUNDARY_UNCERTAIN' && d.span) rows.push({kind:'uncertain-boundary',span:d.span});
  return rows.sort((a,b)=>a.span.start-b.span.start || a.span.end-b.span.end || a.kind.localeCompare(b.kind,'en'));
}

/** A bounded reading-order hypothesis, not a source correction or passage assertion.
 * Virtual offsets are never original document coordinates. */
export interface ContextSegment { readonly record: number; readonly original: SourceSpan; readonly start: number; readonly end: number }
export interface ContextView { readonly source: SourceDocument; readonly segments: readonly ContextSegment[] }
export interface ContextFragment { readonly status: SyntaxFragment['status']; readonly spans: readonly SourceSpan[]; readonly candidateRules: readonly string[] }
export interface ContinuationReview {
  readonly record: number;
  readonly status: 'blocked' | 'boundary-separated' | 'candidate-matched' | 'candidate-unmatched' | 'candidate-ambiguous' | 'candidate-incomplete';
  readonly reason: string;
  readonly previousRecord?: number;
  readonly skippedRecords?: readonly {readonly record:number;readonly kind:DocumentRecord['kind'];readonly section?:1|2;readonly span:SourceSpan}[];
  readonly crossesPage?: boolean;
  readonly left?: ContextFragment;
  readonly right?: ContextFragment;
  readonly candidate?: {
    readonly segments: readonly ContextSegment[];
    readonly fragments: readonly ContextFragment[];
    readonly diagnostics: readonly {readonly code:string;readonly spans:readonly SourceSpan[]}[];
    readonly anomalies: readonly {readonly kind:SourceAnomaly['kind'];readonly spans:readonly SourceSpan[];readonly relatedSpans?:readonly SourceSpan[]}[];
    readonly steps:number;
  };
}
/** Limits on the context probe itself; ordinary parse limits remain unchanged. */
export const CONTEXT_LIMITS = Object.freeze({maxRecordCharacters:16384,maxSkippedRecords:128});

/** Map a nonempty virtual span into one or more exact original spans. No covering
 * interval across omitted metadata and no invented zero-width anchor at a seam. */
export function mapContextSpan(view: ContextView, span: SourceSpan): readonly SourceSpan[] {
  sourceText(view.source,span);
  if (span.start===span.end) throw Error('Zero-width context mapping is not supported');
  return view.segments.flatMap(s=>{
    const start=Math.max(s.start,span.start),end=Math.min(s.end,span.end);
    return start<end?[{source:s.original.source,start:s.original.start+start-s.start,end:s.original.start+end-s.start}]:[];
  });
}

function createView(original:SourceDocument, pieces:readonly {record:number;span:SourceSpan}[]):ContextView {
  let text=''; const segments:ContextSegment[]=[],runs:FormatRun[]=[];
  for(const p of pieces){
    const start=text.length; text+=sourceText(original,p.span);
    segments.push({record:p.record,original:p.span,start,end:text.length});
    if(original.formatting.status==='provided')for(const r of original.formatting.runs){
      const lo=Math.max(r.start,p.span.start),hi=Math.min(r.end,p.span.end);
      if(lo<hi)runs.push({...r,start:start+lo-p.span.start,end:start+hi-p.span.start});
    }
  }
  // Deliberately no parentSpan: this is a segmented view, not a contiguous excerpt.
  const source:SourceDocument={id:{...original.id,localId:`${original.id.localId}:context:${pieces.map(p=>`${p.span.start}:${p.span.end}`).join(':')}`},role:original.role,text,provenance:{...original.provenance,locator:'Unconfirmed continuation context'},formatting:original.formatting.status==='provided'?{status:'provided',runs}:{status:'not-provided'}};
  return {source,segments};
}

/** Probe only the trailing/leading unit fragments of a plausible same-section
 * continuation. Explicitly exclude intervening metadata and other-section records
 * from the candidate view, but retain their original spans. Never change the index,
 * record selection, primary syntax, semantics, passage scope or coverage. */
export function inspectContinuation(index:DocumentIndex, recordIndex:number, profile:unknown, section:1|2=1):ContinuationReview {
  const blocked=(reason:string):ContinuationReview=>({record:recordIndex,status:'blocked',reason});
  const r=index.records[recordIndex];
  if(index.source.role!=='apparatus'||index.diagnostics.some(d=>d.severity==='error')||!r||r.kind!=='continuation'||r.association!=='inherited'||r.section!==section||!r.continuationAnchor||!r.chapter||!r.verse||r.throughVerse)return blocked('No supported single-verse continuation association');
  const anchor=index.records.findIndex(x=>x.kind==='passage'&&x.section===section&&idKey(x.content.source)===idKey(r.continuationAnchor!.span.source)&&x.content.start===r.continuationAnchor!.span.start&&x.content.end===r.continuationAnchor!.span.end);
  if(anchor<0||anchor>=recordIndex)return blocked('Missing earlier explicit anchor');
  let previous=recordIndex-1;
  for(;previous>=anchor;previous--){
    const x=index.records[previous]!;
    if(recordIndex-previous>CONTEXT_LIMITS.maxSkippedRecords+1)return blocked('Context record limit');
    if(['unknown','title','inscriptio'].includes(x.kind))return blocked('Intervening unclassified or incompatible record');
    if(x.section===section&&['passage','continuation'].includes(x.kind))break;
  }
  const p=index.records[previous];
  if(!p||previous<anchor||p.chapter!==r.chapter||p.verse!==r.verse||p.throughVerse|| (previous!==anchor&&(p.kind!=='continuation'||p.continuationAnchor?.span.start!==r.continuationAnchor.span.start)))return blocked('No compatible immediately preceding content record');
  const skipped=index.records.slice(previous+1,recordIndex);
  const crossesPage=skipped.some(x=>x.kind==='page');
  if(skipped.some(x=>x.kind==='passage'||x.kind==='continuation')&&!crossesPage)return blocked('Other-section content without an intervening page boundary');
  const common={record:recordIndex,previousRecord:previous,crossesPage,skippedRecords:skipped.map((x,i)=>({record:previous+1+i,kind:x.kind,...(x.section?{section:x.section}:{}),span:x.span}))};
  if([p,r].some(x=>x.content.end-x.content.start>CONTEXT_LIMITS.maxRecordCharacters))return {...common,status:'blocked',reason:'Context character limit'};
  const a=parseSyntax(excerptDocument(index.source,p.content,'Preceding record'),profile),b=parseSyntax(excerptDocument(index.source,r.content,'Continuation record'),profile);
  if([a,b].some(x=>x.status==='failed'||x.fragments.some(f=>f.status==='incomplete')))return {...common,status:'blocked',reason:'Independent syntax failed or exhausted limits'};
  const l=a.fragments.filter(f=>f.status!=='padding').at(-1),h=b.fragments.find(f=>f.status!=='padding');
  if(!l||!h)return {...common,status:'blocked',reason:'Missing boundary fragment'};
  const originalSpan=(f:SyntaxFragment,rec:DocumentRecord)=>makeSpan(index.source,rec.content.start+f.span.start,rec.content.start+f.span.end);
  const detail=(f:SyntaxFragment,rec:DocumentRecord):ContextFragment=>({status:f.status,spans:[originalSpan(f,rec)],candidateRules:f.candidates.map(c=>c.rule)});
  const bounds={...common,left:detail(l,p),right:detail(h,r)};
  if(l.status==='boundary'||h.status==='boundary')return {...bounds,status:'boundary-separated',reason:'Recognized unit separator at record boundary; no unfinished-unit join attempted'};
  const left=originalSpan(l,p),right=originalSpan(h,r);
  // No virtual padding is inserted. Do not concatenate into a new lexical word.
  if(!/\s$/u.test(sourceText(index.source,left))&&!/^\s/u.test(sourceText(index.source,right)))return {...bounds,status:'blocked',reason:'No observed whitespace at context seam'};
  const view=createView(index.source,[{record:previous,span:left},{record:recordIndex,span:right}]);
  const parse=parseSyntax(view.source,profile);
  const mapped=(s:SourceSpan|undefined)=>s&&s.start!==s.end?mapContextSpan(view,s):[];
  const candidate={segments:view.segments,fragments:parse.fragments.map(f=>({status:f.status,spans:mapped(f.span),candidateRules:f.candidates.map(c=>c.rule)})),diagnostics:parse.diagnostics.map(d=>({code:d.code,spans:mapped(d.span)})),anomalies:parse.profile?inspectApparatusAnomalies(parse,profile).map(d=>({kind:d.kind,spans:mapped(d.span),...(d.relatedSpan?{relatedSpans:mapped(d.relatedSpan)}:{})})):[],steps:parse.steps};
  const active=parse.fragments.filter(f=>f.status!=='padding');
  const status=parse.status==='failed'||active.some(f=>f.status==='incomplete')?'candidate-incomplete':active.some(f=>f.status==='ambiguous')?'candidate-ambiguous':active.length===1&&active[0]?.status==='matched'?'candidate-matched':'candidate-unmatched';
  return {...bounds,status,reason:'Unconfirmed segmented reading-order hypothesis; not a repair or semantic input',candidate};
}
