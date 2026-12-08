import { idKey, makeSpan, type SourceDocument, type SourceSpan, type PassageRef } from './source.js';
import { DEFAULT_PARSE_LIMITS, type ParseLimits } from './parser.js';
import type { SemanticWorkbenchResult } from './semantic.js';

export const DIAGNOSTIC_EXPORT_VERSION='0.1';
export const ENGINE_VERSION={id:'astags',version:'0.1.0-alpha.1+m02p06g4'} as const;
export interface DiagnosticContext {
  readonly mode:'documents'|'manual'|'api'; readonly locator?:string; readonly passage?:PassageRef;
  readonly page?:string; readonly section?:number; readonly association?:string; readonly apparatusScope?:'complete-units';
  readonly kopfleiste?:{readonly text:string;readonly span:SourceSpan};
}
/** Local coordinates and immediate original-document mapping. No guessing for pasted text. */
export function spanCoordinates(doc:SourceDocument, span:SourceSpan):{readonly excerpt:SourceSpan;readonly original?:SourceSpan} {
  if(idKey(doc.id)!==idKey(span.source))throw Error('Span cannot be mapped to this source');
  makeSpan(doc,span.start,span.end);
  if(doc.parentSpan&&(!Number.isSafeInteger(doc.parentSpan.start)||!Number.isSafeInteger(doc.parentSpan.end)||doc.parentSpan.start<0||doc.parentSpan.end-doc.parentSpan.start!==doc.text.length))throw Error('Invalid original-document coordinates');
  return {excerpt:span,...(doc.parentSpan?{original:{source:doc.parentSpan.source,start:doc.parentSpan.start+span.start,end:doc.parentSpan.start+span.end}}:{})};
}
/** Serialize a completed invocation, not the DOM. Exact input snapshots are private local data.
 * Span index deduplicates all source-linked spans in the run; parent coordinates are UTF-16, not bytes.
 */
export function diagnosticExport(run:SemanticWorkbenchResult,profile:unknown,references:readonly unknown[],context:DiagnosticContext,limits?:Partial<ParseLimits>):string {
  const docs=[run.syntax.mainText,run.syntax.apparatus.source];
  const coordinates=new Map<string,ReturnType<typeof spanCoordinates>>();
  const byId=new Map(docs.map(doc=>[idKey(doc.id),doc]));
  function collect(value:unknown):void {
    if(!value||typeof value!=='object')return;
    if(Array.isArray(value)){value.forEach(collect);return;}
    const o=value as Record<string,unknown>;
    if(o.source&&typeof o.source==='object'&&typeof o.start==='number'&&typeof o.end==='number'){
      const span=o as unknown as SourceSpan;const doc=byId.get(idKey(span.source));
      if(doc){const key=JSON.stringify([idKey(span.source),span.start,span.end]);if(!coordinates.has(key))coordinates.set(key,spanCoordinates(doc,span));}
    }
    Object.values(o).forEach(collect);
  }
  collect(run);
  return JSON.stringify({format:'astags-diagnostic-run',version:DIAGNOSTIC_EXPORT_VERSION,engine:ENGINE_VERSION,coordinateUnit:'UTF-16 code units; zero-based, half-open',context,limits:{...DEFAULT_PARSE_LIMITS,...limits},profile,references,run,sourceCoordinates:[...coordinates.values()]},null,2)+'\n';
}
