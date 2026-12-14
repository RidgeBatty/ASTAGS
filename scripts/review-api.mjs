import {readFile} from 'node:fs/promises';
import {readCataloguePair,sha256} from './corpus-catalogue.mjs';
import {reviewRepository} from './review-repository.mjs';
import {ingestUtf8, indexDocument, selectPassage, loadSyntaxProfile, makeSpan, ENGINE_VERSION} from '../dist/core/index.js';

export const MAX_REVIEW_BYTES=1024*1024;
const assessments=new Set(['correct','incorrect','incomplete','uncertain','observation']);
const kinds=new Set(['annotation','variation-unit','source-span','passage']);
const semanticRoles=new Set(['lemma','variant','witness','citation','operator','qualification','note','relation','notation','lexical','unsupported']);
const categories=new Set(['','lemma','reading','witness','citation','operation','source','structure','other']);
const hex=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v,keys)=>object(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const str=(v,max)=>typeof v==='string'&&v.length<=max&&v.isWellFormed();
const offset=v=>Number.isSafeInteger(v)&&v>=0;
function validate(d){
  if(!exact(d,['requestId','corpusId','revisions','recordIndex','target','assessment','category','note','correction','initials','snapshot'])||!str(d.requestId,36)||!uuid.test(d.requestId)||!str(d.corpusId,80)||!offset(d.recordIndex)||!exact(d.revisions,['main','app'])||!Object.values(d.revisions).every(v=>str(v,64)&&hex.test(v)))fail(400,'Invalid review context.');
  const t=d.target;
  if(!exact(t,['kind','role','start','end','text','semanticRole'])||!kinds.has(t.kind)||t.role!=='apparatus'||!offset(t.start)||!offset(t.end)||t.end<t.start||!str(t.text,16000)||!str(t.semanticRole,80)||(t.kind==='annotation'?(!semanticRoles.has(t.semanticRole)||t.start===t.end):t.semanticRole!==''))fail(400,'Invalid source target.');
  if(!assessments.has(d.assessment)||!categories.has(d.category)||!str(d.note,4000)||!str(d.correction,4000)||!str(d.initials,24)||(!d.note.trim()&&!d.correction.trim()&&d.assessment!=='correct'))fail(400,'Choose an assessment and add a note or proposed interpretation (unless confirming correctness).');
  const s=d.snapshot;
  if(!exact(s,['engine','profile','references','syntaxStatus','semanticStatus','interpretation'])||!exact(s.engine,['id','version'])||!exact(s.profile,['id','version','semanticVersion'])||!Object.values(s.engine).every(v=>str(v,120))||!Object.values(s.profile).every(v=>str(v,120))||!Array.isArray(s.references)||s.references.length>100||!s.references.every(r=>exact(r,['id','version'])&&Object.values(r).every(v=>str(v,120)))||!['complete','partial','failed'].includes(s.syntaxStatus)||!['complete','partial','failed','not-configured'].includes(s.semanticStatus)||!object(s.interpretation))fail(400,'Invalid interpretation snapshot.');
  // Opaque client evidence is bounded, never executed, rendered, or promoted.
  const stack=[[s.interpretation,0]];let count=0;
  while(stack.length){const [v,depth]=stack.pop();if(++count>100000||depth>60)fail(400,'Interpretation snapshot is too complex.');if(v&&typeof v==='object')for(const [k,x] of Object.entries(v)){if(!str(k,256)||['__proto__','constructor','prototype'].includes(k))fail(400,'Invalid snapshot key.');stack.push([x,depth+1]);}else if(typeof v==='string'&&!v.isWellFormed())fail(400,'Invalid snapshot text.');}
}
async function body(req){
  if(req.headers['content-type']?.split(';')[0].trim().toLowerCase()!=='application/json')fail(415,'Use application/json.');
  if(Number(req.headers['content-length'])>MAX_REVIEW_BYTES){req.resume();fail(413,'Review is too large.');}
  const chunks=[];let total=0;
  // Drain excess without retaining it; the server's request timeout also bounds slow uploads.
  for await(const chunk of req){total+=chunk.length;if(total<=MAX_REVIEW_BYTES)chunks.push(chunk);}
  if(total>MAX_REVIEW_BYTES)fail(413,'Review is too large.');
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}catch{fail(400,'Invalid review JSON.');}
}
export function reviewApi({corpusRoot,file,profileFile,authorize,loadPair=id=>readCataloguePair(corpusRoot,id),loadProfile=()=>readFile(profileFile,'utf8'),maxJournalBytes}){
  const repository=reviewRepository(file,{maxBytes:maxJournalBytes});
  return async function handle(url,req,res){
    if(url.pathname!=='/api/reviews')return false;
    const reply=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(data));return true;};
    if(req.method!=='POST'){res.setHeader('Allow','POST');return reply(405,{error:'Submission only.'});}
    if(authorize?!authorize(req):(req.headers['x-astags-local']!=='1'||(req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`)||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')))return reply(403,{error:'Same-origin review requests only.'});
    if(url.search)return reply(400,{error:'Unexpected query.'});
    try{
      const d=await body(req);validate(d);
      const pair=await loadPair(d.corpusId);if(!pair)fail(409,'Corpus unavailable. Reopen the catalogue.');
      const revisions={main:sha256(pair.main),app:sha256(pair.app)};
      if(revisions.main!==d.revisions.main||revisions.app!==d.revisions.app)fail(409,'Corpus has changed. Reopen it before reviewing.');
      const loaded=loadSyntaxProfile(await loadProfile());if(loaded.status==='failed')fail(503,'Edition profile unavailable.');
      const profile=loaded.profile;
      if(profile.id!==pair.entry.profileId||profile.edition.id!==pair.entry.editionId||profile.documentLayout?.work!==pair.entry.work)fail(503,'Edition profile unavailable.');
      if(d.snapshot.profile.id!==profile.id||d.snapshot.profile.version!==profile.version||d.snapshot.profile.semanticVersion!==(profile.semantics?.version??'')||d.snapshot.engine.id!==ENGINE_VERSION.id||d.snapshot.engine.version!==ENGINE_VERSION.version)fail(409,'Analysis version has changed. Reload the application.');
      const index=(bytes,role)=>{const r=ingestUtf8(bytes,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'catalogue',rights:'unknown'},formatting:{status:'not-provided'}});if(r.status!=='complete')fail(409,'Corpus cannot be decoded.');return indexDocument(r.source,profile);};
      let chosen;try{chosen=selectPassage(index(pair.main,'main-text'),index(pair.app,'apparatus'),d.recordIndex);}catch(e){if(e.status)throw e;fail(400,'Invalid passage record.');}
      const doc=chosen.apparatus,p=doc.parentSpan,t=d.target;
      try{makeSpan(doc,t.start,t.end);}catch{fail(400,'Invalid source coordinates.');}
      if(doc.text.slice(t.start,t.end)!==t.text||(t.kind==='passage'&&(t.start!==0||t.end!==doc.text.length)))fail(409,'Selected source no longer matches.');
      const r=chosen.record;
      const saved=await repository.save({requestId:d.requestId,corpusId:d.corpusId,revisions,edition:profile.edition,passage:{work:pair.entry.work,chapter:r.chapter,verse:r.verse,section:r.section,page:r.page??null,association:r.association,recordIndex:d.recordIndex,apparatusExcerpt:{start:p.start,end:p.end},mainExcerpt:{start:chosen.mainText.parentSpan.start,end:chosen.mainText.parentSpan.end}},sourceContext:{mainText:chosen.mainText.text,apparatus:doc.text},target:{...t,originalStart:p.start+t.start,originalEnd:p.start+t.end,coordinateUnit:'UTF-16, zero-based half-open'},assessment:d.assessment,category:d.category,note:d.note,correction:d.correction,initials:d.initials,interpretationSnapshot:{provenance:'client-reported; source anchor verified by server; semantic assertions not verified',...d.snapshot}},sha256(JSON.stringify(d)));
      return reply(201,{id:saved.id,submittedAt:saved.submittedAt});
    }catch(e){return reply(e.status??503,{error:e.status?e.message:'Review could not be saved. Please try again.'});}
  };
}
