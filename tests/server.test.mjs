import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';

test('local workbench server exposes only app, built core and draft profile; no write routes',{timeout:10000},async t=>{
  const child=spawn(process.execPath,['scripts/serve.mjs'],{cwd:fileURLToPath(new URL('../',import.meta.url)),env:{...process.env,PORT:'0'},stdio:['ignore','pipe','pipe']});
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){child.kill();await once(child,'exit');}});
  let output='';
  const url=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Server did not start')),4000);
    child.stdout.on('data',data=>{output+=data;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});
    child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('exit',code=>{clearTimeout(timer);reject(new Error(`Server exited ${code}`));});
  });
  const request=(path,init)=>fetch(new URL(path,url),init);
  const redirect=await request('/',{redirect:'manual'});assert.equal(redirect.status,302);assert.equal(redirect.headers.get('location'),'/web/');
  const page=await request('/');assert.equal(page.status,200);const html=await page.text();assert.match(html,/Parse apparatus/);assert.match(html,/id="mode-documents"/);assert.match(html,/id="mode-manual"/);assert.doesNotMatch(html,/id="framing"|id="corpus-select"/);assert.match(page.headers.get('content-security-policy'),/connect-src 'self'/);
  for(const [path,type] of [['/web/app.js','text/javascript'],['/web/style.css','text/css'],['/dist/core/index.js','text/javascript'],['/dist/core/parser.js','text/javascript'],['/profiles/drafts/genesis.json','application/json'],['/profiles/drafts/genesis-references.json','application/json']]){const r=await request(path);assert.equal(r.status,200,path);assert.ok(r.headers.get('content-type').startsWith(type));assert.equal(await r.text(),readFileSync(new URL(`..${path}`,import.meta.url),'utf8'));}
  for(const path of ['/test-input/maintext/gen.txt','/test-input/apparatus/gen.txt','/README.md','/docs/research/SHAREPOINT_AUDIT.md','/reference-data/sources/hexml/witnesses.json','/reference-data/sources/hexml/operators.json','/package.json','/dist/core/parser.d.ts','/web/%2e%2e/README.md','/dist/core/%2e%2e%2f%2e%2e%2fREADME.md'])assert.equal((await request(path)).status,404,path);
  assert.equal((await request('/web/app.js',{method:'POST',body:'private text'})).status,405);
  assert.equal(await (await request('/web/app.js',{method:'HEAD'})).text(),'');
});
