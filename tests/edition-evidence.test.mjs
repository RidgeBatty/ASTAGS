import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {mkdtempSync,writeFileSync,rmSync,symlinkSync,truncateSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadEvidenceManifest,loadEditionEvidence,createEvidenceRegistry,bindEditionEvidence,loadSyntaxProfile,ingestText,runSemanticWorkbench,createInterchange,diagnosticExport,validateInterchange} from '../dist/core/index.js';
import {editionEvidence} from '../scripts/edition-evidence.mjs';
import {collectAnnotations,referenceSource} from '../web/annotations.js';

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

// The registry is generic, exact and edition-local; overlapping labels are not identities.
function registryFixture(){
  const input=fixture();
  change(input,null,m=>{
    m.sourceDocuments.push({...m.sourceDocuments[0],id:'second-doc',file:'second.json',original:'second.rtf',paragraphCount:2});
    m.evidenceFiles.push({file:'other-terms.json',recordCount:2});
  });
  const second=JSON.parse(input.files['source.json']);
  second.id='second-doc';second.sourceFile='second.rtf';second.archiveMember='second.rtf';
  second.paragraphs=[{id:'p1',printedPage:9,kind:'paragraph',text:'Second',runs:[{text:'Second',style:[]}]},
    {id:'p2',printedPage:8,kind:'paragraph',text:'First',runs:[{text:'First',style:['italic']}]}];
  input.files['second.json']=encode(second);
  change(input,'terms.json',c=>{c.records[0].notation='β';c.records[0].writtenLabels=['β','alias'];});
  const other=JSON.parse(input.files['terms.json']);
  other.records=[{id:'another',writtenLabel:'β',notations:['β','Β'],source:{documentId:'second-doc',paragraphIds:['p2','p1'],printedPages:[8,9]}},
    {id:'__proto__',notation:'constructor',source:{documentId:'second-doc',paragraphIds:['p1'],printedPages:[9]}}];
  input.files['other-terms.json']=encode(other);
  return input;
}
test('registry resolves exact catalog/record and document/paragraph pairs, preserving source order and metadata',()=>{
  const collection=loadEditionEvidence(registryFixture(),edition),registry=createEvidenceRegistry(collection);
  const ref={file:'other-terms.json',recordId:'another'},location=registry.getRecord(ref);
  assert.equal(registry.editionId,edition);assert.equal(registry.collection,collection);
  assert.deepEqual(location.ref,ref);assert.equal(location.editionId,edition);
  assert.equal(location.record,collection.files[ref.file].records[0]);
  assert.equal(location.document.declaration.file,'second.json');assert.equal(location.document.declaration.original,'second.rtf');
  assert.equal(location.document.declaration.sha256,sha);assert.equal(location.document.archive,'fixture');assert.equal(location.document.archiveMember,'second.rtf');
  assert.deepEqual(location.paragraphs.map(p=>p.id),['p2','p1']);
  assert.deepEqual(location.paragraphs.map(p=>p.printedPage),[8,9]);
  assert.equal(location.paragraphs[0],registry.getParagraph('second-doc','p2').paragraph);
  assert.equal(registry.getParagraph('doc','p1').paragraph.text,'𐀀β');
  assert.equal(registry.getParagraph('second-doc','p1').paragraph.text,'Second');
  assert.equal(registry.getRecord(ref),location);
  for(const missing of [{file:'terms.json',recordId:'another'},{file:'source.json',recordId:'p1'},{file:'../other-terms.json',recordId:'another'},{file:'other-terms.json',recordId:'Another'},{file:'other-terms.json',recordId:'β'},{file:'__proto__',recordId:'another'}])assert.equal(registry.getRecord(missing),undefined);
  assert.equal(registry.getParagraph('doc','p2'),undefined);assert.equal(registry.getParagraph('unknown','p1'),undefined);
  assert.equal(registry.getRecord({file:'other-terms.json',recordId:'__proto__'}).record.id,'__proto__');
});
test('notation index retains all candidates in manifest order, deduplicates aliases within records, never infers or normalizes',()=>{
  const registry=createEvidenceRegistry(loadEditionEvidence(registryFixture(),edition));
  const ids=(label,file)=>registry.findByNotation(label,file).map(x=>x.record.id);
  assert.deepEqual(ids('β'),['other-hand','another']);assert.deepEqual(ids('β','other-terms.json'),['another']);
  assert.deepEqual(ids('Β'),['another']);assert.deepEqual(ids('alias'),['other-hand']);
  assert.deepEqual(ids('constructor'),['__proto__']);assert.deepEqual(ids(' β'),[]);assert.deepEqual(ids('other-hand'),[]);
  assert.deepEqual(ids('Different notation'),[]);assert.deepEqual(ids('β','source.json'),[]);
  assert.equal(registry.findByNotation('β')[0],registry.getRecord({file:'terms.json',recordId:'other-hand'}));
  assert.deepEqual(createEvidenceRegistry(loadEditionEvidence(registryFixture(),edition)).findByNotation('β'),registry.findByNotation('β'));
});
test('registry and all returned data are immutable; reloading changed JSON cannot mutate an older edition session',()=>{
  const input=registryFixture(),registry=createEvidenceRegistry(loadEditionEvidence(input,edition));
  const ref={file:'terms.json',recordId:'other-hand'},location=registry.getRecord(ref),matches=registry.findByNotation('β');
  for(const value of [registry,location,location.ref,location.document,location.document.declaration,location.record,location.record.source,location.record.source.paragraphIds,location.paragraphs,location.paragraphs[0],location.paragraphs[0].runs,location.paragraphs[0].runs[1].style,matches,registry.findByNotation('β','terms.json'),registry.findByNotation('missing'),registry.getParagraph('doc','p1')])assert.ok(Object.isFrozen(value));
  assert.throws(()=>matches.pop(),TypeError);assert.throws(()=>location.record.meaning='changed',TypeError);
  change(input,'terms.json',c=>{const r=c.records[0];r.meaning='New draft definition';r.notation='χ';r.notations=['χ'];r.writtenLabels=[];});
  const next=createEvidenceRegistry(loadEditionEvidence(input,edition));
  assert.equal(next.getRecord(ref).record.meaning,'New draft definition');assert.equal(location.record.meaning,'Different notation');
  assert.deepEqual(next.findByNotation('β').map(x=>x.record.id),['another']);assert.equal(next.findByNotation('χ')[0].record.id,'other-hand');
  assert.equal(matches.length,2);assert.equal(next.collection.manifest.runtimeEnabled,false);
});

function bindingFixture(){
  const names=['entry','lemma','reading','variant','witness','qual','note','cite','author','volume','page','op','rest'];
  const profile={id:'synthetic-bindings',version:'1',edition:{id:'other-operational',version:'1'},status:'synthetic',normalization:{unicode:'none'},lexicalRules:[{id:'letter',tokenKind:'word',match:{kind:'literal',value:'β'}}],grammar:{start:'entry',rules:names.map(name=>({name,alternatives:[[{kind:'token',tokenKind:'word',ruleId:'letter'}]]}))},references:[{id:'synthetic-refs',version:'1'}],semantics:{version:'1',sections:[1],lemmaRule:'lemma',readingRule:'reading',variantRule:'variant',witnessRules:['witness'],qualificationRule:'qual',noteRule:'note',wordRuleIds:['letter'],gapRuleIds:[],qualificationMeanings:[{notation:'β',meaning:'different-state',source:'synthetic',status:'synthetic'}],noteMeanings:[{notation:'β',meanings:['one','two'],source:'synthetic'}],defaultOperation:{meaning:'substitution',source:'synthetic'},operations:[{rule:'op',meaning:'addition',source:'synthetic'}],remainder:{rule:'rest',source:'synthetic',status:'draft'},citation:{rule:'cite',authorRule:'author',volumeRule:'volume',pageRule:'page',rangeUnits:[]}}};
  const ref={file:'terms.json',recordId:'other-hand',recordKind:null},dataset=profile.references[0];
  const targets=[{kind:'qualification',notation:'β',meaning:'different-state'},{kind:'note',notation:'β',meaning:'one'},{kind:'note',notation:'β',meaning:'two'},{kind:'operation',rule:'op',notation:'β',meaning:'addition'},{kind:'remainder',rule:'rest',notation:'β'},{kind:'reference',dataset,siglum:'β',witnessKind:'patristic-source',localId:'other-author'},{kind:'work',dataset,authorSiglum:'β',authorId:'other-author',workId:'other-work'}];
  profile.evidenceBindings={version:'1',status:'draft',sourceEditionId:edition,entries:targets.map(target=>({target,references:[ref]}))};
  const id=(kind,localId)=>({edition:profile.edition,kind,localId});const refs={...dataset,edition:profile.edition,assertions:[{siglum:'β',witness:{kind:'patristic-source',id:id('patristic-source','other-author')},source:'synthetic',status:'draft',scope:{kind:'unknown'}}],works:[{author:id('patristic-source','other-author'),work:id('bibliographic-work','other-work'),title:'Synthetic work',source:'synthetic',status:'draft',scope:{kind:'unknown'}}]};
  return {profile,refs,targets};
}
function bindFixture(p,refs,bundle=fixture()){
  const parsed=loadSyntaxProfile(JSON.stringify(p));assert.equal(parsed.status,'complete');
  return bindEditionEvidence(parsed.profile,refs,createEvidenceRegistry(loadEditionEvidence(bundle,edition)));
}
test('declarative evidence bindings are edition-local, exact, immutable, and data-driven',()=>{
  const {profile,refs,targets}=bindingFixture(),first=bindFixture(profile,[refs]);
  assert.equal(first.entries.length,7);assert.equal(first.editionId,'other-operational');
  for(const target of targets){const result=first.get(target);assert.ok(result);assert.equal(result.records[0].record.meaning,'Different notation');}
  assert.equal(first.get({...targets[0],meaning:'not-bound'}),undefined);
  assert.throws(()=>{first.entries[0].target.meaning='changed'},TypeError);assert.throws(()=>first.entries[0].records.push(null),TypeError);
  const changed=change(fixture(),'terms.json',c=>c.records[0].meaning='New definition from JSON');
  const second=bindFixture(profile,[refs],changed);assert.equal(second.get(targets[0]).records[0].record.meaning,'New definition from JSON');assert.equal(first.get(targets[0]).records[0].record.meaning,'Different notation');
  const no=structuredClone(profile);delete no.evidenceBindings;assert.equal(bindFixture(no,[refs]),undefined);
});
test('binding configuration rejects stale targets, mismatched source records, duplicate links and editions atomically',()=>{
  for(const [mutate,match] of [
    [p=>p.evidenceBindings.sourceEditionId='wrong',/source edition mismatch/],
    [p=>p.evidenceBindings.status='reviewed',/invalid declaration/],
    [p=>p.evidenceBindings.entries[0].target.meaning='wrong',/qualification target/],
    [p=>p.evidenceBindings.entries[1].target.meaning='wrong',/note target/],
    [p=>p.evidenceBindings.entries[3].target.notation='wrong',/operation target/],
    [p=>p.evidenceBindings.entries[4].target.rule='wrong',/remainder target/],
    [p=>p.evidenceBindings.entries[5].target.localId='wrong',/reference assertion/],
    [p=>p.evidenceBindings.entries[6].target.workId='wrong',/author\/work assertion/],
    [p=>p.evidenceBindings.entries[0].references[0].recordId='absent',/missing record/],
    [p=>p.evidenceBindings.entries[0].references[0].recordKind='wrong',/incompatible record/],
    [p=>p.evidenceBindings.entries.push(p.evidenceBindings.entries[0]),/duplicate target/],
    [p=>p.evidenceBindings.entries[0].references.push(p.evidenceBindings.entries[0].references[0]),/duplicate record/],
    [p=>p.evidenceBindings.entries[0].references[0].file='../terms.json',/missing record/],
  ]){const {profile,refs}=bindingFixture();mutate(profile);assert.throws(()=>bindFixture(profile,[refs]),match);}
  const {profile,refs}=bindingFixture();assert.throws(()=>bindFixture(profile,[]),/missing or duplicate operational dataset/);
  assert.throws(()=>bindFixture(profile,[refs,refs]),/missing or duplicate operational dataset/);
  const dup=structuredClone(refs);dup.assertions.push(dup.assertions[0]);assert.throws(()=>bindFixture(profile,[dup]),/nonunique reference assertion/);
  const other=change(fixture(),'terms.json',c=>{c.records[0].notations=['Β'];delete c.records[0].formsInDefinition;});assert.throws(()=>bindFixture(profile,[refs],other),/incompatible record kind or written label/);
});

// Actual semantic consumption in a contrasting edition: all terminals and the
// complete grammar are synthetic, not a derivative of Genesis witness notation.
function consumingFixture(){
  const {profile,refs}=bindingFixture(),rule=(name)=>({kind:'rule',name}),token={kind:'token',tokenKind:'word',ruleId:'letter'};
  for(const [name,alternatives] of [['entry',[[rule('lemma'),rule('reading')]]],['reading',[[rule('variant'),rule('witness')]]],['witness',[[token,rule('qual')]]]])profile.grammar.rules.find(r=>r.name===name).alternatives=alternatives;
  // Retain only the qualification binding for this independent semantic test.
  profile.evidenceBindings.entries=[{...profile.evidenceBindings.entries[0],consume:'qualification-definition'}];
  refs.assertions=[{siglum:'β',witness:{kind:'manuscript',id:{edition:profile.edition,kind:'manuscript',localId:'other-ms'}},source:'synthetic',status:'synthetic',scope:{kind:'edition-wide'}}];
  refs.works=[];
  const bundle=change(fixture(),'terms.json',c=>c.records[0].appliesTo=['manuscript']);
  const parsed=loadSyntaxProfile(JSON.stringify(profile));assert.equal(parsed.status,'complete');
  return {profile:parsed.profile,refs:[refs],bundle};
}
function consumingRun(profile,refs,bindings){
  const source=(text,role)=>ingestText(text,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
  return runSemanticWorkbench(source('β','main-text'),source('ββββ','apparatus'),profile,refs,undefined,undefined,1,undefined,undefined,undefined,bindings);
}
const meaningOf=r=>r.semantics.entries[0].readings[0].attestations[0].qualifications[0].meaning;
test('parser consumes bound JSON definition and applicability, without promoting draft evidence',()=>{
  const {profile,refs,bundle}=consumingFixture(),first=bindFixture(profile,refs,bundle);
  assert.ok(Object.isFrozen(first.entries[0].qualificationDefinition));assert.ok(Object.isFrozen(first.entries[0].qualificationDefinition.appliesTo));
  const base=consumingRun(profile,refs),run=consumingRun(profile,refs,first);
  assert.equal(base.semantics.qualificationEvidence,'profile-only');assert.equal(meaningOf(base).state,'resolved');
  assert.equal(run.semantics.qualificationEvidence,'bound');const m=meaningOf(run);
  assert.equal(m.state,'unresolved');assert.equal(m.candidates[0].value,'different-state');assert.match(m.candidates[0].evidence[0].description,/Different notation.*terms.json#other-hand.*other.rtf/);
  assert.deepEqual(run.syntax,base.syntax);assert.deepEqual(run.semantics.entries[0].lemma,base.semantics.entries[0].lemma);
  change(bundle,'terms.json',c=>c.records[0].meaning='Changed only in reference JSON');
  const changed=bindFixture(profile,refs,bundle),changedRun=consumingRun(profile,refs,changed);
  assert.match(meaningOf(changedRun).candidates[0].evidence[0].description,/Changed only in reference JSON/);assert.deepEqual(meaningOf(consumingRun(profile,refs,first)),m);
  change(bundle,'terms.json',c=>c.records[0].appliesTo=['printed-edition']);
  const wrongKind=consumingRun(profile,refs,bindFixture(profile,refs,bundle));assert.deepEqual(meaningOf(wrongKind).candidates,[]);assert.match(meaningOf(wrongKind).reason,/does not apply.*printed-edition/);
  const unknown=structuredClone(refs);unknown[0].assertions=[];const unknownRun=consumingRun(profile,unknown,bindFixture(profile,unknown,bundle));assert.equal(meaningOf(unknownRun).candidates.length,1);assert.match(meaningOf(unknownRun).reason,/requires established witness identity/);
  const mixed=structuredClone(refs);mixed[0].assertions.push({...mixed[0].assertions[0],witness:{kind:'printed-edition',id:{edition:profile.edition,kind:'printed-edition',localId:'other-ed'}}});
  const mixedRun=consumingRun(profile,mixed,bindFixture(profile,mixed,bundle));assert.equal(meaningOf(mixedRun).state,'unresolved');assert.equal(meaningOf(mixedRun).candidates.length,1);
  const context={mode:'api',section:1};assert.equal(createInterchange(run,profile,refs,context,first).status,'valid');
  assert.equal(createInterchange(run,profile,refs,context).status,'invalid');assert.equal(createInterchange(run,profile,refs,context,changed).status,'invalid');
  assert.equal(JSON.parse(diagnosticExport(run,profile,refs,context)).run.semantics.qualificationEvidence,'bound');
  const tampered=structuredClone(run);meaningOf(tampered).candidates[0].evidence[0].description='invented';assert.equal(createInterchange(tampered,profile,refs,context,first).status,'invalid');
});
test('operational consumption rejects malformed fields, unsupported targets and stale snapshots',()=>{
  const {profile,refs,bundle}=consumingFixture();
  for(const value of [undefined,[],['unknown'],['manuscript','manuscript'],42]){
    const invalid=change(structuredClone(bundle),'terms.json',c=>c.records[0].appliesTo=value);
    assert.throws(()=>bindFixture(profile,refs,invalid),/qualification definition or applicability|record 1: appliesTo/);
  }
  assert.throws(()=>bindFixture(profile,refs,change(structuredClone(bundle),'terms.json',c=>delete c.records[0].meaning)),/qualification definition or applicability|record 1: appliesTo/);
  const invalid=structuredClone(profile);invalid.evidenceBindings.entries[0].consume='guess';assert.throws(()=>bindFixture(invalid,refs,bundle),/invalid entry/);
  const note=structuredClone(profile);note.evidenceBindings.entries[0].target={kind:'note',notation:'β',meaning:'one'};assert.throws(()=>bindFixture(note,refs,bundle),/requires one qualification record/);
  const bindings=bindFixture(profile,refs,bundle),stale=structuredClone(profile);stale.semantics.qualificationMeanings[0].meaning='changed';
  assert.equal(consumingRun(stale,refs,bindings).semantics.status,'failed');
  const staleRefs=structuredClone(refs);staleRefs[0].assertions[0].source='changed';assert.equal(consumingRun(profile,staleRefs,bindings).semantics.status,'failed');
  const support=structuredClone(profile);delete support.evidenceBindings.entries[0].consume;assert.deepEqual(meaningOf(consumingRun(support,refs,bindFixture(support,refs,bundle))),meaningOf(consumingRun(support,refs)));
});

const qualificationOf=r=>r.semantics.entries[0].readings[0].attestations[0].qualifications[0];
const exportedQualification=d=>d.entries[0].readings[0].attestations[0].qualifications[0];
test('actual-use provenance records consumed and withheld definitions, independently hashes source snapshots, and survives both exports',()=>{
  const {profile,refs,bundle}=consumingFixture(),context={mode:'api',section:1};
  const first=bindFixture(profile,refs,bundle),run=consumingRun(profile,refs,first),q=qualificationOf(run),u=q.referenceUse;
  const location=first.entries[0].records[0];
  const expectedHash=createHash('sha256').update(JSON.stringify([location.record,location.paragraphs]),'utf8').digest('hex');
  assert.deepEqual(u,{kind:'qualification-definition',sourceEditionId:edition,catalogFile:'terms.json',recordId:'other-hand',documentId:'doc',sourceFile:'source.json',originalFile:'other.rtf',originalSha256:sha,paragraphIds:['p1'],printedPages:[null],definition:{meaning:'Different notation',appliesTo:['manuscript']},status:'draft',outcome:'candidate-retained',evidenceSha256:expectedHash});
  assert.equal(qualificationOf(consumingRun(profile,refs)).referenceUse,undefined);
  const support=structuredClone(profile);delete support.evidenceBindings.entries[0].consume;
  assert.equal(qualificationOf(consumingRun(support,refs,bindFixture(support,refs,bundle))).referenceUse,undefined);
  const e=createInterchange(run,profile,refs,context,first);assert.equal(e.status,'valid');assert.equal(e.document.version,'0.12');assert.deepEqual(exportedQualification(e.document).referenceUse,u);
  assert.deepEqual(qualificationOf(JSON.parse(diagnosticExport(run,profile,refs,context)).run).referenceUse,u);
  assert.equal(createInterchange(run,profile,refs,context,first).json,e.json);
  // Editing only original paragraph typography must change the snapshot, even if the
  // consumed fields and original RTF checksum metadata are unchanged.
  const changed=change(structuredClone(bundle),'source.json',d=>d.paragraphs[0].runs[0].style=['italic']);
  const later=bindFixture(profile,refs,changed),laterRun=consumingRun(profile,refs,later);
  assert.deepEqual(meaningOf(laterRun),q.meaning);assert.notEqual(qualificationOf(laterRun).referenceUse.evidenceSha256,u.evidenceSha256);
  assert.equal(createInterchange(run,profile,refs,context,later).status,'invalid');
  assert.equal(qualificationOf(consumingRun(profile,refs,first)).referenceUse.evidenceSha256,u.evidenceSha256);
  const wrong=change(structuredClone(bundle),'terms.json',c=>c.records[0].appliesTo=['printed-edition']);
  const wrongBindings=bindFixture(profile,refs,wrong),wrongRun=consumingRun(profile,refs,wrongBindings),w=qualificationOf(wrongRun);
  assert.equal(w.referenceUse.outcome,'candidate-withheld');assert.deepEqual(w.meaning.candidates,[]);
  assert.equal(createInterchange(wrongRun,profile,refs,context,wrongBindings).status,'valid');
  assert.equal(w.referenceUse.evidenceSha256,createHash('sha256').update(JSON.stringify([wrongBindings.entries[0].records[0].record,wrongBindings.entries[0].records[0].paragraphs])).digest('hex'));
  // Exact replay rejects missing, relocated or invented provenance, even if the
  // standalone document would be structurally plausible.
  for(const mutate of [x=>delete x.referenceUse,x=>x.referenceUse.recordId='invented',x=>x.referenceUse.evidenceSha256='b'.repeat(64),x=>x.referenceUse.printedPages=[5],x=>x.referenceUse.definition.meaning='fabricated']){
    const bad=structuredClone(run);mutate(qualificationOf(bad));assert.equal(createInterchange(bad,profile,refs,context,first).status,'invalid');
  }
  for(const mutate of [x=>x.version='0.4',x=>exportedQualification(x).referenceUse.catalogFile='../private.json',x=>exportedQualification(x).referenceUse.printedPages=[0],x=>exportedQualification(x).referenceUse.paragraphIds=['p1','p1'],x=>exportedQualification(x).referenceUse.evidenceSha256='no',x=>exportedQualification(x).referenceUse.outcome='candidate-withheld',x=>exportedQualification(x).referenceUse.definition.appliesTo=['printed-edition']]){
    const bad=structuredClone(e.document);mutate(bad);assert.equal(validateInterchange(bad).status,'invalid');
  }
  const profileOnly=consumingRun(profile,refs),legacy=createInterchange(profileOnly,profile,refs,context);assert.equal(legacy.status,'valid');
  assert.equal(validateInterchange({...legacy.document,version:'0.4'}).status,'valid');
  const fake=structuredClone(profileOnly);qualificationOf(fake).referenceUse=u;assert.equal(createInterchange(fake,profile,refs,context).status,'invalid');
});


test('inspector follows only actual-use addresses in the matching bound evidence snapshot',()=>{
  const {profile,refs,bundle}=consumingFixture();
  // More than one source paragraph, an unknown page and
  // literal markup-looking content. No edition-specific presentation assumptions.
  change(bundle,null,m=>m.sourceDocuments[0].paragraphCount=2);
  change(bundle,'source.json',d=>d.paragraphs.push({id:'p2',printedPage:9,kind:'paragraph',text:'<b>literal</b> 𐀀',runs:[{text:'<b>literal</b> ',style:['bold','italic','underline']},{text:'𐀀',style:['subscript']}]}));
  change(bundle,'terms.json',c=>{c.records[0].source.paragraphIds=['p1','p2'];c.records[0].source.printedPages=[null,9];delete c.records[0].formsInDefinition;});
  const registry=createEvidenceRegistry(loadEditionEvidence(bundle,edition));
  const bindings=bindEditionEvidence(profile,refs,registry),u=qualificationOf(consumingRun(profile,refs,bindings)).referenceUse;
  const location=referenceSource(u,registry,bindings);
  assert.equal(location,registry.getRecord({file:'terms.json',recordId:'other-hand'}));
  assert.deepEqual(location.paragraphs.map(p=>p.id),['p1','p2']);
  assert.equal(location.paragraphs[1].text,'<b>literal</b> 𐀀');
  assert.deepEqual(location.paragraphs[1].runs[0].style,['bold','italic','underline']);
  assert.equal(referenceSource({...u,outcome:'candidate-withheld'},registry,bindings),location); // same evidence, different outcome
  for(const [key,value] of [['recordId','missing'],['catalogFile','other.json'],['sourceEditionId','wrong'],['documentId','wrong'],['sourceFile','wrong.json'],['originalFile','wrong.rtf'],['originalSha256','b'.repeat(64)],['printedPages',[1]],['paragraphIds',['p2','p1']],['evidenceSha256','b'.repeat(64)],['definition',{...u.definition,meaning:'changed'}],['status','reviewed']]){
    assert.equal(referenceSource({...u,[key]:value},registry,bindings),undefined,key);
  }
  assert.equal(referenceSource(undefined,registry,bindings),undefined);
  assert.equal(referenceSource(u,undefined,bindings),undefined);
  assert.equal(referenceSource(u,registry,undefined),undefined);
  const later=change(structuredClone(bundle),'source.json',d=>d.paragraphs[0].runs[0].style=['italic']);
  const nextRegistry=createEvidenceRegistry(loadEditionEvidence(later,edition)),next=bindEditionEvidence(profile,refs,nextRegistry);
  assert.equal(referenceSource(u,nextRegistry,next),undefined);
  assert.equal(referenceSource(u,nextRegistry,bindings),undefined);
  const newUse=qualificationOf(consumingRun(profile,refs,next)).referenceUse;
  assert.equal(referenceSource(newUse,nextRegistry,next).paragraphs[0].runs[0].style[0],'italic');
  const support=structuredClone(profile);delete support.evidenceBindings.entries[0].consume;
  assert.equal(referenceSource(u,registry,bindEditionEvidence(support,refs,registry)),undefined);
});

// P06h first pass: source classification is operational draft enrichment of an
// already identified candidate, not an identity selection or witness-set rule.
function manuscriptFixture(){
  const {profile,refs,bundle}=consumingFixture();
  const target={kind:'reference',dataset:profile.references[0],siglum:'β',witnessKind:'manuscript',localId:'other-ms'};
  profile.evidenceBindings.entries=[{target,consume:'manuscript-definition',references:[{file:'terms.json',recordId:'other-hand',recordKind:'uncial'}]}];
  change(bundle,'terms.json',d=>{d.records[0].notation='β';d.records[0].kind='uncial';});
  return {profile,refs,bundle};
}
const manuscriptOf=r=>r.semantics.entries[0].readings[0].attestations[0];
test('bound manuscript classification is draft, edition-local, replayable and independent of existing identity and qualification',()=>{
  const {profile,refs,bundle}=manuscriptFixture(),registry=createEvidenceRegistry(loadEditionEvidence(bundle,edition));
  const bindings=bindEditionEvidence(profile,refs,registry),base=consumingRun(profile,refs),run=consumingRun(profile,refs,bindings),a=manuscriptOf(run),original=manuscriptOf(base);
  assert.equal(base.semantics.manuscriptEvidence,'profile-only');assert.equal(run.semantics.manuscriptEvidence,'bound');
  assert.deepEqual(run.syntax,base.syntax);assert.deepEqual(a.witness,original.witness);assert.deepEqual(a.availability,original.availability);assert.deepEqual(a.qualifications,original.qualifications);
  assert.equal(a.witness.state,'resolved');assert.equal(a.manuscriptClassification.state,'unresolved');assert.equal(a.manuscriptClassification.candidates[0].value,'uncial');
  assert.equal(original.referenceUse,undefined);assert.equal(original.manuscriptClassification,undefined);
  const u=a.referenceUse;assert.equal(u.kind,'manuscript-definition');assert.deepEqual(u.definition,{notation:'β',manuscriptKind:'uncial'});
  assert.equal(u.localId,'other-ms');assert.ok(Object.isFrozen(u.definition));const location=referenceSource(u,registry,bindings);assert.ok(location);
  assert.equal(u.evidenceSha256,createHash('sha256').update(JSON.stringify([location.record,location.paragraphs])).digest('hex'));
  const context={mode:'api',section:1},out=createInterchange(run,profile,refs,context,bindings);assert.equal(out.status,'valid',JSON.stringify(out.issues));assert.deepEqual(out.document.entries[0].readings[0].attestations[0],a);
  assert.deepEqual(manuscriptOf(JSON.parse(diagnosticExport(run,profile,refs,context)).run).referenceUse,u);
  assert.equal(createInterchange(run,profile,refs,context).status,'invalid');
  const later=change(structuredClone(bundle),'source.json',d=>d.paragraphs[0].runs[0].style=['italic']);const laterRegistry=createEvidenceRegistry(loadEditionEvidence(later,edition)),laterBindings=bindEditionEvidence(profile,refs,laterRegistry);
  assert.notEqual(manuscriptOf(consumingRun(profile,refs,laterBindings)).referenceUse.evidenceSha256,u.evidenceSha256);
  assert.equal(referenceSource(u,laterRegistry,laterBindings),undefined);assert.equal(createInterchange(run,profile,refs,context,laterBindings).status,'invalid');
  // Changing the actual consumed field requires a correspondingly changed explicit source-kind declaration.
  const changed=change(structuredClone(bundle),'terms.json',d=>d.records[0].kind='minuscule');assert.throws(()=>bindFixture(profile,refs,changed),/incompatible record kind/);
  const changedProfile=structuredClone(profile);changedProfile.evidenceBindings.entries[0].references[0].recordKind='minuscule';const changedBindings=bindFixture(changedProfile,refs,changed),changedRun=consumingRun(changedProfile,refs,changedBindings);assert.equal(manuscriptOf(changedRun).manuscriptClassification.candidates[0].value,'minuscule');
  for(const mutate of [x=>delete x.referenceUse,x=>x.referenceUse.definition.notation='wrong',x=>x.referenceUse.localId='wrong',x=>x.referenceUse.dataset.version='wrong',x=>x.manuscriptClassification.candidates[0].value='minuscule',x=>x.referenceUse.recordId='invented']){
    const forged=structuredClone(run);mutate(manuscriptOf(forged));assert.equal(createInterchange(forged,profile,refs,context,bindings).status,'invalid');
  }
  for(const mutate of [x=>delete x.referenceUse,x=>x.referenceUse.localId='wrong',x=>x.referenceUse.definition.notation='wrong',x=>x.referenceUse.definition.manuscriptKind='minuscule',x=>x.referenceUse.outcome='candidate-withheld',x=>x.referenceUse.evidenceSha256='invalid',x=>x.manuscriptClassification={state:'resolved',selected:x.manuscriptClassification.candidates[0]}]){
    const forged=structuredClone(out.document);mutate(forged.entries[0].readings[0].attestations[0]);assert.equal(validateInterchange(forged).status,'invalid');
  }
  assert.equal(validateInterchange({...out.document,version:'0.6'}).status,'valid');
  assert.equal(validateInterchange({...out.document,version:'0.5'}).status,'invalid');
  const old=createInterchange(base,profile,refs,context);assert.equal(old.status,'valid');assert.equal(validateInterchange({...old.document,version:'0.5'}).status,'valid');
});
test('manuscript consumption rejects non-manuscript records and does not choose competing, outside or unbound identities',()=>{
  const {profile,refs,bundle}=manuscriptFixture();
  const support=structuredClone(profile);delete support.evidenceBindings.entries[0].consume;
  assert.equal(manuscriptOf(consumingRun(support,refs,bindFixture(support,refs,bundle))).referenceUse,undefined);
  const ambiguous=structuredClone(refs);ambiguous[0].assertions.push({...ambiguous[0].assertions[0],witness:{...ambiguous[0].assertions[0].witness,id:{...ambiguous[0].assertions[0].witness.id,localId:'second-ms'}}});
  const a=manuscriptOf(consumingRun(profile,ambiguous,bindFixture(profile,ambiguous,bundle)));assert.equal(a.witness.state,'ambiguous');assert.equal(a.referenceUse,undefined);
  const outside=structuredClone(refs),at={edition:profile.edition,work:'other',chapter:'1',verse:'1'};outside[0].assertions[0].scope={kind:'interval',from:at,through:at};
  const source=(text,role)=>ingestText(text,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
  const o=manuscriptOf(runSemanticWorkbench(source('β','main-text'),source('ββββ','apparatus'),profile,outside,{...at,verse:'2'},undefined,1,undefined,undefined,undefined,bindFixture(profile,outside,bundle)));assert.equal(o.witness.state,'unresolved');assert.equal(o.referenceUse,undefined);
  const unsupported=structuredClone(profile);unsupported.evidenceBindings.entries[0].references[0].recordKind='abbreviation';const wrong=change(structuredClone(bundle),'terms.json',d=>d.records[0].kind='abbreviation');assert.throws(()=>bindFixture(unsupported,refs,wrong),/unsupported manuscript definition/);
  const alias=change(structuredClone(bundle),'terms.json',d=>d.records[0].notation='χ');assert.throws(()=>bindFixture(profile,refs,alias),/exact notation/);
  const notString=structuredClone(profile);notString.evidenceBindings.entries[0].consume=['manuscript-definition'];assert.throws(()=>bindFixture(notString,refs,bundle),/invalid entry/);
});

// A non-Genesis author siglum is also a possible lexical word/locator. Only the
// grammar-scoped author/default work may receive the explicit draft description.
function citationFixture(){
  const {profile,refs}=bindingFixture(),rule=name=>({kind:'rule',name});
  for(const [name,children] of [['entry',['lemma','reading']],['reading',['variant','cite']],['cite',['author','page']]])profile.grammar.rules.find(r=>r.name===name).alternatives=[children.map(rule)];
  profile.evidenceBindings.entries=profile.evidenceBindings.entries.slice(5).map((e,i)=>({...e,consume:i?'work-definition':'author-definition',references:[{...e.references[0],recordKind:'greek-author-or-work'}]}));
  const bundle=change(fixture(),'terms.json',c=>{const r=c.records[0];r.kind='greek-author-or-work';r.notation='β';r.description='Synthetic catalogue author and edition';});
  return {profile,refs:[refs],bundle};
}
const citationOf=r=>r.semantics.entries[0].readings[0].citations[0];
test('explicit author and default-work catalogue definitions preserve original interpretations and locators, with actual-use replay',()=>{
  const {profile,refs,bundle}=citationFixture(),bindings=bindFixture(profile,refs,bundle),base=consumingRun(profile,refs),run=consumingRun(profile,refs,bindings),c=citationOf(run),old=citationOf(base);
  assert.equal(base.semantics.citationEvidence,'profile-only');assert.equal(run.semantics.citationEvidence,'bound');
  assert.deepEqual(run.syntax,base.syntax);assert.deepEqual(c.author,old.author);assert.deepEqual(c.work,old.work);assert.deepEqual(c.ranges,old.ranges);assert.deepEqual(c.ranges.map(x=>[x.value,x.unit]),[['β','other']]);
  assert.equal(c.author.state,'unresolved');assert.equal(c.work.state,'unresolved');assert.equal(old.referenceUses,undefined);
  const uses=c.referenceUses;assert.deepEqual(uses.map(u=>u.kind),['author-definition','work-definition']);assert.equal(uses[1].workId,'other-work');
  for(const u of uses){assert.ok(Object.isFrozen(u));assert.equal(u.status,'draft');assert.equal(u.definition.description,'Synthetic catalogue author and edition');assert.equal(u.authorId,'other-author');}
  const context={mode:'api',section:1},out=createInterchange(run,profile,refs,context,bindings);assert.equal(out.status,'valid',JSON.stringify(out.issues));assert.deepEqual(out.document.entries[0].readings[0].citations[0].referenceUses,uses);
  const registry=createEvidenceRegistry(loadEditionEvidence(bundle,edition));const bound=bindEditionEvidence(loadSyntaxProfile(JSON.stringify(profile)).profile,refs,registry);
  for(const u of uses){const location=referenceSource(u,registry,bound);assert.ok(location);assert.equal(u.evidenceSha256,createHash('sha256').update(JSON.stringify([location.record,location.paragraphs])).digest('hex'));}
  const changed=change(structuredClone(bundle),'terms.json',x=>x.records[0].description='Revised catalogue description');const changedRegistry=createEvidenceRegistry(loadEditionEvidence(changed,edition)),next=bindEditionEvidence(loadSyntaxProfile(JSON.stringify(profile)).profile,refs,changedRegistry);
  const revised=citationOf(consumingRun(profile,refs,next));assert.equal(revised.referenceUses[0].definition.description,'Revised catalogue description');assert.notEqual(revised.referenceUses[0].evidenceSha256,uses[0].evidenceSha256);assert.equal(referenceSource(uses[0],changedRegistry,next),undefined);
  assert.equal(createInterchange(run,profile,refs,context,next).status,'invalid');assert.equal(createInterchange(run,profile,refs,context).status,'invalid');
  for(const mutate of [x=>x.referenceUses[0].definition.notation='χ',x=>x.referenceUses[0].authorId='wrong',x=>x.referenceUses[1].workId='wrong',x=>x.referenceUses.reverse(),x=>x.referenceUses.push(x.referenceUses[0]),x=>x.referenceUses[0].status='reviewed',x=>x.referenceUses[0].dataset.version='wrong',x=>x.referenceUses=[]]){const bad=structuredClone(out.document);mutate(bad.entries[0].readings[0].citations[0]);assert.equal(validateInterchange(bad).status,'invalid');}
  const tampered=structuredClone(run);citationOf(tampered).referenceUses[0].definition.description='fabricated';assert.equal(createInterchange(tampered,profile,refs,context,bindings).status,'invalid');
  const downgrade=structuredClone(out.document);downgrade.version='0.6';assert.equal(validateInterchange(downgrade).status,'invalid');delete downgrade.entries[0].readings[0].citations[0].referenceUses;assert.equal(validateInterchange(downgrade).status,'valid');
});
test('citation definition bindings reject unsupported records, named-work aliases and ambiguous or excluded identities',()=>{
  const {profile,refs,bundle}=citationFixture();
  for(const desc of [undefined,' ',42,'x'.repeat(2049)])assert.throws(()=>bindFixture(profile,refs,change(structuredClone(bundle),'terms.json',c=>c.records[0].description=desc)),/citation definition|description/);
  const alias=change(structuredClone(bundle),'terms.json',c=>c.records[0].notation='χ');assert.throws(()=>bindFixture(profile,refs,alias),/exact notation/);
  const wrong=structuredClone(profile);wrong.evidenceBindings.entries[0].consume='work-definition';assert.throws(()=>bindFixture(wrong,refs,bundle),/matching author or work/);
  const named=structuredClone(refs);named[0].works[0].notation='β';assert.throws(()=>bindFixture(profile,named,bundle),/default works/);
  const ambiguous=structuredClone(refs);ambiguous[0].assertions.push({...ambiguous[0].assertions[0],witness:{...ambiguous[0].assertions[0].witness,id:{...ambiguous[0].assertions[0].witness.id,localId:'other-author2'}}});
  const r=citationOf(consumingRun(profile,ambiguous,bindFixture(profile,ambiguous,bundle)));assert.equal(r.author.candidates.length,2);assert.equal(r.referenceUses,undefined);
  const multi=structuredClone(refs);multi[0].works.push({...multi[0].works[0],work:{...multi[0].works[0].work,localId:'other-work2'}});const m=citationOf(consumingRun(profile,multi,bindFixture(profile,multi,bundle)));assert.equal(m.work.candidates.length,2);assert.deepEqual(m.referenceUses.map(u=>u.kind),['author-definition']);
  const outside=structuredClone(refs),at={edition:profile.edition,work:'other',chapter:'1',verse:'1'};outside[0].assertions[0].scope={kind:'interval',from:at,through:at};
  const source=(text,role)=>ingestText(text,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
  const o=citationOf(runSemanticWorkbench(source('β','main-text'),source('ββββ','apparatus'),profile,outside,{...at,verse:'2'},undefined,1,undefined,undefined,undefined,bindFixture(profile,outside,bundle)));assert.equal(o.referenceUses,undefined);
});

test('written operation consumption is data-driven, marker-local and replay-checked in a contrasting edition',()=>{
  const {profile,refs}=bindingFixture(),rule=name=>({kind:'rule',name});
  profile.grammar.rules.find(r=>r.name==='entry').alternatives=[[rule('lemma'),rule('reading')]];
  profile.grammar.rules.find(r=>r.name==='reading').alternatives=[[rule('op'),rule('variant'),rule('witness')],[rule('variant'),rule('witness')]];
  profile.evidenceBindings.entries=[{...profile.evidenceBindings.entries[3],consume:'operation-definition'}];
  const parsed=loadSyntaxProfile(JSON.stringify(profile)).profile,datasets=[refs],bundle=fixture();
  const bind=(input=bundle,p=parsed)=>bindFixture(p,datasets,input);
  const source=(text,role)=>ingestText(text,{id:{edition:parsed.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
  const run=(text,bindings)=>runSemanticWorkbench(source('β','main-text'),source(text,'apparatus'),parsed,datasets,undefined,undefined,1,undefined,undefined,undefined,bindings);
  const first=bind(),base=run('ββββ'),active=run('ββββ',first),reading=r=>r.semantics.entries[0].readings[0];
  const {operationDefinition,...old}=reading(active);assert.deepEqual(old,reading(base));assert.deepEqual(active.syntax,base.syntax);
  assert.equal(base.semantics.operationEvidence,'profile-only');assert.equal(active.semantics.operationEvidence,'bound');
  assert.equal(operationDefinition.span.start,1);assert.equal(operationDefinition.span.end,2);const use=operationDefinition.referenceUse;
  assert.equal(use,first.entries[0].operationProvenance);assert.deepEqual(use.definition,{notation:'β',rule:'op',meaning:'addition',description:'Different notation',recordKind:'sign'});
  assert.equal(reading(run('βββ',first)).operationDefinition,undefined,'Inferred substitution does not consume an operation definition');
  const context={mode:'api',section:1},out=createInterchange(active,parsed,datasets,context,first);assert.equal(out.status,'valid',JSON.stringify(out.issues));
  assert.equal(createInterchange(active,parsed,datasets,context).status,'invalid');
  assert.deepEqual(JSON.parse(diagnosticExport(active,parsed,datasets,context)).run.semantics.entries[0].readings[0].operationDefinition,operationDefinition);
  assert.equal(validateInterchange({...out.document,version:'0.7'}).status,'invalid');
  const earlier=createInterchange(base,parsed,datasets,context);assert.equal(earlier.status,'valid');assert.equal(validateInterchange({...earlier.document,version:'0.7'}).status,'valid');
  for(const mutate of [r=>r.operationDefinition.referenceUse.definition.meaning='omission',r=>r.operationDefinition.span=r.textSpans[0],r=>r.operationDefinition.referenceUse.definition.description='',r=>r.operationDefinition.referenceUse.status='reviewed',r=>r.operationDefinition.referenceUse.evidenceSha256='bad']){
    const bad=structuredClone(out.document);mutate(bad.entries[0].readings[0]);assert.equal(validateInterchange(bad).status,'invalid');
  }
  const fake=structuredClone(active);reading(fake).operationDefinition.referenceUse.definition.description='Invented';assert.equal(createInterchange(fake,parsed,datasets,context,first).status,'invalid');
  const changed=change(fixture(),'terms.json',c=>c.records[0].meaning='A changed draft source definition'),second=bind(changed),newRun=run('ββββ',second);
  assert.equal(reading(newRun).operationDefinition.referenceUse.definition.description,'A changed draft source definition');assert.deepEqual(reading(newRun).operation,reading(active).operation);assert.notEqual(reading(newRun).operationDefinition.referenceUse.evidenceSha256,use.evidenceSha256);
  assert.equal(createInterchange(active,parsed,datasets,context,second).status,'invalid');
  assert.equal(referenceSource(use,createEvidenceRegistry(loadEditionEvidence(changed,edition)),second),undefined);
});
test('operation consumption rejects unsupported record fields, mismatched targets and stale bindings',()=>{
  const {profile,refs}=bindingFixture();profile.evidenceBindings.entries=[{...profile.evidenceBindings.entries[3],consume:'operation-definition'}];
  for(const modify of [r=>delete r.meaning,r=>r.meaning=' ',r=>r.meaning='x'.repeat(2049),r=>{delete r.notations;r.notation='β';}]){
    const bundle=change(fixture(),'terms.json',c=>modify(c.records[0]));assert.throws(()=>bindFixture(profile,[refs],bundle),/unsupported operation definition|Invalid edition evidence/);
  }
  const wrong=structuredClone(profile);wrong.evidenceBindings.entries[0].target={kind:'note',notation:'β',meaning:'one'};assert.throws(()=>bindFixture(wrong,[refs]),/requires one operation record/);
  const support=structuredClone(profile);delete support.evidenceBindings.entries[0].consume;assert.equal(bindFixture(support,[refs]).entries[0].operationProvenance,undefined);
  const abbreviation=structuredClone(profile);abbreviation.evidenceBindings.entries[0].references[0].recordKind='abbreviation';
  const bundle=change(fixture(),'terms.json',c=>Object.assign(c.records[0],{kind:'abbreviation',notation:'β',definition:'Synthetic abbreviation'}));
  assert.equal(bindFixture(abbreviation,[refs],bundle).entries[0].operationProvenance.definition.recordKind,'abbreviation');
});

function versionFixture(kind='translation'){
  const {profile,refs,bundle}=consumingFixture();
  const id={edition:profile.edition,kind:'version',localId:'other-version'};
  refs[0].assertions=[{siglum:'β',witness:{kind:'version',id},source:'synthetic',status:'draft',scope:{kind:'unknown'}}];
  profile.evidenceBindings.entries=[{target:{kind:'reference',dataset:profile.references[0],siglum:'β',witnessKind:'version',localId:id.localId},consume:'version-definition',references:[{file:'terms.json',recordId:'other-hand',recordKind:kind}]}];
  change(bundle,'terms.json',d=>{const r=d.records[0];r.kind=kind;r.notation='β';r[kind==='translation'?'definition':'description']='Synthetic version source';});
  return {profile,refs,bundle};
}
test('version-local evidence uses exact scoped definitions in a contrasting edition and exports without altering interpretation',()=>{
  for(const kind of ['translation','version-source']){
    const {profile,refs,bundle}=versionFixture(kind),registry=createEvidenceRegistry(loadEditionEvidence(bundle,edition)),bindings=bindEditionEvidence(profile,refs,registry);
    const base=consumingRun(profile,refs),run=consumingRun(profile,refs,bindings),a=manuscriptOf(run),{versionDefinition:use,...rest}=a;
    assert.equal(base.semantics.versionEvidence,'profile-only');assert.equal(run.semantics.versionEvidence,'bound');
    assert.deepEqual(rest,manuscriptOf(base));assert.deepEqual(run.syntax,base.syntax);assert.equal(a.witness.state,'unresolved');assert.equal(a.availability.state,'unresolved');
    assert.equal(use.kind,'version-definition');assert.equal(use.status,'draft');assert.deepEqual(use.definition,{notation:'β',description:'Synthetic version source',recordKind:kind});
    assert.ok(Object.isFrozen(use.definition));const location=referenceSource(use,registry,bindings);assert.ok(location);assert.equal(use.evidenceSha256,createHash('sha256').update(JSON.stringify([location.record,location.paragraphs])).digest('hex'));
    const context={mode:'api',section:1},out=createInterchange(run,profile,refs,context,bindings);assert.equal(out.status,'valid',JSON.stringify(out.issues));assert.deepEqual(out.document.entries[0].readings[0].attestations[0],a);
    assert.equal(validateInterchange({...out.document,version:'0.10'}).status,'invalid');
    assert.equal(validateInterchange({...createInterchange(base,profile,refs,context).document,version:'0.10'}).status,'valid');
    assert.equal(createInterchange(run,profile,refs,context).status,'invalid');
    assert.deepEqual(manuscriptOf(JSON.parse(diagnosticExport(run,profile,refs,context)).run).versionDefinition,use);
    for(const mutate of [x=>x.versionDefinition.definition.notation='wrong',x=>x.versionDefinition.localId='wrong',x=>x.versionDefinition.dataset.version='wrong',x=>x.versionDefinition.definition.recordKind='uncial',x=>x.versionDefinition.evidenceSha256='invalid',x=>x.basis='inferred']){
      const doc=structuredClone(out.document);mutate(doc.entries[0].readings[0].attestations[0]);assert.equal(validateInterchange(doc).status,'invalid');
    }
    const forged=structuredClone(run);manuscriptOf(forged).versionDefinition.definition.description='Invented';assert.equal(createInterchange(forged,profile,refs,context,bindings).status,'invalid');
    const altered=change(structuredClone(bundle),'terms.json',d=>d.records[0][kind==='translation'?'definition':'description']='Changed source');
    const nextRegistry=createEvidenceRegistry(loadEditionEvidence(altered,edition)),next=bindEditionEvidence(profile,refs,nextRegistry);
    assert.equal(manuscriptOf(consumingRun(profile,refs,next)).versionDefinition.definition.description,'Changed source');assert.equal(referenceSource(use,nextRegistry,next),undefined);assert.equal(createInterchange(run,profile,refs,context,next).status,'invalid');
  }
});
test('version definitions reject homographs, absent or competing identity evidence and malformed bindings',()=>{
  const {profile,refs,bundle}=versionFixture();
  const support=structuredClone(profile);delete support.evidenceBindings.entries[0].consume;
  assert.equal(manuscriptOf(consumingRun(support,refs,bindFixture(support,refs,bundle))).versionDefinition,undefined);
  const ambiguous=structuredClone(refs);ambiguous[0].assertions.push({...ambiguous[0].assertions[0],witness:{kind:'manuscript',id:{edition:profile.edition,kind:'manuscript',localId:'other-ms'}}});
  const a=manuscriptOf(consumingRun(profile,ambiguous,bindFixture(profile,ambiguous,bundle)));assert.equal(a.witness.state,'ambiguous');assert.equal(a.versionDefinition,undefined);
  const outside=structuredClone(refs),at={edition:profile.edition,work:'other',chapter:'1',verse:'1'};outside[0].assertions[0].scope={kind:'interval',from:at,through:at};
  const source=(text,role)=>ingestText(text,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
  const o=manuscriptOf(runSemanticWorkbench(source('β','main-text'),source('ββββ','apparatus'),profile,outside,{...at,verse:'2'},undefined,1,undefined,undefined,undefined,bindFixture(profile,outside,bundle)));assert.equal(o.witness.state,'unresolved');assert.equal(o.versionDefinition,undefined);
  for(const value of [undefined,'',123,'x'.repeat(2049)])assert.throws(()=>bindFixture(profile,refs,change(structuredClone(bundle),'terms.json',c=>c.records[0].definition=value)),/unsupported version definition|record 1/);
  assert.throws(()=>bindFixture(profile,refs,change(structuredClone(bundle),'terms.json',c=>c.records[0].notation='χ')),/exact notation/);
  const wrong=structuredClone(profile);wrong.evidenceBindings.entries[0].references[0].recordKind='abbreviation';assert.throws(()=>bindFixture(wrong,refs,change(structuredClone(bundle),'terms.json',c=>c.records[0].kind='abbreviation')),/unsupported version definition/);
  assert.throws(()=>bindFixture(profile,[],bundle),/missing or duplicate operational dataset/);
});

// Contrasting synthetic edition: the same spelling occurs as lemma, variant and
// note. Only the exact direct terminal in the configured structured note is used.
test('editorial marker definitions are grammar-scoped, draft, replayable and source-local',()=>{
 const {profile,refs}=bindingFixture(),rule=name=>({kind:'rule',name}),token={kind:'token',tokenKind:'word',ruleId:'letter',literal:'β'};
 for(const [name,children] of [['entry',['lemma','reading']],['reading',['variant','note']],['note',['comment']]])profile.grammar.rules.find(r=>r.name===name).alternatives=[children.map(rule)];
 profile.grammar.rules.push({name:'comment',alternatives:[[token]]});profile.semantics.structuredNotes=[{rule:'comment',meaning:'editorial-comment',source:'synthetic'}];
 const target={kind:'editorial',scope:'note',rule:'comment',notation:'β'};
 profile.evidenceBindings.entries=[{target,references:[{file:'terms.json',recordId:'other-hand',recordKind:'abbreviation'}],consume:'editorial-definition'}];
 const bundle=change(fixture(),'terms.json',x=>Object.assign(x.records[0],{kind:'abbreviation',notation:'β',definition:'Synthetic abbreviation'}));
 const registry=createEvidenceRegistry(loadEditionEvidence(bundle,edition)),parsed=loadSyntaxProfile(JSON.stringify(profile)).profile,bindings=bindEditionEvidence(parsed,[refs],registry);
 const source=(text,role)=>ingestText(text,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
 const main=source('β','main-text'),app=source('βββ','apparatus'),run=b=>runSemanticWorkbench(main,app,parsed,[refs],undefined,undefined,1,undefined,undefined,undefined,b);
 const before=run(),after=run(bindings),note=r=>r.semantics.entries[0].readings[0].contextualNotes[0],x=note(after),{editorialDefinitions,...rest}=x;
 assert.deepEqual(rest,note(before));assert.equal(x.meaning.state,'unresolved');assert.equal(editorialDefinitions.length,1);const [marker]=editorialDefinitions;
 assert.deepEqual([marker.span.start,marker.span.end],[2,3]);assert.equal(marker.referenceUse.definition.description,'Synthetic abbreviation');assert.equal(marker.referenceUse.status,'draft');assert.ok(referenceSource(marker.referenceUse,registry,bindings));assert.equal(after.semantics.editorialEvidence,'bound');const tags=collectAnnotations(after,parsed.semantics).apparatus.filter(a=>a.referenceUse===marker.referenceUse);assert.equal(tags.length,1);assert.deepEqual(tags[0].span,marker.span);
 const context={mode:'api',section:1},out=createInterchange(after,parsed,[refs],context,bindings);assert.equal(out.status,'valid',JSON.stringify(out.issues));assert.deepEqual(out.document.entries,after.semantics.entries);
 const wrong=structuredClone(out.document);wrong.entries[0].readings[0].contextualNotes[0].editorialDefinitions[0].referenceUse.definition.scope='counter';assert.equal(validateInterchange(wrong).status,'invalid');
 const down=structuredClone(out.document);down.version='0.11';assert.equal(validateInterchange(down).status,'invalid');delete down.entries[0].readings[0].contextualNotes[0].editorialDefinitions;assert.equal(validateInterchange(down).status,'valid');
 const forged=structuredClone(after);note(forged).editorialDefinitions[0].referenceUse.definition.description='Invented';assert.equal(createInterchange(forged,parsed,[refs],context,bindings).status,'invalid');assert.equal(createInterchange(after,parsed,[refs],context).status,'invalid');
 const revised=change(structuredClone(bundle),'terms.json',c=>c.records[0].definition='Revised abbreviation'),nextRegistry=createEvidenceRegistry(loadEditionEvidence(revised,edition)),next=bindEditionEvidence(parsed,[refs],nextRegistry);
 assert.equal(note(run(next)).editorialDefinitions[0].referenceUse.definition.description,'Revised abbreviation');assert.equal(referenceSource(marker.referenceUse,nextRegistry,next),undefined);
 for(const mutate of [p=>p.evidenceBindings.entries[0].target.rule='variant',p=>p.evidenceBindings.entries[0].target.scope='counter',p=>p.evidenceBindings.entries[0].target.notation='χ']){const p=structuredClone(profile);mutate(p);assert.throws(()=>bindFixture(p,[refs],bundle),/editorial|note marker|counter-attestation/);}
});

test('named work consumption requires explicit source heading, exact local work, unique candidate and matching title',()=>{
 const {profile,refs}=bindingFixture(),rule=name=>({kind:'rule',name}),token={kind:'token',tokenKind:'word',ruleId:'letter',literal:'β'};
 for(const [name,children] of [['entry',['lemma','reading']],['reading',['variant','cite']],['cite',['author','named','page']]])profile.grammar.rules.find(r=>r.name===name).alternatives=[children.map(rule)];
 profile.grammar.rules.push({name:'named',alternatives:[[token]]});profile.semantics.citation.workRules=['named'];refs.works[0].notation='β';
 const target={kind:'named-work',dataset:profile.references[0],authorSiglum:'β',authorId:'other-author',workId:'other-work',workNotation:'β'};
 profile.evidenceBindings.entries=[{target,references:[{file:'terms.json',recordId:'other-hand',recordKind:'latin-work-label'}],consume:'named-work-definition',namedWorkSource:{sourceLabel:'β (work)',authorSourceLabel:'β (author)',authorHeadingId:'heading'}}];
 const bundle=change(fixture(),null,m=>m.evidenceFiles[0].recordCount=2);
 change(bundle,'terms.json',c=>{const r=c.records[0];Object.assign(r,{kind:'latin-work-label',writtenLabel:'β (work)',description:'Synthetic work',labelTypography:'italic',precedingAuthorHeadingCandidate:'heading'});c.records.unshift({id:'heading',kind:'latin-author-or-source-label',writtenLabel:'β (author)',description:'Synthetic author',source:r.source});});
 const parsed=loadSyntaxProfile(JSON.stringify(profile)).profile,registry=createEvidenceRegistry(loadEditionEvidence(bundle,edition)),bindings=bindEditionEvidence(parsed,[refs],registry);
 const source=(text,role)=>ingestText(text,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
 const main=source('β','main-text'),app=source('βββββ','apparatus'),run=(b,d=[refs])=>runSemanticWorkbench(main,app,parsed,d,undefined,undefined,1,undefined,undefined,undefined,b),base=run(),after=run(bindings),c=citationOf(after),{referenceUses,...rest}=c;
 assert.deepEqual(rest,citationOf(base));assert.equal(c.author.state,'unresolved');assert.equal(c.work.state,'unresolved');assert.deepEqual(c.ranges.map(x=>[x.value,x.unit]),[['β','other']]);assert.equal(referenceUses.length,1);const [use]=referenceUses;assert.equal(use.kind,'named-work-definition');assert.equal(use.definition.sourceLabel,'β (work)');assert.ok(referenceSource(use,registry,bindings));const tags=collectAnnotations(after,parsed.semantics).apparatus.filter(a=>a.referenceUse===use);assert.equal(tags.length,1);assert.deepEqual(tags[0].span,c.workNotation[0]);
 const out=createInterchange(after,parsed,[refs],{mode:'api',section:1},bindings);assert.equal(out.status,'valid',JSON.stringify(out.issues));
 const changed=structuredClone(out.document);changed.entries[0].readings[0].citations[0].workNotation=[c.ranges[0].span];assert.equal(validateInterchange(changed).status,'invalid');
 const down=structuredClone(out.document);down.version='0.11';assert.equal(validateInterchange(down).status,'invalid');delete down.entries[0].readings[0].citations[0].referenceUses;assert.equal(validateInterchange(down).status,'valid');
 for(const mutate of [r=>r.description='Wrong title',r=>r.precedingAuthorHeadingCandidate='missing',r=>r.labelTypography='roman'])assert.throws(()=>bindFixture(profile,[refs],change(structuredClone(bundle),'terms.json',c=>mutate(c.records[1]))),/named work source label, title or author heading mismatch|label typography/);
 const ambiguous=structuredClone(refs);ambiguous.works.push({...ambiguous.works[0],work:{...ambiguous.works[0].work,localId:'other-work-2'}});
 const amb=citationOf(run(bindFixture(profile,[ambiguous],bundle),[ambiguous]));assert.equal(amb.work.candidates.length,2);assert.equal(amb.referenceUses,undefined);
 const forged=structuredClone(after);citationOf(forged).referenceUses[0].definition.description='Invented';assert.equal(createInterchange(forged,parsed,[refs],{mode:'api',section:1},bindings).status,'invalid');
});
