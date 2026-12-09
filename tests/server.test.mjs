import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync,truncateSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {request as httpRequest} from 'node:http';

test('local workbench server exposes only app, built core and draft profile; no write routes',{timeout:10000},async t=>{
  const child=spawn(process.execPath,['scripts/serve.mjs'],{cwd:fileURLToPath(new URL('../',import.meta.url)),env:{...process.env,PORT:'0',ASTAGS_CORPUS_ROOT:'off',ASTAGS_LOCAL_DISCOVERY:'0'},stdio:['ignore','pipe','pipe']});
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){child.kill();await once(child,'exit');}});
  let output='';
  const url=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Server did not start')),4000);
    child.stdout.on('data',data=>{output+=data;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});
    child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('exit',code=>{clearTimeout(timer);reject(new Error(`Server exited ${code}`));});
  });
  const request=(path,init)=>fetch(new URL(path,url),init);
  const redirect=await request('/',{redirect:'manual'});assert.equal(redirect.status,302);assert.equal(redirect.headers.get('location'),'/web/');
  const page=await request('/');assert.equal(page.status,200);const html=await page.text();assert.match(html,/Analyze apparatus/);assert.match(html,/id="welcome"/);assert.match(html,/id="about-dialog"/);assert.match(html,/rel="icon" type="image\/svg\+xml" href="\.\/assets\/astags-mark\.svg"/);assert.match(html,/id="mode-documents"/);assert.doesNotMatch(html,/id="library-folder"/);assert.match(html,/id="mode-manual"/);assert.doesNotMatch(html,/id="framing"|id="corpus-select"/);assert.match(page.headers.get('content-security-policy'),/connect-src 'self'/);
  for(const [path,type] of [['/web/app.js','text/javascript'],['/web/annotations.js','text/javascript'],['/web/presentation.js','text/javascript'],['/web/style.css','text/css'],['/web/assets/astags-mark.svg','image/svg+xml'],['/web/assets/astags-mark-mono.svg','image/svg+xml'],['/dist/core/index.js','text/javascript'],['/dist/core/parser.js','text/javascript'],['/profiles/drafts/genesis.json','application/json'],['/profiles/drafts/genesis-references.json','application/json']]){const r=await request(path);assert.equal(r.status,200,path);assert.ok(r.headers.get('content-type').startsWith(type));assert.equal(await r.text(),readFileSync(new URL(`..${path}`,import.meta.url),'utf8'));}
  for(const path of ['/web/assets/private.svg','/icons/project.png','/test-input/maintext/gen.txt','/test-input/apparatus/gen.txt','/README.md','/docs/research/SHAREPOINT_AUDIT.md','/reference-data/sources/hexml/witnesses.json','/reference-data/sources/hexml/operators.json','/reference-data/sources/genesis/manifest.json','/reference-data/sources/genesis/specifications.json','/reference-data/sources/s2s/specifications.json','/package.json','/dist/core/parser.d.ts','/web/%2e%2e/README.md','/dist/core/%2e%2e%2f%2e%2e%2fREADME.md'])assert.equal((await request(path)).status,404,path);
  assert.equal((await request('/web/app.js',{method:'POST',body:'private text'})).status,405);
  assert.equal(await (await request('/web/app.js',{method:'HEAD'})).text(),'');
  assert.equal((await request('/api/corpora',{headers:{'X-ASTAGS-Local':'1'}})).status,404);
  const disabled=await (await request('/api/catalogue',{headers:{'X-ASTAGS-Local':'1'}})).json();assert.ok(disabled.corpora.every(c=>!c.available));
  assert.equal((await request('/api/edition-evidence?edition=svtg-genesis-1974')).status,403);
  assert.equal((await request('/api/edition-evidence?edition=unknown',{headers:{'X-ASTAGS-Local':'1'}})).status,404);
});


test('corpus library pairs exact filenames, reads bytes and isolates the local read boundary',{timeout:15000},async t=>{
  const root=mkdtempSync(join(tmpdir(),'astags-library-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const put=(name,data)=>{const file=join(root,name);mkdirSync(join(file,'..'),{recursive:true});writeFileSync(file,data);};
  const main=Buffer.from('\uFEFFGen. 1:1 λόγος\r\n'),app=Buffer.from('[Vol. I, p. 75]\r\n#1 #1 λόγος] ῥῆμα 11\r\n');
  put('maintext/gen.txt',main);put('apparatus/gen.txt',app);put('maintext/missing.txt','missing');put('legacy/output_gen.xml','private');put('secret.txt','private');
  put('second/maintext/gen.txt',main);put('second/apparatus/gen.txt',app);put('second/deeper/maintext/gen.txt',main);put('second/deeper/apparatus/gen.txt',app);
  put('maintext/large.txt','a');truncateSync(join(root,'maintext/large.txt'),8*1024*1024+1);put('apparatus/large.txt',app);
  // Link attacks are checked where the OS grants symlink privileges.
  let links=false;try{symlinkSync(join(root,'secret.txt'),join(root,'maintext/link.txt'),'file');put('apparatus/link.txt',app);symlinkSync(join(root,'second'),join(root,'linked'),'junction');links=true;}catch(e){if(!['EPERM','EACCES','ENOSYS','ENOTSUP','EINVAL'].includes(e.code))throw e;}
  const child=spawn(process.execPath,['scripts/serve.mjs'],{cwd:fileURLToPath(new URL('../',import.meta.url)),env:{...process.env,PORT:'0',ASTAGS_CORPUS_ROOT:root,ASTAGS_LOCAL_DISCOVERY:'1'},stdio:['ignore','pipe','pipe']});
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){child.kill();await once(child,'exit');}});
  const url=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('Server did not start')),4000);child.stdout.on('data',data=>{output+=data;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});child.on('error',e=>{clearTimeout(timer);reject(e);});});
  const headers={'X-ASTAGS-Local':'1'},request=(p,init={})=>fetch(new URL(p,url),{...init,headers:{...headers,...init.headers}}),read=(folder,book,role)=>request('/api/corpus?'+new URLSearchParams({folder,book,role}));
  assert.equal((await fetch(new URL('/api/corpora',url))).status,403);
  for(const headers of [{Origin:'https://example.com'},{'Sec-Fetch-Site':'cross-site'}])assert.equal((await request('/api/corpora',{headers})).status,403);
  const rebound=await new Promise((resolve,reject)=>{const req=httpRequest(new URL('/api/corpora',url),{headers:{...headers,Host:'attacker.example'}},res=>{res.resume();resolve(res.statusCode);});req.on('error',reject);req.end();});assert.equal(rebound,403);
  const response=await request('/api/corpora');assert.equal(response.status,200);assert.equal(response.headers.get('access-control-allow-origin'),null);assert.equal(response.headers.get('cache-control'),'no-store');const data=await response.json();
  assert.match(data.rootLabel,/^astags-library-/);assert.deepEqual(data.folders.map(f=>f.folder),['','second']);const books=data.folders[0].books;assert.deepEqual(books.find(b=>b.stem==='gen'),{stem:'gen',main:{name:'maintext/gen.txt',size:main.length},app:{name:'apparatus/gen.txt',size:app.length}});assert.equal(books.find(b=>b.stem==='missing').app,null);
  assert.equal(books.find(b=>b.stem==='large').main.size,8*1024*1024+1);
  if(links)assert.equal(books.find(b=>b.stem==='link').main,null);
  for(const [role,expected] of [['main',main],['app',app]]){const r=await read('', 'gen', role);assert.equal(r.status,200);assert.deepEqual(Buffer.from(await r.arrayBuffer()),expected);}
  assert.deepEqual(Buffer.from(await (await read('second','gen','app')).arrayBuffer()),app);
  assert.equal((await read('','missing','main')).status,404);assert.equal((await read('','large','main')).status,413);assert.equal((await read('','output_gen','app')).status,404);
  if(links)assert.equal((await read('','link','main')).status,404);
  for(const [folder,book,role] of [['../','gen','main'],['','../secret','main'],['second/deeper','gen','main'],['','gen','../main'],['C:\\','gen','main'],['','gen:stream','main']])assert.equal((await read(folder,book,role)).status,400);
  assert.equal((await request('/api/corpus?folder=&book=gen&role=main&role=app')).status,400);
  assert.equal((await request('/api/corpora',{method:'POST'})).status,405);assert.equal((await request('/api/corpora',{method:'OPTIONS'})).status,405);
  assert.equal((await request('/test-input/maintext/gen.txt')).status,404);
  rmSync(join(root,'apparatus/gen.txt'));assert.equal((await read('','gen','main')).status,404);
});

test('fixed catalogue serves only the allowlisted compatible pair, without discovery by default',{timeout:15000},async t=>{
  const root=mkdtempSync(join(tmpdir(),'astags-catalogue-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const main=Buffer.from('\uFEFFGen. 1:1 λόγος\r\n'),app=Buffer.from('#1 #1 λόγος] ῥῆμα 11\r\n');
  const put=(name,data)=>{const file=join(root,name);mkdirSync(join(file,'..'),{recursive:true});writeFileSync(file,data);};
  put('maintext/gen.txt',main);put('apparatus/gen.txt',app);put('maintext/isa.txt',main);put('apparatus/isa.txt',app);put('private/maintext/gen.txt',main);put('private/apparatus/gen.txt',app);put('secret.txt','private');
  const child=spawn(process.execPath,['scripts/serve.mjs'],{cwd:fileURLToPath(new URL('../',import.meta.url)),env:{...process.env,PORT:'0',ASTAGS_CORPUS_ROOT:root,ASTAGS_LOCAL_DISCOVERY:'0'},stdio:['ignore','pipe','pipe']});
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){child.kill();await once(child,'exit');}});
  const url=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('Server did not start')),4000);child.stdout.on('data',data=>{output+=data;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});child.on('error',e=>{clearTimeout(timer);reject(e);});});
  const headers={'X-ASTAGS-Local':'1'},request=(p,init={})=>fetch(new URL(p,url),{...init,headers:{...headers,...init.headers}}),read=(id,role)=>request('/api/catalogue-source?'+new URLSearchParams({id,role}));
  const getCatalogue=async()=>{const r=await request('/api/catalogue');assert.equal(r.status,200);return r.json();};
  const {corpora}=await getCatalogue();assert.deepEqual(corpora.map(c=>[c.id,c.available]),[['genesis-1974',true],['isaiah',false]]);assert.equal(corpora[0].profileId,'svtg-genesis-1974-profile');assert.equal(corpora[1].sourceNames,undefined);assert.doesNotMatch(JSON.stringify(corpora),/private|astags-catalogue-|secret|folders/);
  for(const [role,expected] of [['main',main],['app',app]]){const r=await read('genesis-1974',role);assert.equal(r.status,200);assert.deepEqual(Buffer.from(await r.arrayBuffer()),expected);}
  assert.equal((await request('/api/catalogue-source?id=genesis-1974&role=main',{method:'HEAD'})).headers.get('content-length'),String(main.length));
  for(const id of ['isaiah','private','../secret','gen'])assert.equal((await read(id,'main')).status,404);
  for(const p of ['/api/catalogue?folder=private','/api/catalogue-source?id=genesis-1974&role=main&folder=private','/api/catalogue-source?id=genesis-1974&role=main&role=app','/api/catalogue-source?id=genesis-1974&id=isaiah','/api/catalogue-source?id=genesis-1974&role=../secret'])assert.equal((await request(p)).status,400,p);
  assert.equal((await request('/api/corpora')).status,404);assert.equal((await request('/api/corpus?folder=private&book=gen&role=main')).status,404);
  for(const p of ['/api/catalogue','/api/catalogue-source?id=genesis-1974&role=main']){assert.equal((await fetch(new URL(p,url))).status,403);assert.equal((await request(p,{headers:{Origin:'https://example.com'}})).status,403);assert.equal((await request(p,{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);assert.equal((await request(p,{method:'POST'})).status,405);}
  truncateSync(join(root,'apparatus/gen.txt'),8*1024*1024+1);assert.equal((await getCatalogue()).corpora[0].available,false);assert.equal((await read('genesis-1974','main')).status,413);
  rmSync(join(root,'apparatus/gen.txt'));assert.equal((await getCatalogue()).corpora[0].available,false);assert.equal((await read('genesis-1974','main')).status,404);
  try{symlinkSync(join(root,'secret.txt'),join(root,'apparatus/gen.txt'),'file');assert.equal((await getCatalogue()).corpora[0].available,false);assert.equal((await read('genesis-1974','app')).status,404);}catch(e){if(!['EPERM','EACCES','ENOSYS','ENOTSUP','EINVAL'].includes(e.code))throw e;}
});
