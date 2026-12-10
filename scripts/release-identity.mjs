// RBM writes this file before candidate preparation. Read it from the real
// application release ONCE, never via the movable current link per request.
import path from 'node:path';
import {readRegular} from './hosted-content.mjs';
export async function releaseIdentity(root,{required=false,expectedId}={}){
  let bytes;
  try{bytes=await readRegular(root,'.rbm-release.json',4096);}catch(error){if(error.code==='ENOENT'&&!required&&!expectedId)return null;throw error;}
  const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(value?.schemaVersion!==1||typeof value.releaseId!=='string'||!/^rbm-[A-Za-z0-9_-]{1,120}$/.test(value.releaseId)||typeof value.sourceRevision!=='string'||!(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value.sourceRevision)||(/^rbm-baseline-[a-f0-9]{12}$/.test(value.releaseId)&&value.sourceRevision===value.releaseId)))throw Error('Invalid RBM release identity.');
  const revision=(await readRegular(root,'.rbm-revision',256)).toString('utf8').trim();
  if(revision!==value.sourceRevision|| (required&&(path.basename(root)!==value.releaseId||path.basename(path.dirname(root))!=='releases'))||(expectedId&&expectedId!==value.releaseId))throw Error('RBM release identity does not match the candidate.');
  return value.releaseId;
}
