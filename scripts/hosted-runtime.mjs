// Shared startup/pre-activation validation. No listener or storage mutation.
import {lstat,realpath,access} from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {canonicalDirectory,hostedOrigin,inside,loadApprovedContent,profilePaths,availabilityPath,readRegular} from './hosted-content.mjs';
import {assertExternalConfig} from './hosted-config.mjs';
import {releaseIdentity} from './release-identity.mjs';
import {HOSTED_REVIEW_MAX_BYTES,decodeReviewJournal,parseReviewLines} from './review-repository.mjs';
export async function prepareHosted(rootPath,config,{expectedId}={}){
  const root=await canonicalDirectory(rootPath);
  const {env}=config;
  const origin=hostedOrigin(env.ASTAGS_HOSTED_ORIGIN);
  if(!env.ASTAGS_HOSTED_CONTENT||!env.ASTAGS_REVIEW_FILE)throw Error('Hosted mode requires explicit approved content and private review paths.');
  const contentRoot=await canonicalDirectory(env.ASTAGS_HOSTED_CONTENT);
  if(inside(root,contentRoot)||inside(contentRoot,root))throw Error('Approved content must be outside the source tree.');
  const journal=path.resolve(env.ASTAGS_REVIEW_FILE),journalDir=await canonicalDirectory(path.dirname(journal));
  if(inside(root,journalDir)||inside(journalDir,root)||inside(contentRoot,journalDir)||inside(journalDir,contentRoot))throw Error('Review storage must be separate from source and approved content.');
  assertExternalConfig(root,config,contentRoot,journal);
  if(config.rbm){
    const shared=await canonicalDirectory(path.join(root,'..','..','shared'));
    if(config.file!==path.join(shared,'astags.env')||!inside(shared,contentRoot)||!inside(shared,journalDir)||journalDir===shared||contentRoot===shared)throw Error('RBM production configuration, approved content and private reviews must use the shared directory.');
  }
  await access(journalDir,constants.R_OK|constants.W_OK|constants.X_OK);
  const dirStat=await lstat(journalDir);if(process.platform!=='win32'&&(dirStat.mode&0o077))throw Error('Review directory must be private (chmod 700).');
  let journalStat;
  try{journalStat=await lstat(journal);}catch(e){if(e.code!=='ENOENT')throw e;}
  if(journalStat){
    if(!journalStat.isFile()||await realpath(journal)!==journal||(process.platform!=='win32'&&(journalStat.mode&0o077)))throw Error('Review journal must be a private regular file (chmod 600).');
    await access(journal,constants.R_OK|constants.W_OK);
    // Never activate a candidate against a journal known to reject submissions.
    // An active writer may briefly change the file; a failed check is safe to retry.
    if(journalStat.size>=HOSTED_REVIEW_MAX_BYTES)throw Error('Review journal capacity reached; archive or migrate it before activation.');
    try{parseReviewLines(decodeReviewJournal(await readRegular(journalDir,path.basename(journal),HOSTED_REVIEW_MAX_BYTES-1)));}
    catch{throw Error('Review journal could not be validated. Check integrity and retry with the writer stopped if necessary.');}
  }
  const port=Number(env.PORT??8766);if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid PORT');
  const content=await loadApprovedContent(contentRoot,origin.origin);
  const assets=new Map();
  const staticNames=['web/index.html','web/app.js','web/annotations.js','web/presentation.js','web/style.css','web/assets/astags-mark.svg','web/assets/astags-mark-mono.svg'];
  const coreNames='advanced-operations alignment-review alignment availability-reconciliation availability-review compound-evidence contextual-alignment diagnostic-export document-index edition-evidence evidence-bindings evidence-provenance evidence-registry grammar-profile index ingestion interchange interpretation lexical-profile ordinal-alignment parser profile reconstruction-scopes reference-resolution run semantic-profile semantic source-context source-reconstruction source structural-roles tokenizer witness-sets workbench'.split(' ');
  for(const name of [...staticNames,...coreNames.map(n=>`dist/core/${n}.js`)])assets.set('/'+name,await readRegular(root,name,4*1024*1024));
  assets.set('/web/',Buffer.from(assets.get('/web/index.html').toString('utf8').replace('<body>','<body data-hosted="true">')));assets.set('/web/index.html',assets.get('/web/'));
  for(const name of [...profilePaths,...(content.bytes.has(availabilityPath)?[availabilityPath]:[])])assets.set('/'+name,content.bytes.get(name));
  const releaseId=await releaseIdentity(root,{required:config.rbm,expectedId});
  return {root,origin,port,content,journal,assets,releaseId};
}
