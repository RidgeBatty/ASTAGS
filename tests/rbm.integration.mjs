// Rehearse the documented RBM local atomic layout with the actual production
// include list, two real Node listeners, and an isolated synthetic corpus.
// This does not require RBM, PM2, SSH, nginx or a live server.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,mkdirSync,cpSync,writeFileSync,readFileSync,rmSync,existsSync,symlinkSync,renameSync,realpathSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {createServer} from 'node:net';
import {createRequire} from 'node:module';
import {request} from 'node:http';
import {createApproval,profilePaths} from '../scripts/hosted-content.mjs';
import {loadSyntaxProfile,ingestUtf8,indexDocument,selectPassage,ENGINE_VERSION} from '../dist/core/index.js';
const root=fileURLToPath(new URL('../',import.meta.url)),origin='https://astags.example.org';
const write=(file,bytes,mode=0o644)=>{mkdirSync(dirname(file),{recursive:true});writeFileSync(file,bytes,{mode});};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function freePort(){const s=createServer();s.listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p;}
function http(port,p,headers={},method='GET',body){return new Promise((resolve,reject)=>{const req=request({hostname:'127.0.0.1',port,path:p,headers,method},res=>{const chunks=[];res.on('data',d=>chunks.push(d));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString('utf8')}));});req.on('error',reject);req.end(body);});}
async function start(current,config){
  const child=spawn(process.execPath,[join(current,'scripts/serve-hosted.mjs'),'--config',config,'--rbm'],{cwd:current,env:{...process.env,PORT:'1',ASTAGS_HOSTED_ORIGIN:'https://stale.example.org',RBM_RELEASE_ID:'stale-inherited-id'},stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject)=>{let output='',err='';const timer=setTimeout(()=>{child.kill();reject(Error('Hosted candidate did not start'));},15000);child.stderr.on('data',d=>err+=d);child.stdout.on('data',d=>{output+=d;if(output.includes('ASTAGS hosted backend:')){clearTimeout(timer);resolve();}});child.once('error',e=>{clearTimeout(timer);reject(e);});child.once('exit',code=>{clearTimeout(timer);reject(Error(`Hosted candidate exited ${code}: ${err}`));});});
  return {async stop(){if(child.exitCode===null&&child.signalCode===null){child.kill('SIGTERM');await once(child,'exit');}}};
}
const proxy={Host:'astags.example.org','X-Forwarded-Proto':'https','X-Real-IP':'192.0.2.1'};
const postHeaders={...proxy,'X-ASTAGS-Request':'1',Origin:origin,'Content-Type':'application/json'};
test('RBM atomic candidate validation and pinned running identity; rollback retains reviews',{timeout:90000},async t=>{
  const project=realpathSync(mkdtempSync(join(tmpdir(),'astags-rbm-'))),current=join(project,'current'),shared=join(project,'shared'),content=join(shared,'approved-content'),privateDir=join(shared,'reviews'),journal=join(privateDir,'reviews.jsonl'),config=join(shared,'astags.env');
  const a=join(project,'releases','rbm-baseline-a1b2c3d4e5f6'),b=join(project,'releases','rbm-next-1234');
  let server;
  t.after(async()=>{await server?.stop();rmSync(project,{recursive:true,force:true});});
  mkdirSync(privateDir,{recursive:true,mode:0o700});
  const main=Buffer.from('Gen. 1:1 λόγος\n'),app=Buffer.from('[Vol. I, p. 75]\n#1 #1 λόγος] ῥῆμα 11 😀 ?\n');
  write(join(content,'test-input/maintext/gen.txt'),main);write(join(content,'test-input/apparatus/gen.txt'),app);
  for(const p of profilePaths)write(join(content,p),readFileSync(join(root,p)));
  cpSync(join(root,'reference-data/sources/genesis'),join(content,'reference-data/sources/genesis'),{recursive:true});
  const approval=await createApproval(content,origin,'isolated synthetic fixture; not publication approval');write(join(content,'hosted-approval.json'),JSON.stringify(approval));
  const port=await freePort();const configText=`NODE_ENV=production\nPORT=${port}\nASTAGS_HOSTED_ORIGIN=${origin}\nASTAGS_HOSTED_CONTENT="${content}"\nASTAGS_REVIEW_FILE="${journal}"\n`;write(config,configText,0o600);
  const includes=readFileSync(join(root,'deploy/rbm-includes.txt'),'utf8').trim().split(/\r?\n/);
  for(const dest of [a,b]){
    mkdirSync(dest,{recursive:true});for(const item of includes)cpSync(join(root,item),join(dest,item),{recursive:true});
    // Build the selected source in isolation using the installed compiler.
    // The test requires no network package installation.
    let compiler;try{compiler=createRequire(import.meta.url).resolve('typescript/bin/tsc');}catch{}
    const built=compiler?spawnSync(process.execPath,[compiler,'-p','tsconfig.json'],{cwd:dest,encoding:'utf8',timeout:30000}):spawnSync('tsc',['-p','tsconfig.json'],{cwd:dest,encoding:'utf8',timeout:30000,shell:process.platform==='win32'});
    assert.equal(built.status,0,`${built.error??''} ${built.stdout??''} ${built.stderr??''}`);
    for(const forbidden of ['test-input','reference-data','profiles','tests','benchmark','benchmark-results','docs','node_modules','astags.env','reviews.jsonl'])assert.equal(existsSync(join(dest,forbidden)),false,forbidden);
    const id=basename(dest),revision=dest===a?id:'a'.repeat(64);write(join(dest,'.rbm-revision'),revision+'\n');write(join(dest,'.rbm-release.json'),JSON.stringify({schemaVersion:1,releaseId:id,sourceRevision:revision}));
  }
  const switchTo=dest=>{const temp=join(project,'current-next');symlinkSync(dest,temp,process.platform==='win32'?'junction':'dir');if(process.platform==='win32'&&existsSync(current))rmSync(current,{recursive:true});renameSync(temp,current);};
  const validate=(dest,expected=basename(dest),args=['--config',config,'--rbm'])=>spawnSync(process.execPath,[join(dest,'scripts/validate-hosted.mjs'),...args],{cwd:dest,env:{...process.env,RBM_RELEASE_ID:expected,PORT:'1'},encoding:'utf8',timeout:15000});
  const ok=dest=>{const p=validate(dest);assert.equal(p.status,0,p.stderr);assert.match(p.stdout,/candidate validated/);};
  const bad=(dest,expected,args)=>{const p=validate(dest,expected,args);assert.notEqual(p.status,0,p.stdout);assert.equal(p.error,undefined);};
  switchTo(a);ok(a);ok(b);assert.equal(realpathSync(current),a);assert.equal(existsSync(journal),false);
  bad(b,'rbm-other');bad(b,basename(b),['--rbm']);
  const metadata=join(b,'.rbm-release.json'),metadataText=readFileSync(metadata);write(metadata,'{}');bad(b);write(metadata,metadataText);
  const revision=join(b,'.rbm-revision'),revisionText=readFileSync(revision);write(revision,'b'.repeat(64));bad(b);write(revision,revisionText);
  const asset=join(b,'web/style.css'),assetText=readFileSync(asset);rmSync(asset);bad(b);write(asset,assetText);
  const entry=join(b,'scripts/serve-hosted.mjs'),entryText=readFileSync(entry);write(entry,'const = ;');bad(b);write(entry,entryText);
  write(config,configText+'UNKNOWN=bad\n');bad(b);write(config,configText);
  if(process.platform!=='win32'){chmodSync(config,0o644);bad(b);chmodSync(config,0o600);}
  write(join(content,'test-input/apparatus/gen.txt'),'changed');bad(b);write(join(content,'test-input/apparatus/gen.txt'),app);ok(b);
  // Read the real ecosystem configuration using the same stable path RBM passes
  // to PM2. The actual PM2 daemon is outside this rehearsal.
  const ecosystem=()=>{const p=spawnSync(process.execPath,['-e',`console.log(JSON.stringify(require(${JSON.stringify(join(current,'ecosystem.config.cjs'))}).apps[0]))`],{cwd:current,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout);};
  const first=ecosystem();assert.equal(first.cwd,current);assert.equal(first.instances,1);assert.equal(first.exec_mode,'fork');assert.equal(first.env.PORT,String(port));assert.deepEqual(first.args,['--config',config,'--rbm']);
  server=await start(current,config);
  const health=async id=>{const response=await http(port,'/api/health',proxy);assert.equal(response.status,200,response.body);assert.deepEqual(JSON.parse(response.body),{status:'ok',application:'astags',mode:'hosted',releaseId:id});assert.equal(response.headers['cache-control'],'no-store');};
  await health(basename(a));assert.equal((await http(port,'/api/health')).status,403);assert.equal((await http(port,'/api/health?x=1',proxy)).status,404);assert.equal((await http(port,'/api/health',proxy,'POST')).status,405);assert.equal((await http(port,'/.rbm-release.json',proxy)).status,404);
  const profile=loadSyntaxProfile(readFileSync(join(content,profilePaths[0]),'utf8')).profile;
  const idx=(bytes,role)=>indexDocument(ingestUtf8(bytes,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'test',rights:'synthetic'},formatting:{status:'not-provided'}}).source,profile);
  const ai=idx(app,'apparatus'),mi=idx(main,'main-text'),recordIndex=ai.records.findIndex(r=>r.kind==='passage');const doc=selectPassage(mi,ai,recordIndex).apparatus,startOffset=doc.text.indexOf('11');
  const payload={requestId:randomUUID(),corpusId:'genesis-1974',revisions:{main:sha(main),app:sha(app)},recordIndex,target:{kind:'annotation',role:'apparatus',start:startOffset,end:startOffset+2,text:'11',semanticRole:'witness'},assessment:'incorrect',category:'witness',note:'Synthetic test note',correction:'',initials:'',snapshot:{engine:ENGINE_VERSION,profile:{id:profile.id,version:profile.version,semanticVersion:profile.semantics.version},references:[],syntaxStatus:'partial',semanticStatus:'partial',interpretation:{}}};
  const submit=()=>http(port,'/api/reviews',postHeaders,'POST',JSON.stringify(payload));const saved=await submit();assert.equal(saved.status,201,saved.body);const persisted=readFileSync(journal);
  // Inactive candidate validation rejects damage, leaves current untouched and does not repair shared data.
  const damaged=Buffer.concat([persisted,Buffer.from('{"unfinished":')]);writeFileSync(journal,damaged);bad(b);assert.deepEqual(readFileSync(journal),damaged);assert.equal(realpathSync(current),a);writeFileSync(journal,persisted);ok(b);
  // Switching current while the old process runs must NOT report the new id.
  switchTo(b);await health(basename(a));assert.deepEqual(ecosystem(),first);await server.stop();server=await start(current,config);await health(basename(b));assert.deepEqual(JSON.parse((await submit()).body),JSON.parse(saved.body));assert.deepEqual(readFileSync(journal),persisted);
  // Roll back the symlink and restart. Shared data is not part of rollback.
  switchTo(a);await health(basename(b));await server.stop();server=await start(current,config);await health(basename(a));assert.deepEqual(JSON.parse((await submit()).body),JSON.parse(saved.body));assert.deepEqual(readFileSync(journal),persisted);
});
