// Exercise the real submission API with payloads captured from the offline DOM.
// This is invoked by workbench.browser.py with a private temporary journal.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseReviewLines} from '../scripts/review-repository.mjs';
const cwd=fileURLToPath(new URL('../',import.meta.url));
const data=JSON.parse(readFileSync(0,'utf8'));
assert.ok(Array.isArray(data)&&data.length>=4);
const dir=mkdtempSync(join(tmpdir(),'astags-browser-review-')),file=join(dir,'reviews.jsonl');
const child=spawn(process.execPath,['scripts/serve.mjs'],{cwd,env:{...process.env,PORT:'0',ASTAGS_CORPUS_ROOT:join(cwd,'test-input'),ASTAGS_REVIEW_FILE:file,ASTAGS_LOCAL_DISCOVERY:'0'},stdio:['ignore','pipe','inherit']});
try{
  const url=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('Server did not start')),5000);child.stdout.on('data',d=>{output+=d;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('exit',code=>{clearTimeout(timer);reject(Error(`Server exited ${code}`));});});
  const receipts=[];
  for(const payload of data){const response=await fetch(new URL('/api/reviews',url),{method:'POST',headers:{'X-ASTAGS-Local':'1','Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});assert.equal(response.status,201,await response.clone().text());receipts.push(await response.json());}
  const records=parseReviewLines(readFileSync(file,'utf8'));assert.equal(records.length,new Set(data.map(d=>d.requestId)).size);
  for(const [i,payload] of data.entries()){const record=records.find(r=>r.requestId===payload.requestId);assert.equal(record.id,receipts[i].id);assert.equal(record.sourceContext.apparatus.slice(record.target.start,record.target.end),payload.target.text);assert.deepEqual(record.interpretationSnapshot.interpretation,payload.snapshot.interpretation);}
  console.log('PASS: actual browser review payloads accepted, persisted and deduplicated by the HTTP API');
}finally{
  if(child.exitCode===null&&child.signalCode===null){child.kill();await once(child,'exit');}
  rmSync(dir,{recursive:true,force:true});
}
