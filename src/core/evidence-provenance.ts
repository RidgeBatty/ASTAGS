import type { EvidenceRecordLocation } from './evidence-registry.js';
import type { QualificationDefinition, ManuscriptDefinition, VersionDefinition, CitationDefinition, EditorialDefinition, OperationDefinition, CompoundDefinition } from './evidence-bindings.js';
import type { VersionRef } from './source.js';

/** Actual use of an explicitly bound definition, including negative applicability evidence.
 * Addresses are source-edition scoped; the original checksum is archival metadata, not
 * a checksum of the extracted JSON. Consumed fields are snapshotted, not looked up by UI.
 */
export interface QualificationReferenceUse {
  readonly kind: 'qualification-definition';
  readonly sourceEditionId: string;
  readonly catalogFile: string;
  readonly recordId: string;
  readonly documentId: string;
  readonly sourceFile: string;
  readonly originalFile: string;
  readonly originalSha256: string;
  readonly paragraphIds: readonly string[];
  readonly printedPages: readonly (number | null)[];
  readonly definition: QualificationDefinition;
  readonly status: 'draft';
  readonly outcome: 'candidate-retained' | 'candidate-withheld';
  /** SHA-256 of JSON.stringify([record, linked paragraphs]), UTF-8, in loaded order. */
  readonly evidenceSha256: string;
}

/** Draft classification of an existing manuscript identity candidate, not an availability assertion. */
export interface ManuscriptReferenceUse extends Omit<QualificationReferenceUse,'kind'|'definition'|'outcome'> {
  readonly kind:'manuscript-definition';
  readonly definition:ManuscriptDefinition;
  readonly dataset:VersionRef;
  readonly localId:string;
  readonly outcome:'candidate-retained';
}

/** Draft version/local-source definition for one existing identity candidate. */
export interface VersionReferenceUse extends Omit<ManuscriptReferenceUse,'kind'|'definition'> {
  readonly kind:'version-definition';
  readonly definition:VersionDefinition;
}

/** Draft expansion of a written, syntactically scoped editorial marker. */
export interface EditorialReferenceUse extends Omit<QualificationReferenceUse,'kind'|'definition'|'outcome'> {
  readonly kind:'editorial-definition'; readonly definition:EditorialDefinition; readonly outcome:'candidate-retained';
}
export function editorialProvenance(location:EvidenceRecordLocation,definition:EditorialDefinition):EditorialReferenceUse {
  return Object.freeze({...qualificationProvenance(location,{meaning:definition.description,appliesTo:[]}),kind:'editorial-definition',definition,outcome:'candidate-retained'});
}
/** Catalogue description retained as draft evidence for an existing author/default-work candidate. */
export type CitationReferenceUse = Omit<QualificationReferenceUse,'kind'|'definition'|'outcome'> & {
  readonly definition:CitationDefinition;
  readonly dataset:VersionRef;
  readonly authorId:string;
  readonly outcome:'candidate-retained';
} & ({readonly kind:'author-definition';readonly workId?:never}|{readonly kind:'work-definition'|'named-work-definition';readonly workId:string});

// Synchronous, runtime-independent SHA-256 for reproducible evidence snapshots. No I/O.
// This is an integrity identifier, not authentication or scholarly verification.
const K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
const rotate=(x:number,n:number)=>(x>>>n)|(x<<(32-n));
function sha256(text:string):string {
  // JSON.stringify escapes lone surrogates. TextEncoder is unavailable in the core's
  // ES-only type environment; encode Unicode scalar values explicitly.
  const bytes:number[]=[];
  for(const char of text){const n=char.codePointAt(0)!;if(n<0x80)bytes.push(n);else if(n<0x800)bytes.push(0xc0|(n>>6),0x80|(n&63));else if(n<0x10000)bytes.push(0xe0|(n>>12),0x80|((n>>6)&63),0x80|(n&63));else bytes.push(0xf0|(n>>18),0x80|((n>>12)&63),0x80|((n>>6)&63),0x80|(n&63));}
  const bits=bytes.length*8;bytes.push(128);while(bytes.length%64!==56)bytes.push(0);for(let i=7;i>=0;i--)bytes.push(Math.floor(bits/2**(i*8))&255);
  const h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const w=new Uint32Array(64);
  for(let offset=0;offset<bytes.length;offset+=64){
    for(let i=0;i<16;i++){const j=offset+i*4;w[i]=(bytes[j]!<<24)|(bytes[j+1]!<<16)|(bytes[j+2]!<<8)|bytes[j+3]!;}
    for(let i=16;i<64;i++){const x=w[i-15]!,y=w[i-2]!;w[i]=w[i-16]!+(rotate(x,7)^rotate(x,18)^(x>>>3))+w[i-7]!+(rotate(y,17)^rotate(y,19)^(y>>>10));}
    let [a,b,c,d,e,f,g,j]=h as [number,number,number,number,number,number,number,number];
    for(let i=0;i<64;i++){const t1=(j+(rotate(e,6)^rotate(e,11)^rotate(e,25))+((e&f)^(~e&g))+K[i]!+w[i]!)|0;const t2=((rotate(a,2)^rotate(a,13)^rotate(a,22))+((a&b)^(a&c)^(b&c)))|0;j=g;g=f;f=e;e=(d+t1)|0;d=c;c=b;b=a;a=(t1+t2)|0;}
    [a,b,c,d,e,f,g,j].forEach((v,i)=>{h[i]=(h[i]!+v)>>>0;});
  }
  return h.map(v=>v.toString(16).padStart(8,'0')).join('');
}
export function qualificationProvenance(location:EvidenceRecordLocation,definition:QualificationDefinition):Omit<QualificationReferenceUse,'outcome'> {
  const d=location.document.declaration;
  return Object.freeze({kind:'qualification-definition',sourceEditionId:location.editionId,catalogFile:location.ref.file,recordId:location.ref.recordId,documentId:d.id,sourceFile:d.file,originalFile:d.original,originalSha256:d.sha256,paragraphIds:location.record.source.paragraphIds,printedPages:location.record.source.printedPages,definition,status:'draft',evidenceSha256:sha256(JSON.stringify([location.record,location.paragraphs]))});
}

export function manuscriptProvenance(location:EvidenceRecordLocation,definition:ManuscriptDefinition,dataset:VersionRef,localId:string):ManuscriptReferenceUse {
  const d=location.document.declaration;
  return Object.freeze({kind:'manuscript-definition',sourceEditionId:location.editionId,catalogFile:location.ref.file,recordId:location.ref.recordId,documentId:d.id,sourceFile:d.file,originalFile:d.original,originalSha256:d.sha256,paragraphIds:location.record.source.paragraphIds,printedPages:location.record.source.printedPages,definition,dataset,localId,status:'draft',outcome:'candidate-retained',evidenceSha256:sha256(JSON.stringify([location.record,location.paragraphs]))});
}

export function versionProvenance(location:EvidenceRecordLocation,definition:VersionDefinition,dataset:VersionRef,localId:string):VersionReferenceUse {
  const d=location.document.declaration;
  return Object.freeze({kind:'version-definition',sourceEditionId:location.editionId,catalogFile:location.ref.file,recordId:location.ref.recordId,documentId:d.id,sourceFile:d.file,originalFile:d.original,originalSha256:d.sha256,paragraphIds:location.record.source.paragraphIds,printedPages:location.record.source.printedPages,definition,dataset,localId,status:'draft',outcome:'candidate-retained',evidenceSha256:sha256(JSON.stringify([location.record,location.paragraphs]))});
}

export function citationProvenance(location:EvidenceRecordLocation,definition:CitationDefinition,dataset:VersionRef,authorId:string,workId?:string):CitationReferenceUse {
  const d=location.document.declaration;
  const base={sourceEditionId:location.editionId,catalogFile:location.ref.file,recordId:location.ref.recordId,documentId:d.id,sourceFile:d.file,originalFile:d.original,originalSha256:d.sha256,paragraphIds:location.record.source.paragraphIds,printedPages:location.record.source.printedPages,definition,dataset,authorId,status:'draft' as const,outcome:'candidate-retained' as const,evidenceSha256:sha256(JSON.stringify([location.record,location.paragraphs]))};
  return Object.freeze(workId===undefined?{...base,kind:'author-definition' as const}:{...base,kind:definition.recordKind==='latin-work-label'?'named-work-definition' as const:'work-definition' as const,workId});
}

/** Draft source definition of an independently established written operation. */
export interface OperationReferenceUse extends Omit<QualificationReferenceUse,'kind'|'definition'|'outcome'> {
  readonly kind:'operation-definition';
  readonly definition:OperationDefinition;
  readonly outcome:'candidate-retained';
}
export function operationProvenance(location:EvidenceRecordLocation,definition:OperationDefinition):OperationReferenceUse {
  const d=location.document.declaration;
  return Object.freeze({kind:'operation-definition',sourceEditionId:location.editionId,catalogFile:location.ref.file,recordId:location.ref.recordId,documentId:d.id,sourceFile:d.file,originalFile:d.original,originalSha256:d.sha256,paragraphIds:location.record.source.paragraphIds,printedPages:location.record.source.printedPages,definition,status:'draft',outcome:'candidate-retained',evidenceSha256:sha256(JSON.stringify([location.record,location.paragraphs]))});
}

/** Draft sign definition at a contiguous compound expression; not membership or availability. */
export interface CompoundReferenceUse extends Omit<OperationReferenceUse,'kind'|'definition'> {
  readonly kind:'compound-definition';
  readonly definition:CompoundDefinition;
}
export function compoundProvenance(location:EvidenceRecordLocation,definition:CompoundDefinition):CompoundReferenceUse {
  const d=location.document.declaration;
  return Object.freeze({kind:'compound-definition',sourceEditionId:location.editionId,catalogFile:location.ref.file,recordId:location.ref.recordId,documentId:d.id,sourceFile:d.file,originalFile:d.original,originalSha256:d.sha256,paragraphIds:location.record.source.paragraphIds,printedPages:location.record.source.printedPages,definition,status:'draft',outcome:'candidate-retained',evidenceSha256:sha256(JSON.stringify([location.record,location.paragraphs]))});
}
