// Requires the private Genesis evidence collection; no substitute data or skip.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {loadEditionEvidence} from '../dist/core/index.js';
test('installed Genesis evidence loads via the real loopback endpoint with exact file provenance',{timeout:15000},async t=>{
  const dir=new URL('../reference-data/sources/genesis/',import.meta.url),read=n=>readFileSync(new URL(n,dir),'utf8');
  const manifest=read('manifest.json'),m=JSON.parse(manifest),files=Object.fromEntries([...m.sourceDocuments,...m.evidenceFiles].map(d=>[d.file,read(d.file)]));
  const child=spawn(process.execPath,['scripts/serve.mjs'],{cwd:fileURLToPath(new URL('../',import.meta.url)),env:{...process.env,PORT:'0',ASTAGS_CORPUS_ROOT:'off'},stdio:['ignore','pipe','pipe']});
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){child.kill();await once(child,'exit');}});
  const base=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('Server did not start')),4000);child.stdout.on('data',data=>{output+=data;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});child.on('error',e=>{clearTimeout(timer);reject(e);});});
  const api='/api/edition-evidence?edition=svtg-genesis-1974',headers={'X-ASTAGS-Local':'1'};
  const r=await fetch(new URL(api,base),{headers});assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(r.headers.get('cross-origin-resource-policy'),'same-origin');assert.equal(r.headers.get('access-control-allow-origin'),null);
  const received=await r.json();assert.deepEqual(received,{manifest,files});const evidence=loadEditionEvidence(received,'gott-genesis-1974');
  assert.deepEqual(evidence.counts,{documents:3,paragraphs:1048,catalogs:9,records:746});
  assert.ok(evidence.files['specifications.json'].records.some(r=>r.id==='first-corrector'));
  for(const n of ['manifest.json',...Object.keys(files)])assert.equal((await fetch(new URL('/reference-data/sources/genesis/'+n,base),{headers})).status,404);
  assert.equal((await fetch(new URL(api,base))).status,403);
  assert.equal((await fetch(new URL(api,base),{headers,method:'HEAD'})).status,200);
  assert.equal((await fetch(new URL(api,base),{headers,method:'POST'})).status,405);
});
