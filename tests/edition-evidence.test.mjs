import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtempSync,writeFileSync,rmSync,symlinkSync,truncateSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadEvidenceManifest,loadEditionEvidence} from '../dist/core/index.js';
import {editionEvidence} from '../scripts/edition-evidence.mjs';

// Contrasting synthetic edition; no private data needed by the standard suite.
const edition='synthetic-other', sha='a'.repeat(64), encode=JSON.stringify;
function fixture(){
  const manifest={formatVersion:'1',edition:{id:edition},authority:'synthetic',rights:'synthetic',runtimeEnabled:false,reviewStatus:'draft',sourceDocuments:[{id:'doc',file:'source.json',original:'other.rtf',sha256:sha,paragraphCount:1}],evidenceFiles:[{file:'terms.json',recordCount:1}]};
  const doc={id:'doc',sourceFile:'other.rtf',archive:'fixture',archiveMember:'other.rtf',sha256:sha,sizeBytes:10,extraction:{},paragraphs:[{id:'p1',printedPage:null,kind:'paragraph',text:'𐀀β',runs:[{text:'𐀀',style:[]},{text:'β',style:['superscript']}]}]};
  const catalog={formatVersion:'1',edition,status:'draft-source-evidence',runtimeEnabled:false,description:'synthetic',records:[{id:'other-hand',notations:['β'],meaning:'Different notation',source:{documentId:'doc',paragraphIds:['p1'],printedPages:[null]},formsInDefinition:[{notation:'β',observedTypography:['superscript'],startCodePoint:1,endCodePointExclusive:2}],extra:{preserved:true}}]};
  return {manifest:encode(manifest),files:{'source.json':encode(doc),'terms.json':encode(catalog)}};
}
function change(bundle,file,fn){const v=JSON.parse(file?bundle.files[file]:bundle.manifest);fn(v);if(file)bundle.files[file]=encode(v);else bundle.manifest=encode(v);return bundle;}
test('edition evidence loads whole collection, preserves arbitrary draft data and source Unicode, and is immutable',()=>{
  const input=fixture(),collection=loadEditionEvidence(input,edition);
  assert.deepEqual(collection.counts,{documents:1,paragraphs:1,catalogs:1,records:1});
  assert.deepEqual(collection.files['terms.json'],JSON.parse(input.files['terms.json']));
  assert.equal(collection.files['source.json'].paragraphs[0].text,'𐀀β');
  assert.equal(collection.manifest.runtimeEnabled,false);
  assert.throws(()=>{collection.files['terms.json'].records[0].meaning='changed';},TypeError);
  const changed=change(fixture(),'terms.json',c=>c.records[0].meaning='New draft definition');
  assert.equal(loadEditionEvidence(changed,edition).files['terms.json'].records[0].meaning,'New draft definition');
  assert.equal(collection.files['terms.json'].records[0].meaning,'Different notation');
});
test('manifest validation rejects incompatible editions, activation, unsafe names, duplicate declarations and malformed JSON',()=>{
  assert.throws(()=>loadEvidenceManifest(fixture().manifest,'wrong'),/edition mismatch/);
  for(const [mutate,match] of [
    [m=>m.runtimeEnabled=true,/draft source evidence/], [m=>m.formatVersion='2',/version/],
    [m=>m.sourceDocuments[0].file='../secret.json',/filename/], [m=>m.sourceDocuments[0].file='manifest.json',/filename/],
    [m=>m.evidenceFiles[0].file='source.json',/duplicate declared/], [m=>m.sourceDocuments.push(m.sourceDocuments[0]),/duplicate source document/],
    [m=>m.sourceDocuments[0].sha256='invalid',/checksum/], [m=>m.evidenceFiles[0].recordCount=-1,/catalog count/]
  ])assert.throws(()=>loadEvidenceManifest(change(fixture(),null,mutate).manifest,edition),match);
  assert.throws(()=>loadEvidenceManifest('{',edition),/malformed JSON/);
  assert.throws(()=>loadEvidenceManifest(fixture().manifest.replace('"formatVersion":"1"','"formatVersion":"1","formatVersion":"1"'),edition),/duplicate JSON key/);
});
test('collection rejection is atomic for missing/extra files, broken links, duplicate IDs, formatting and wrong status',()=>{
  let input=fixture();delete input.files['terms.json'];assert.throws(()=>loadEditionEvidence(input,edition),/files differ/);
  input=fixture();input.files['extra.json']='{}';assert.throws(()=>loadEditionEvidence(input,edition),/files differ/);
  input=fixture();input.files['terms.json']='{"records":[],"records":[]}';assert.throws(()=>loadEditionEvidence(input,edition),/duplicate JSON key/);
  for(const [file,mutate,match] of [
    ['source.json',d=>d.sha256='b'.repeat(64),/checksum/], ['source.json',d=>d.paragraphs[0].runs[0].text='a',/reproduce text/],
    ['source.json',d=>d.paragraphs[0].runs[0].style=['unknown'],/run style/], ['source.json',d=>d.paragraphs=[],/paragraph count/],
    ['terms.json',d=>d.edition='other',/edition or status/], ['terms.json',d=>d.runtimeEnabled=true,/edition or status/],
    ['terms.json',d=>d.records=[],/record count/], ['terms.json',d=>d.records[0].source.documentId='missing',/unknown source document/],
    ['terms.json',d=>d.records[0].source.paragraphIds=['missing'],/unknown source paragraph/], ['terms.json',d=>d.records[0].source.printedPages=[1],/source page mismatch/],
    ['terms.json',d=>d.records[0].formsInDefinition[0].startCodePoint=0,/notation span mismatch/], ['terms.json',d=>d.records[0].meaning=42,/meaning/]
  ])assert.throws(()=>loadEditionEvidence(change(fixture(),file,mutate),edition),match);
  input=change(fixture(),null,m=>m.evidenceFiles[0].recordCount=2);change(input,'terms.json',d=>d.records.push(d.records[0]));assert.throws(()=>loadEditionEvidence(input,edition),/duplicate record ID/);
  input=change(fixture(),null,m=>m.sourceDocuments[0].paragraphCount=2);change(input,'source.json',d=>d.paragraphs.push(d.paragraphs[0]));assert.throws(()=>loadEditionEvidence(input,edition),/duplicate paragraph ID/);
});
test('restricted local evidence handler only serves validated whole configured collections',{timeout:10000},async t=>{
  const root=mkdtempSync(join(tmpdir(),'astags-evidence-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const input=fixture(),put=(n,data)=>writeFileSync(join(root,n),data);put('manifest.json',input.manifest);for(const [n,data] of Object.entries(input.files))put(n,data);put('unlisted.json','private');
  const handler=editionEvidence(new Map([['configured',{sourceEdition:edition,directory:root}]]));
  const server=createServer(async(req,res)=>{if(!await handler(new URL(req.url,'http://127.0.0.1'),req,res))res.writeHead(404).end();});
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}`,api='/api/edition-evidence?edition=configured',headers={'X-ASTAGS-Local':'1'};
  const get=(p=api,extra={})=>fetch(base+p,{headers:{...headers,...extra}});
  assert.equal((await fetch(base+api)).status,403);
  assert.equal((await get(api,{Origin:'https://example.test'})).status,403);
  assert.equal((await get(api,{'Sec-Fetch-Site':'cross-site'})).status,403);
  assert.equal((await get('/api/edition-evidence?edition=unknown')).status,404);
  assert.equal((await get(api+'&file=unlisted.json')).status,400);
  assert.equal((await get(api+'&edition=configured')).status,400);
  assert.equal((await get('/unlisted.json')).status,404);
  const response=await get();assert.equal(response.status,200);assert.equal(response.headers.get('access-control-allow-origin'),null);assert.deepEqual(await response.json(),input);
  put('terms.json','{}');assert.equal((await get()).status,422);rmSync(join(root,'terms.json'));assert.equal((await get()).status,404);
  let linked=false;try{symlinkSync(join(root,'unlisted.json'),join(root,'terms.json'),'file');linked=true;}catch(e){if(!['EPERM','EACCES','ENOSYS','ENOTSUP','EINVAL'].includes(e.code))throw e;}
  if(linked){assert.equal((await get()).status,422);rmSync(join(root,'terms.json'));}
  put('terms.json',input.files['terms.json']);truncateSync(join(root,'terms.json'),2*1024*1024+1);assert.equal((await get()).status,422);
  put('terms.json',input.files['terms.json']);put('manifest.json',change(fixture(),null,m=>m.evidenceFiles[0].file='../secret.json').manifest);assert.equal((await get()).status,422);
  put('manifest.json',input.manifest);assert.equal((await get()).status,200);
});
