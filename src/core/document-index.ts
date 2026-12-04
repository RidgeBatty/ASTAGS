import { idKey, makeSpan, sourceText, type SourceDocument, type SourceSpan } from './source.js';
import { validateSyntaxProfile } from './grammar-profile.js';
import type { Diagnostic } from './interpretation.js';

export type DocumentRecordKind = 'passage' | 'continuation' | 'page' | 'kopfleiste' | 'section-divider' | 'title' | 'inscriptio' | 'blank' | 'unknown';
export interface DocumentRecord {
  readonly kind: DocumentRecordKind; readonly span: SourceSpan; readonly content: SourceSpan;
  readonly chapter?: string; readonly verse?: string; readonly throughVerse?: string;
  readonly association?: 'explicit' | 'inherited'; readonly section?: 1|2;
  readonly page?: string; readonly kopfleiste?: SourceSpan;
  /** Earlier explicitly indexed record in this section, not a confirmed join. */
  readonly continuationAnchor?:{readonly span:SourceSpan;readonly page?:string;readonly crossesPage:boolean};
}
export interface DocumentIndex { readonly source: SourceDocument; readonly work: string; readonly records: readonly DocumentRecord[]; readonly diagnostics: readonly Diagnostic[] }
interface Ref { chapter:string; verse:string; throughVerse?:string }
const digits = (s:string) => s.replace(/#/g,'');
/** Adapter for the archived Accordance-style plain-text exports, not a general SVTG grammar.
 * Record spans partition the entire source, including metadata and original line endings.
 * Continuation associations are candidates, not verified passage assignments. */
export function indexDocument(source: SourceDocument, inputProfile: unknown): DocumentIndex {
  const checked=validateSyntaxProfile(inputProfile);
  if(checked.status==='failed' || !checked.profile.documentLayout) throw new Error('No supported document layout in profile');
  const profile=checked.profile, layout=profile.documentLayout!;
  if(source.id.edition.id!==profile.edition.id || source.id.edition.version!==profile.edition.version) throw new Error('Document edition does not match profile');
  const records:DocumentRecord[]=[], diagnostics:Diagnostic[]=[];
  let section:1|2=1, page:string|undefined, kopfleiste:SourceSpan|undefined, chapter:string|undefined, mainRef:Ref|undefined;
  const last:Partial<Record<1|2,Ref>>={}, anchors:Partial<Record<1|2,DocumentRecord>>={};
  const appRef=/^(#\d(?:#?\d)*)(?:[ \t]+(#\d(?:#?\d)*))?(?:-(#\d(?:#?\d)*))?[ \t]+/;
  for(const match of source.text.matchAll(/[^\r\n]*(?:\r\n|\n|\r|$)/g)) {
    const raw=match[0];if(!raw.length)continue;
    const start=match.index!, end=start+raw.length, line=raw.replace(/(?:\r\n|\r|\n)$/,'');
    const bom=start===0&&line.startsWith('\uFEFF')?1:0, body=line.slice(bom);
    const span=makeSpan(source,start,end);let content=makeSpan(source,start+bom,end),kind:DocumentRecordKind='unknown', ref:Ref|undefined, association:DocumentRecord['association'];
    if(!body.trim())kind='blank';
    else if(source.role==='main-text') {
      const m=body.startsWith(layout.mainPrefix+' ')?/^(\d+):(\d+)[ \t]+/.exec(body.slice(layout.mainPrefix.length+1)):null;
      if(m){kind='passage';mainRef=ref={chapter:m[1]!,verse:m[2]!};association='explicit';content=makeSpan(source,start+bom+layout.mainPrefix.length+1+m[0].length,end);}
      else if(/^[ \t]/.test(body)&&mainRef){kind='continuation';ref=mainRef;association='inherited';}
      else mainRef=undefined;
    } else {
      const p=/^\[Vol\. ([^\]]+), p\. (\d+)\]$/.exec(body);
      if(body==='Apparatus')kind='title';
      else if(p){kind='page';page=p[2]!;section=1;kopfleiste=undefined;if(p[1]!==layout.apparatusVolume)diagnostics.push({code:'DOCUMENT_VOLUME',severity:'error',message:`Unexpected apparatus volume ${p[1]}; expected ${layout.apparatusVolume}`,span});}
      else if(/^_{3,}[ \t]*$/.test(body)){kind='section-divider';section=2;}
      else if(body.startsWith('MSS:')){kind='kopfleiste';kopfleiste=span;}
      else if(/^Inscriptio(?:[: \t]|$)/.test(body)){kind='inscriptio';}
      else {
        const m=appRef.exec(body);
        if(m){
          const currentChapter=m[2]?digits(m[1]!):last[section]?.chapter??chapter;
          if(m[2]&&section===1)chapter=currentChapter;
          if(currentChapter){kind='passage';ref={chapter:currentChapter,verse:digits(m[2]??m[1]!),...(m[3]?{throughVerse:digits(m[3])}:{})};last[section]=ref;association='explicit';content=makeSpan(source,start+bom+m[0].length,end);}
        }else if(!body.startsWith('#')&&last[section]){kind='continuation';ref=last[section];association='inherited';}
      }
    }
    if(kind==='unknown')diagnostics.push({code:'DOCUMENT_UNKNOWN',severity:'warning',message:'Unclassified source line; retained without passage assignment',span});
    const anchor=source.role==='apparatus'&&kind==='continuation'?anchors[section]:undefined;
    const record:DocumentRecord={kind,span,content,...ref,...(association?{association}:{}),...(source.role==='apparatus'?{section,...(page?{page}:{}),...(kopfleiste?{kopfleiste}:{})}:{}),...(anchor?{continuationAnchor:{span:anchor.content,...(anchor.page?{page:anchor.page}:{}),crossesPage:!!anchor.page&&!!page&&anchor.page!==page}}:{})};
    records.push(record);
    if(source.role==='apparatus'&&kind==='passage')anchors[section]=record;
  }
  return {source,work:layout.work,records,diagnostics};
}
/** Slice a contiguous source range. Preserve parent coordinates and remap formatting runs. */
export function excerptDocument(source:SourceDocument, span:SourceSpan, locator:string):SourceDocument {
  const text=sourceText(source,span);
  const formatting=source.formatting.status==='not-provided'?source.formatting:{status:'provided' as const,runs:source.formatting.runs.filter(r=>r.start<span.end&&r.end>span.start).map(r=>({...r,start:Math.max(r.start,span.start)-span.start,end:Math.min(r.end,span.end)-span.start}))};
  return {...source,id:{...source.id,localId:`${source.id.localId}:excerpt:${span.start}:${span.end}`},text,formatting,parentSpan:span,provenance:{...source.provenance,locator}};
}
/** Select one apparatus record, with its single-verse main text (including indented continuation lines).
 * No joining across metadata, page breaks or non-contiguous source. Ranges remain inspectable, not selectable. */
export function selectPassage(main:DocumentIndex, app:DocumentIndex, recordIndex:number): {mainText:SourceDocument;apparatus:SourceDocument;record:DocumentRecord;locator:string} {
  const r=app.records[recordIndex];
  if(main.source.role!=='main-text'||app.source.role!=='apparatus'||main.work!==app.work||main.source.id.edition.id!==app.source.id.edition.id||main.source.id.edition.version!==app.source.id.edition.version||idKey(main.source.id)===idKey(app.source.id))throw Error('Distinct paired documents for one edition and work required');
  if([...main.diagnostics,...app.diagnostics].some(d=>d.severity==='error'))throw Error('Document layout mismatch; passage selection blocked');
  if(!r||!r.chapter||!r.verse||r.throughVerse||!['passage','continuation'].includes(r.kind))throw Error('Select an indexed single-verse apparatus record');
  const matches=main.records.map((v,i)=>({v,i})).filter(({v})=>v.kind==='passage'&&v.chapter===r.chapter&&v.verse===r.verse);
  if(matches.length!==1)throw Error('Main text passage is missing or ambiguous');
  const {v,i}=matches[0]!;let end=v.content.end;
  for(let n=i+1;n<main.records.length;n++){const next=main.records[n]!;if(next.kind!=='continuation'||next.chapter!==r.chapter||next.verse!==r.verse)break;end=next.content.end;}
  const locator=`${app.work} ${r.chapter}:${r.verse} · apparatus ${r.section===2?'II':'I'}${r.association==='inherited'?' · continuation candidate':''}`;
  return {mainText:excerptDocument(main.source,makeSpan(main.source,v.content.start,end),locator),apparatus:excerptDocument(app.source,r.content,locator),record:r,locator};
}
