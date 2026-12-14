import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync,appendFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {ingestUtf8,indexDocument,selectPassage,loadSyntaxProfile,ENGINE_VERSION} from '../dist/core/index.js';
import {reviewRepository,parseReviewLines} from '../scripts/review-repository.mjs';
const cwd=fileURLToPath(new URL('../',import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function startServer(env){
  const child=spawn(process.execPath,['scripts/serve.mjs'],{cwd,env:{...process.env,...env,PORT:'0',ASTAGS_LOCAL_DISCOVERY:'0'},stdio:['ignore','pipe','pipe']});
  const url=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('Server did not start')),5000);child.stdout.on('data',d=>{output+=d;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});child.on('exit',code=>{clearTimeout(timer);reject(Error(`Server exited ${code}`));});});
  return {url,async stop(){if(child.exitCode===null&&child.signalCode===null){child.kill();await once(child,'exit');}}};
}
test('review submission validates catalogue bytes, exact coordinates, versions and privacy; restart, retry and export',{timeout:30000},async t=>{
  const root=mkdtempSync(join(tmpdir(),'astags-reviews-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const main=Buffer.from('\uFEFFGen. 1:1 λόγος\r\n'),app=Buffer.from('[Vol. I, p. 75]\r\n#1 #1 λόγος] ῥῆμα 11 ↓ 😀 ?\r\n');
  for(const [name,bytes] of [['maintext/gen.txt',main],['apparatus/gen.txt',app]]){const file=join(root,name);mkdirSync(join(file,'..'),{recursive:true});writeFileSync(file,bytes);}
  const file=join(root,'private','notes.jsonl'),env={ASTAGS_CORPUS_ROOT:root,ASTAGS_REVIEW_FILE:file};
  let server=await startServer(env);t.after(()=>server.stop());
  const headers={'X-ASTAGS-Local':'1','Content-Type':'application/json'},request=(p,init)=>fetch(new URL(p,server.url),init);
  const post=(d,h=headers,p='/api/reviews')=>request(p,{method:'POST',headers:h,body:JSON.stringify(d)});
  const profile=loadSyntaxProfile(readFileSync(join(cwd,'profiles/drafts/genesis.json'),'utf8')).profile;
  const idx=(bytes,role)=>indexDocument(ingestUtf8(bytes,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'test',rights:'synthetic'},formatting:{status:'not-provided'}}).source,profile);
  const ai=idx(app,'apparatus'),mi=idx(main,'main-text'),recordIndex=ai.records.findIndex(r=>r.kind==='passage');
  const chosen=selectPassage(mi,ai,recordIndex),doc=chosen.apparatus,start=doc.text.indexOf('11');
  const payload={requestId:randomUUID(),corpusId:'genesis-1974',revisions:{main:sha(main),app:sha(app)},recordIndex,target:{kind:'annotation',role:'apparatus',start,end:start+2,text:'11',semanticRole:'witness'},assessment:'incorrect',category:'witness',note:'A note <script>alert(1)</script>\nwith a newline',correction:'Check the witness',initials:'TK',snapshot:{engine:ENGINE_VERSION,profile:{id:profile.id,version:profile.version,semanticVersion:profile.semantics.version},references:[],syntaxStatus:'partial',semanticStatus:'partial',interpretation:{annotation:{role:'witness'},entries:[]}}};
  for(const [role,bytes] of [['main',main],['app',app]]){const r=await request(`/api/catalogue-source?id=genesis-1974&role=${role}`,{headers});assert.equal(r.headers.get('x-astags-sha256'),sha(bytes));assert.deepEqual(Buffer.from(await r.arrayBuffer()),bytes);}
  assert.equal((await request('/api/reviews',{headers})).status,405);assert.equal((await request('/api/reviews',{method:'DELETE',headers})).status,405);
  assert.equal((await post(payload,{'Content-Type':'application/json'})).status,403);
  assert.equal((await post(payload,{...headers,Origin:'https://example.com'})).status,403);
  assert.equal((await post(payload,{...headers,'Sec-Fetch-Site':'cross-site'})).status,403);
  assert.equal((await post(payload,{...headers,'Content-Type':'text/plain'})).status,415);
  assert.equal((await post(payload,headers,'/api/reviews?file=secret')).status,400);
  for(const [change,status] of [[{note:'',correction:''},400],[{assessment:'approved'},400],[{initials:'x'.repeat(25)},400],[{corpusId:'../secret'},409],[{recordIndex:99999},400],[{revisions:{...payload.revisions,app:'0'.repeat(64)}},409],[{target:{...payload.target,end:start+3}},409],[{target:{...payload.target,start:-1}},400],[{target:{...payload.target,role:'main-text'}},400],[{snapshot:{...payload.snapshot,engine:{id:'astags',version:'old'}}},409],[{target:{...payload.target,kind:'passage',semanticRole:''}},409]])assert.equal((await post({...payload,...change})).status,status,JSON.stringify(change));
  const emoji=doc.text.indexOf('😀');assert.ok(emoji>=0);
  assert.equal((await post({...payload,target:{kind:'source-span',role:'apparatus',start:emoji+1,end:emoji+2,text:'',semanticRole:''}})).status,400);
  assert.equal((await request('/api/reviews',{method:'POST',headers,body:'{'})).status,400);
  assert.equal((await post({...payload,note:'x'.repeat(1024*1024)})).status,413);
  assert.equal(existsSync(file),false);
  const r=await post(payload);assert.equal(r.status,201,await r.clone().text());const receipt=await r.json();
  assert.match(receipt.id,/^[a-f0-9-]{36}$/);assert.equal(Object.keys(receipt).length,2);
  const stored=parseReviewLines(readFileSync(file,'utf8'));assert.equal(stored.length,1);const saved=stored[0];assert.equal(saved.id,receipt.id);assert.equal(saved.target.originalStart,doc.parentSpan.start+start);assert.equal(saved.target.originalEnd,doc.parentSpan.start+start+2);assert.equal(saved.target.text,'11');assert.equal(saved.sourceContext.mainText,chosen.mainText.text);assert.equal(saved.sourceContext.apparatus,doc.text);assert.equal(saved.note,payload.note);assert.equal(saved.passage.chapter,'1');assert.equal(saved.passage.verse,'1');assert.equal(saved.passage.section,1);assert.equal(saved.triageStatus,'new');assert.match(saved.interpretationSnapshot.provenance,/not verified/);
  assert.equal((await post({...payload,note:'different'})).status,409);
  assert.equal((await request('/.astags-reviews/reviews.jsonl')).status,404);assert.equal((await request('/private/notes.jsonl')).status,404);
  await server.stop();server=await startServer(env);assert.deepEqual(await (await post(payload)).json(),receipt);assert.equal(parseReviewLines(readFileSync(file,'utf8')).length,1);
  const other=(kind,start,end)=>({...payload,requestId:randomUUID(),target:{kind,role:'apparatus',start,end,text:doc.text.slice(start,end),semanticRole:''},assessment:'correct',note:'',correction:'',initials:''});
  for(const d of [other('source-span',emoji,emoji+2),other('source-span',emoji,emoji),other('variation-unit',0,doc.text.length),other('passage',0,doc.text.length)])assert.equal((await post(d)).status,201);
  const simultaneous=other('source-span',start,start+2);const responses=await Promise.all([post(simultaneous),post(simultaneous)]);assert.ok(responses.every(r=>r.status===201));assert.deepEqual(await responses[0].json(),await responses[1].json());
  const arrow=doc.text.indexOf('↓');assert.ok(arrow>=0);
  const lexical={...other('annotation',arrow,arrow+1),target:{...other('annotation',arrow,arrow+1).target,semanticRole:'lexical'},assessment:'uncertain',note:'Check the sign interpretation',snapshot:{...payload.snapshot,interpretation:{annotation:{role:'lexical',lexicalOnly:true}}}};
  assert.equal((await post(lexical)).status,201);
  const records=parseReviewLines(readFileSync(file,'utf8'));assert.equal(records.length,7);
  assert.equal(records.at(-1).target.semanticRole,'lexical');assert.equal(records.at(-1).target.text,'↓');
  assert.equal(records.at(-1).interpretationSnapshot.interpretation.annotation.lexicalOnly,true);
  assert.deepEqual(JSON.parse(execFileSync(process.execPath,['scripts/export-reviews.mjs'],{cwd,env:{...process.env,...env},encoding:'utf8'})),records);
  assert.equal(execFileSync(process.execPath,['scripts/export-reviews.mjs','--jsonl'],{cwd,env:{...process.env,...env},encoding:'utf8'}),readFileSync(file,'utf8'));
  writeFileSync(join(root,'apparatus/gen.txt'),Buffer.concat([app,Buffer.from(' ')]));assert.equal((await post(other('passage',0,doc.text.length))).status,409);
  assert.equal(parseReviewLines(readFileSync(file,'utf8')).length,7);
});
test('repository refuses an incomplete journal instead of silently discarding data',async t=>{
  const root=mkdtempSync(join(tmpdir(),'astags-review-journal-'));t.after(()=>rmSync(root,{recursive:true,force:true}));const file=join(root,'notes.jsonl');
  await reviewRepository(file).save({requestId:randomUUID()},'test');appendFileSync(file,'{"incomplete":');const before=readFileSync(file,'utf8');await assert.rejects(reviewRepository(file).save({requestId:randomUUID()},'test'),/Incomplete review journal/);assert.equal(readFileSync(file,'utf8'),before);
});
