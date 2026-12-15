// Uses private edition evidence solely in an isolated test directory. No external traffic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,mkdirSync,cpSync,writeFileSync,readFileSync,rmSync,existsSync,truncateSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {request as httpRequest} from 'node:http';
import {createApproval,profilePaths,availabilityPath,loadApprovedContent} from '../scripts/hosted-content.mjs';
import {loadSyntaxProfile,ingestUtf8,indexDocument,selectPassage,ENGINE_VERSION} from '../dist/core/index.js';
const cwd=fileURLToPath(new URL('../',import.meta.url)),origin='https://astags.example.org',sha=b=>createHash('sha256').update(b).digest('hex');
const write=(file,bytes)=>{mkdirSync(dirname(file),{recursive:true});writeFileSync(file,bytes);};
async function startServer(env){
  const child=spawn(process.execPath,['scripts/serve-hosted.mjs'],{cwd,env,stdio:['ignore','pipe','pipe']});
  const url=await new Promise((resolve,reject)=>{let output='',err='';const timer=setTimeout(()=>{child.kill();reject(Error('Hosted server did not start'));},10000);child.stderr.on('data',d=>err+=d);child.stdout.on('data',d=>{output+=d;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('exit',code=>{clearTimeout(timer);reject(Error(`Hosted server exited ${code}: ${err}`));});});
  return {url,async stop(){if(child.exitCode===null&&child.signalCode===null){child.kill();await once(child,'exit');}}};
}
function request(base,p,headers={},method='GET',body){return new Promise((resolve,reject)=>{const req=httpRequest(new URL(p,base),{method,headers},res=>{const chunks=[];res.on('data',d=>chunks.push(d));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,bytes:Buffer.concat(chunks),json(){return JSON.parse(this.bytes.toString());}}));});req.on('error',reject);req.end(body);});}
test('hosted mode fails closed, serves only approved immutable content, validates same-origin review submission and limits abuse',{timeout:45000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'astags-hosted-')),content=join(dir,'content'),privateDir=join(dir,'private'),file=join(privateDir,'reviews.jsonl');t.after(()=>rmSync(dir,{recursive:true,force:true}));mkdirSync(privateDir,{mode:0o700});
  const main=Buffer.from('Gen. 1:1 λόγος\n'),app=Buffer.from('[Vol. I, p. 75]\n#1 #1 λόγος] ῥῆμα 11 😀 ?\n');
  write(join(content,'test-input/maintext/gen.txt'),main);write(join(content,'test-input/apparatus/gen.txt'),app);
  for(const p of profilePaths)write(join(content,p),readFileSync(join(cwd,p)));
  cpSync(join(cwd,'reference-data/sources/genesis'),join(content,'reference-data/sources/genesis'),{recursive:true});
  write(join(content,'secret.txt'),'never exposed');
  const env={...process.env,PORT:'0',ASTAGS_HOSTED_ORIGIN:origin,ASTAGS_HOSTED_CONTENT:content,ASTAGS_REVIEW_FILE:file,ASTAGS_LOCAL_DISCOVERY:'1',ASTAGS_CORPUS_ROOT:join(cwd,'test-input')};
  const fails=(overrides={})=>{const p=spawnSync(process.execPath,['scripts/serve-hosted.mjs'],{cwd,env:{...env,...overrides},encoding:'utf8',timeout:10000});assert.notEqual(p.status,0,p.stdout);assert.equal(p.error,undefined,p.error?.message);};
  fails();fails({ASTAGS_HOSTED_CONTENT:''});fails({ASTAGS_HOSTED_ORIGIN:'http://astags.example.org'});
  const approval=await createApproval(content,origin,'isolated integration fixture; not publication approval'),approvalFile=join(content,'hosted-approval.json');write(approvalFile,JSON.stringify(approval));
  const extentBytes=readFileSync(join(cwd,availabilityPath));write(join(content,availabilityPath),extentBytes);
  // Old approval does not authorize the newly staged file.
  assert.equal((await loadApprovedContent(content,origin)).bytes.has(availabilityPath),false);
  const extentApproval=await createApproval(content,origin,'isolated integration fixture including extent evidence');
  assert.equal(extentApproval.files[availabilityPath],sha(extentBytes));
  write(approvalFile,JSON.stringify(extentApproval));
  assert.ok((await loadApprovedContent(content,origin)).bytes.get(availabilityPath).equals(extentBytes));
  const invalidExtent=JSON.parse(extentBytes);invalidExtent.sourceSnapshots[Object.keys(invalidExtent.sourceSnapshots)[0]]='0'.repeat(64);
  write(join(content,availabilityPath),JSON.stringify(invalidExtent));
  await assert.rejects(createApproval(content,origin,'invalid extent fixture'),/snapshot/);
  fails();write(join(content,availabilityPath),extentBytes);write(approvalFile,JSON.stringify(approval));
  fails({ASTAGS_HOSTED_ORIGIN:'https://other.example.org'});
  const appPath=join(content,'test-input/apparatus/gen.txt');write(appPath,Buffer.concat([app,Buffer.from(' ')]));fails();write(appPath,app);
  const altered={...approval,files:{...approval.files,'secret.txt':sha(Buffer.from('never exposed'))}};write(approvalFile,JSON.stringify(altered));fails();write(approvalFile,JSON.stringify(approval));
  // A damaged or over-capacity journal must not pass startup acceptance.
  for(const bytes of [Buffer.from('{"unfinished":'),Buffer.from([0xff,0x0a])]){
    writeFileSync(file,bytes,{mode:0o600});fails();assert.deepEqual(readFileSync(file),bytes);rmSync(file);
  }
  writeFileSync(file,'',{mode:0o600});truncateSync(file,64*1024*1024);fails();rmSync(file);
  write(approvalFile,JSON.stringify(extentApproval));
  const server=await startServer(env);t.after(()=>server.stop());
  const proxy={Host:'astags.example.org','X-Forwarded-Proto':'https','X-Real-IP':'192.0.2.1'},api={...proxy,'X-ASTAGS-Request':'1'},postHeaders={...api,Origin:origin,'Content-Type':'application/json'};
  const get=(p,h=proxy,method='GET')=>request(server.url,p,h,method),post=(payload,h=postHeaders,p='/api/reviews')=>request(server.url,p,h,'POST',JSON.stringify(payload));
  assert.equal((await get('/',{})).status,403);assert.equal((await get('/',{...proxy,Host:'bad.example'})).status,403);assert.equal((await get('/',{...proxy,'X-Forwarded-Proto':'http'})).status,403);assert.equal((await get('/',{...proxy,'X-Real-IP':'a,b'})).status,403);
  const health=await get('/api/health');assert.equal(health.status,200);assert.deepEqual(health.json(),{status:'ok',application:'astags',mode:'hosted',releaseId:null});assert.equal(health.headers['cache-control'],'no-store');assert.equal((await get('/api/health',{},'GET')).status,403);assert.equal((await get('/api/health',proxy,'HEAD')).bytes.length,0);
  assert.equal((await get('/')).headers.location,'/web/');const page=await get('/web/');assert.equal(page.status,200);assert.match(page.bytes.toString(),/data-hosted="true"/);assert.match(page.headers['content-security-policy'],/frame-ancestors 'none'/);assert.ok(page.headers['strict-transport-security']);assert.equal(page.headers['access-control-allow-origin'],undefined);
  for(const p of ['/web/app.js','/web/style.css','/web/assets/astags-mark.svg','/dist/core/index.js',...[...profilePaths,availabilityPath].map(x=>'/'+x)]){assert.equal((await get(p)).status,200,p);assert.equal((await get(p,proxy,'HEAD')).bytes.length,0);}
  assert.deepEqual((await get('/'+availabilityPath)).bytes,extentBytes);
  // Crawl the actual served browser module graph, not the repository glob or offline mock.
  const seen=new Set(),pending=['/web/app.js'];
  while(pending.length){const p=pending.pop();if(seen.has(p))continue;seen.add(p);const response=await get(p);assert.equal(response.status,200,p);assert.match(response.headers['content-type'],/^text\/javascript/);
    for(const match of response.bytes.toString('utf8').matchAll(/(?:\bfrom\s*|\bimport\s*)['"](\.{1,2}\/[^'"]+\.js)['"]/g))pending.push(new URL(match[1],origin+p).pathname);
  }
  assert.ok(seen.size>25);assert.ok(seen.has('/web/presentation.js'));assert.ok(seen.has('/dist/core/index.js'));
  // Cold-start browser module requests plus document, styles, icons, profiles and APIs fit the proxy burst budget.
  assert.ok(seen.size+12<=80);console.log(`Hosted browser module graph: ${seen.size} reachable JavaScript modules`);
  for(const p of ['/README.md','/secret.txt','/hosted-approval.json','/test-input/maintext/gen.txt','/reference-data/sources/genesis/manifest.json','/benchmark-results/gen-diagnostics.json','/dist/core/parser.d.ts','/dist/core/secret.js','/private/reviews.jsonl','/api/corpora','/api/corpus?folder=','/web/%2e%2e/README.md'])assert.equal((await get(p,api)).status,404,p);
  assert.equal((await get('/web/app.js',proxy,'POST')).status,405);assert.equal((await get('/api/catalogue',proxy)).status,403);assert.equal((await get('/api/catalogue',{...api,Origin:'https://bad.example'})).status,403);
  assert.ok((await get('/api/catalogue',api)).json().corpora[0].available);
  assert.equal((await get('/api/catalogue?root=x',api)).status,400);
  const route='/api/catalogue-source?id=genesis-1974&role=app';assert.deepEqual((await get(route,api)).bytes,app);
  assert.equal((await get(route+'&role=main',api)).status,400);assert.equal((await get('/api/catalogue-source?id=../secret&role=app',api)).status,400);
  const ev=await get('/api/edition-evidence?edition=svtg-genesis-1974',api);assert.equal(ev.status,200);assert.ok(ev.json().files['introduction-1.json']);
  // Disk edits after startup cannot replace the approved in-memory bytes or review anchors.
  write(appPath,'changed after startup');assert.deepEqual((await get(route,api)).bytes,app);
  const profile=loadSyntaxProfile(readFileSync(join(cwd,profilePaths[0]),'utf8')).profile;
  const idx=(bytes,role)=>indexDocument(ingestUtf8(bytes,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'test',rights:'synthetic'},formatting:{status:'not-provided'}}).source,profile);
  const ai=idx(app,'apparatus'),mi=idx(main,'main-text'),recordIndex=ai.records.findIndex(r=>r.kind==='passage');const doc=selectPassage(mi,ai,recordIndex).apparatus,start=doc.text.indexOf('11');
  const payload={requestId:randomUUID(),corpusId:'genesis-1974',revisions:{main:sha(main),app:sha(app)},recordIndex,target:{kind:'annotation',role:'apparatus',start,end:start+2,text:'11',semanticRole:'witness'},assessment:'incorrect',category:'witness',note:'<script>not executable</script>',correction:'',initials:'',snapshot:{engine:ENGINE_VERSION,profile:{id:profile.id,version:profile.version,semanticVersion:profile.semantics.version},references:[],syntaxStatus:'partial',semanticStatus:'partial',interpretation:{}}};
  assert.equal((await get('/api/reviews',api)).status,405);assert.equal((await post(payload,api)).status,403);assert.equal((await post(payload,{...postHeaders,Origin:'https://bad.example'})).status,403);assert.equal((await post(payload,{...postHeaders,'Sec-Fetch-Site':'cross-site'})).status,403);assert.equal(existsSync(file),false);
  const success=await post(payload);assert.equal(success.status,201,success.bytes.toString());assert.deepEqual((await post(payload)).json(),success.json());
  assert.equal((await post({...payload,requestId:randomUUID(),revisions:{...payload.revisions,app:'0'.repeat(64)}})).status,409);
  assert.equal((await post({...payload,requestId:randomUUID(),note:'x'.repeat(1024*1024)})).status,413);
  assert.equal((await post(payload,postHeaders,'/api/reviews?file=x')).status,400);
  assert.equal((await post(payload)).status,201);const limited=await post(payload);assert.equal(limited.status,429);assert.equal(limited.headers['retry-after'],'60');
  // Different proxy client can still submit; a duplicate remains deduplicated.
  assert.equal((await post(payload,{...postHeaders,'X-Real-IP':'192.0.2.2'})).status,201);assert.equal(readFileSync(file,'utf8').trim().split('\n').length,1);
  await server.stop();write(appPath,app);const restarted=await startServer(env);t.after(()=>restarted.stop());assert.deepEqual((await request(restarted.url,'/api/reviews',postHeaders,'POST',JSON.stringify(payload))).json(),success.json());
});
