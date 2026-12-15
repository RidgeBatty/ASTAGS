// A release operator supplies an external, authorized content directory. Never
// fall back to the repository's private corpus/evidence. Pin every served byte.
import {lstat,realpath,open} from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {sha256,readCataloguePair} from './corpus-catalogue.mjs';
import {loadEvidenceManifest,loadEditionEvidence,loadSyntaxProfile,loadReferenceDataset,readReferenceDeclarations,createEvidenceRegistry,bindEditionEvidence,bindStructuralRoles,bindAvailabilityEvidence,ingestUtf8,indexDocument,selectPassage} from '../dist/core/index.js';
export const profilePaths=['profiles/drafts/genesis.json','profiles/drafts/genesis-references.json','profiles/drafts/genesis-structural-roles.json'];
export const availabilityPath='profiles/drafts/genesis-availability.json';
const corpusPaths=['test-input/maintext/gen.txt','test-input/apparatus/gen.txt'];
const evidenceDir='reference-data/sources/genesis/';
const evidenceManifest=evidenceDir+'manifest.json';
const approvalName='hosted-approval.json';
const decode=bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes);
export function hostedOrigin(value){
  const u=new URL(value);if(u.protocol!=='https:'||u.origin!==value||u.username||u.password||u.hostname==='localhost'||u.hostname==='127.0.0.1')throw Error('Use an exact HTTPS origin (no path or trailing slash).');return u;
}
export function inside(parent,child){const r=path.relative(parent,child);return r===''||(!r.startsWith('..'+path.sep)&&r!=='..'&&!path.isAbsolute(r));}
export async function canonicalDirectory(dir){const p=path.resolve(dir);if(await realpath(p)!==p||!(await lstat(p)).isDirectory())throw Error('Use a regular, non-linked directory.');return p;}
export async function readRegular(root,name,max){
  const file=path.join(root,name);if(!inside(root,file)||await realpath(file)!==file||!(await lstat(file)).isFile())throw Error(`Invalid release file: ${name}`);
  const h=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));try{const s=await h.stat();if(!s.isFile()||s.size>max)throw Error(`Invalid release file size: ${name}`);const bytes=Buffer.alloc(s.size+1);let n=0;while(n<bytes.length){const r=await h.read(bytes,n,bytes.length-n,n);if(!r.bytesRead)break;n+=r.bytesRead;}if(n!==s.size)throw Error(`Release file changed: ${name}`);return bytes.subarray(0,n);}finally{await h.close();}
}
async function collect(root,expected){
  const bytes=new Map();let total=0;
  async function get(name,max=2*1024*1024){const b=await readRegular(root,name,max);if(expected&&expected[name]!==sha256(b))throw Error(`Approval hash mismatch: ${name}`);total+=b.length;if(total>24*1024*1024)throw Error('Approved content exceeds 24 MiB.');bytes.set(name,b);return b;}
  for(const name of profilePaths)await get(name);
  // Old approvals remain valid, but an optional extent file is never served
  // unless explicitly included in the hash-pinned approval.
  if(expected?Object.hasOwn(expected,availabilityPath):await lstat(path.join(root,availabilityPath)).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e;}))await get(availabilityPath);
  for(const name of corpusPaths)await get(name,8*1024*1024);
  const manifest=decode(await get(evidenceManifest)),decl=loadEvidenceManifest(manifest,'gott-genesis-1974'),files=Object.create(null);
  for(const {file} of [...decl.sourceDocuments,...decl.evidenceFiles])files[file]=decode(await get(evidenceDir+file));
  if(expected&&(Object.keys(expected).length!==bytes.size||Object.keys(expected).some(k=>!bytes.has(k))))throw Error('Approval file list differs from the exact release content.');
  const bundle={manifest,files};const evidence=createEvidenceRegistry(loadEditionEvidence(bundle,'gott-genesis-1974'));
  const profileText=decode(bytes.get(profilePaths[0])),loaded=loadSyntaxProfile(profileText);
  if(loaded.status==='failed'||loaded.profile.id!=='svtg-genesis-1974-profile'||loaded.profile.edition.id!=='svtg-genesis-1974'||loaded.profile.documentLayout?.work!=='Genesis')throw Error('Invalid hosted Genesis profile.');
  const profile=loaded.profile;
  const references=[loadReferenceDataset(decode(bytes.get(profilePaths[1])),profile.edition,readReferenceDeclarations(profile.references??[]))];
  if(profile.evidenceBindings!==undefined)bindEditionEvidence(profile,references,evidence);
  bindStructuralRoles(JSON.parse(decode(bytes.get(profilePaths[2]))),profile);
  if(bytes.has(availabilityPath))bindAvailabilityEvidence(JSON.parse(decode(bytes.get(availabilityPath))),references[0],evidence,Object.fromEntries(Object.keys(files).map(file=>[file,sha256(bytes.get(evidenceDir+file))])));
  const pair=await readCataloguePair(path.join(root,'test-input'),'genesis-1974');
  if(!pair||!pair.main.equals(bytes.get(corpusPaths[0]))||!pair.app.equals(bytes.get(corpusPaths[1])))throw Error('Approved corpus unavailable or changed during startup.');
  const index=(data,role)=>{const r=ingestUtf8(data,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'hosted-content',rights:'unknown'},formatting:{status:'not-provided'}});if(r.status!=='complete')throw Error('Approved corpus is not valid UTF-8.');const indexed=indexDocument(r.source,profile);if(indexed.diagnostics.some(d=>d.severity==='error'))throw Error('Approved corpus has document errors.');return indexed;};
  const main=index(pair.main,'main-text'),app=index(pair.app,'apparatus');
  let selectable=false;for(let i=0;i<app.records.length;i++){try{selectPassage(main,app,i);selectable=true;break;}catch{}}
  if(!selectable)throw Error('Approved corpus contains no compatible single-verse passages.');
  return {bytes,pair,profileText,bundle};
}
export async function createApproval(root,origin,authorization){
  hostedOrigin(origin);if(typeof authorization!=='string'||!authorization.trim()||authorization.length>500)throw Error('Provide the authorization reference (not a secret).');
  const {bytes}=await collect(root);return {version:1,origin,authorization,files:Object.fromEntries([...bytes].map(([k,v])=>[k,sha256(v)]))};
}
export async function loadApprovedContent(root,origin){
  const approval=JSON.parse(decode(await readRegular(root,approvalName,64*1024)));
  if(approval?.version!==1||approval.origin!==origin||typeof approval.authorization!=='string'||!approval.authorization.trim()||!approval.files||typeof approval.files!=='object'||Array.isArray(approval.files)||!Object.values(approval.files).every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)))throw Error('Invalid or missing content approval for this HTTPS origin.');
  return collect(root,approval.files);
}
