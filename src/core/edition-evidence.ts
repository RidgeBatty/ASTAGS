import { duplicateKey } from './lexical-profile.js';

// Source evidence is intentionally distinct from the operational ReferenceDataset.
// This contract validates the common envelope and provenance, not scholarly truth.
type ObjectValue = Readonly<Record<string, unknown>>;
export interface EvidenceFileDeclaration { readonly file: string; readonly recordCount: number }
export interface SourceDocumentDeclaration { readonly id: string; readonly file: string; readonly original: string; readonly sha256: string; readonly paragraphCount: number }
export interface EvidenceManifest {
  readonly formatVersion: '1'; readonly edition: ObjectValue & {readonly id: string};
  readonly sourceDocuments: readonly SourceDocumentDeclaration[]; readonly evidenceFiles: readonly EvidenceFileDeclaration[];
  readonly runtimeEnabled: false; readonly reviewStatus: 'draft'; readonly authority: string; readonly rights: string;
}
export interface EvidenceBundleInput { readonly manifest: string; readonly files: Readonly<Record<string,string>> }
export interface EvidenceCollection {
  readonly manifest: EvidenceManifest;
  /** Original parsed catalog/document payloads, keyed by filename; no inferred semantic bindings. */
  readonly files: Readonly<Record<string,ObjectValue>>;
  readonly counts: {readonly documents: number; readonly paragraphs: number; readonly catalogs: number; readonly records: number};
}
const MAX_FILES=32, MAX_FILE_CHARS=2*1024*1024, MAX_TOTAL_CHARS=8*1024*1024;
function require(condition: unknown, where: string): asserts condition { if(!condition) throw new Error(`Invalid edition evidence: ${where}`); }
function object(v: unknown, where: string): ObjectValue { require(v!==null&&typeof v==='object'&&!Array.isArray(v),where); return v as ObjectValue; }
function array(v: unknown, where: string): readonly unknown[] { require(Array.isArray(v),where);return v; }
function str(v: unknown, where: string): string { require(typeof v==='string'&&v.trim().length>0,where);return v; }
function count(v: unknown, where: string): number { require(typeof v==='number'&&Number.isSafeInteger(v)&&v>=0,where);return v; }
function strings(v: unknown, where: string): string[] { return array(v,where).map(x=>str(x,where)); }
function unique(v: readonly unknown[],where:string): void { require(new Set(v).size===v.length,where); }
function page(v:unknown,where:string): number|null { if(v===null)return null; const n=count(v,where);require(n>0,where);return n; }
function sha(v:unknown,where:string): string {const s=str(v,where);require(/^[a-f0-9]{64}$/.test(s),where);return s;}
function filename(v:unknown,where:string): string {const s=str(v,where);require(/^[a-z0-9][a-z0-9-]{0,80}\.json$/.test(s)&&s!=='manifest.json',where);return s;}
function parse(raw:unknown,where:string): ObjectValue {
  require(typeof raw==='string'&&raw.length<=MAX_FILE_CHARS,`${where}: missing or oversized JSON`);
  let value:unknown;try{value=JSON.parse(raw);}catch{throw new Error(`Invalid edition evidence: ${where}: malformed JSON`);}
  require(duplicateKey(raw)===undefined,`${where}: duplicate JSON key`);
  return object(value,where);
}
function freeze<T>(value:T):T {
  if(value!==null&&typeof value==='object'&&!Object.isFrozen(value)){for(const child of Object.values(value))freeze(child);Object.freeze(value);}
  return value;
}
/** Validate before using manifest declarations for file I/O. Edition aliases are supplied by the caller. */
export function loadEvidenceManifest(raw:string,expectedEdition:string):EvidenceManifest {
  const m=parse(raw,'manifest.json'),edition=object(m.edition,'manifest edition');
  require(m.formatVersion==='1'&&edition.id===expectedEdition,'manifest version or edition mismatch');
  require(m.runtimeEnabled===false&&m.reviewStatus==='draft','manifest must remain draft source evidence, not activated rules');
  str(m.authority,'manifest authority');str(m.rights,'manifest rights');
  const docs=array(m.sourceDocuments,'manifest sourceDocuments'),catalogs=array(m.evidenceFiles,'manifest evidenceFiles');
  require(docs.length>0&&catalogs.length>0&&docs.length+catalogs.length<=MAX_FILES,'manifest file count');
  const ids:string[]=[],names:string[]=[];
  for(const entry of docs){const d=object(entry,'source document declaration');ids.push(str(d.id,'source document ID'));names.push(filename(d.file,'source document filename'));str(d.original,'original filename');sha(d.sha256,'original checksum');count(d.paragraphCount,'paragraph count');}
  for(const entry of catalogs){const c=object(entry,'catalog declaration');names.push(filename(c.file,'catalog filename'));count(c.recordCount,'catalog count');}
  unique(ids,'duplicate source document ID');unique(names,'duplicate declared filename');
  return freeze(m) as unknown as EvidenceManifest;
}
const styles=new Set(['superscript','subscript','italic','bold','underline']);
function typography(v:unknown,where:string):void {const s=strings(v,where);unique(s,where);require(s.every(x=>styles.has(x)),where);}
/** Atomic, deterministic validation. Keeps all draft records exactly as parsed; no normalization or rule activation. */
export function loadEditionEvidence(input:unknown,expectedEdition:string):EvidenceCollection {
  const envelope=object(input,'bundle'),rawManifest=str(envelope.manifest,'bundle manifest'),rawFiles=object(envelope.files,'bundle files');
  const manifest=loadEvidenceManifest(rawManifest,expectedEdition);
  const names=[...manifest.sourceDocuments,...manifest.evidenceFiles].map(d=>d.file);
  require(Object.keys(rawFiles).length===names.length&&names.every(n=>Object.hasOwn(rawFiles,n)),'bundle files differ from manifest');
  let size=rawManifest.length;const files:Record<string,ObjectValue>=Object.create(null);
  for(const name of names){const raw=rawFiles[name];files[name]=parse(raw,name);size+=(raw as string).length;require(size<=MAX_TOTAL_CHARS,'bundle too large');}
  const documents=new Map<string,Map<string,ObjectValue>>();let paragraphs=0,records=0;
  for(const declaration of manifest.sourceDocuments){
    const d=files[declaration.file]!;const where=declaration.file;
    require(d.id===declaration.id&&d.sourceFile===declaration.original&&d.sha256===declaration.sha256,`${where}: document identity/checksum metadata mismatch`);
    str(d.archive,`${where}: archive`);str(d.archiveMember,`${where}: archive member`);count(d.sizeBytes,`${where}: original size`);object(d.extraction,`${where}: extraction metadata`);
    const list=array(d.paragraphs,`${where}: paragraphs`);require(list.length===declaration.paragraphCount,`${where}: paragraph count mismatch`);
    const index=new Map<string,ObjectValue>();
    for(const entry of list){const p=object(entry,`${where}: paragraph`),id=str(p.id,`${where}: paragraph ID`),at=`${where}: paragraph ${index.size+1}`;require(!index.has(id),`${at}: duplicate paragraph ID`);page(p.printedPage,`${at}: printed page`);str(p.kind,`${at}: kind`);const text=str(p.text,`${at}: text`);const runs=array(p.runs,`${at}: runs`);require(runs.length>0,`${at}: missing runs`);const joined=runs.map(x=>{const r=object(x,`${at}: run`);require(typeof r.text==='string'&&r.text.length>0,`${at}: run text`);typography(r.style,`${at}: run style`);return r.text;}).join('');require(joined===text,`${at}: formatting runs do not reproduce text`);index.set(id,p);}
    documents.set(declaration.id,index);paragraphs+=list.length;
  }
  const recordIds=new Set<string>();
  for(const declaration of manifest.evidenceFiles){
    const c=files[declaration.file]!,where=declaration.file;
    require(c.formatVersion===manifest.formatVersion&&c.edition===expectedEdition&&c.status==='draft-source-evidence'&&c.runtimeEnabled===false,`${where}: catalog version, edition or status mismatch`);
    str(c.description,`${where}: description`);const list=array(c.records,`${where}: records`);require(list.length===declaration.recordCount,`${where}: record count mismatch`);
    for(let i=0;i<list.length;i++){
      const at=`${where}: record ${i+1}`,r=object(list[i],at),id=str(r.id,`${at}: ID`);require(!recordIds.has(id),`${at}: duplicate record ID`);recordIds.add(id);
      const source=object(r.source,`${at}: source`),doc=documents.get(str(source.documentId,`${at}: document ID`));require(doc,`${at}: unknown source document`);
      const ids=strings(source.paragraphIds,`${at}: paragraph IDs`);require(ids.length>0,`${at}: empty paragraph references`);unique(ids,`${at}: duplicate paragraph reference`);
      const linked=ids.map(id=>{const p=doc.get(id);require(p,`${at}: unknown source paragraph`);return p;});
      const pages=array(source.printedPages,`${at}: printed pages`).map(x=>page(x,at));const actual=[...new Set(linked.map(p=>p.printedPage))];require(pages.length===actual.length&&pages.every((p,j)=>p===actual[j]),`${at}: source page mismatch`);
      for(const field of ['notation','meaning','definition','description','entryOpening','issue','action','formula','writtenLabel'] as const)if(Object.hasOwn(r,field))str(r[field],`${at}: ${field}`);
      for(const field of ['notations','writtenLabels','appliesTo','writtenMembers','orderedEvidenceClasses'] as const)if(Object.hasOwn(r,field))strings(r[field],`${at}: ${field}`);
      if(Object.hasOwn(r,'labelTypography'))require(r.labelTypography==='italic'||r.labelTypography==='not-italic',`${at}: label typography`);
      if(Object.hasOwn(r,'formsInDefinition')){
        require(linked.length===1,`${at}: notation spans need one source paragraph`);const points=Array.from(linked[0]!.text as string);
        for(const entry of array(r.formsInDefinition,`${at}: notation forms`)){const f=object(entry,`${at}: notation form`),start=count(f.startCodePoint,`${at}: notation start`),end=count(f.endCodePointExclusive,`${at}: notation end`);require(start<end&&end<=points.length&&points.slice(start,end).join('')===str(f.notation,`${at}: notation`),`${at}: notation span mismatch`);typography(f.observedTypography,`${at}: notation typography`);}
      }
    }
    records+=list.length;
  }
  return freeze({manifest,files,counts:{documents:documents.size,paragraphs,catalogs:manifest.evidenceFiles.length,records}});
}
