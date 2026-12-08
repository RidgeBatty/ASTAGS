// Requires the private Genesis evidence collection; no substitute data or skip.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {collectAnnotations,referenceSource} from '../web/annotations.js';
import {loadEditionEvidence,createEvidenceRegistry,loadSyntaxProfile,loadReferenceDataset,bindEditionEvidence,ingestText,runSemanticWorkbench,createInterchange,diagnosticExport,validateInterchange} from '../dist/core/index.js';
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
  // Exercise the real HTTP response through the actual operational chain, not
  // just the loader. Fixed source identities allow byte-identical replay.
  const parsed=loadSyntaxProfile(readFileSync(new URL('../profiles/drafts/genesis.json',import.meta.url),'utf8'));
  assert.equal(parsed.status,'complete');const profile=parsed.profile;
  const refs=[loadReferenceDataset(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url),'utf8'),profile.edition,profile.references)];
  const source=(text,role)=>ingestText(text,{id:{edition:profile.edition,kind:'source',localId:`p06g8-${role}`},role,provenance:{origin:'synthetic acceptance',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
  const main=source('α','main-text'),app=source('α] β 664c1; γ 664te','apparatus'),context={mode:'api',section:1};
  const project=bundle=>{
    const registry=createEvidenceRegistry(loadEditionEvidence(bundle,'gott-genesis-1974'));
    const bindings=bindEditionEvidence(profile,refs,registry);
    const run=runSemanticWorkbench(main,app,profile,refs,undefined,undefined,1,undefined,undefined,undefined,bindings);
    const q=run.semantics.entries[0].readings.map(r=>r.attestations[0].qualifications[0]);
    const output=createInterchange(run,profile,refs,context,bindings);
    assert.equal(output.status,'valid',JSON.stringify(output.issues));assert.equal(validateInterchange(output.document).status,'valid');
    const diagnostic=JSON.parse(diagnosticExport(run,profile,refs,context));
    const allTags=collectAnnotations(run,profile.semantics).apparatus;
    const tags=allTags.filter(a=>a.referenceUse?.kind==='qualification-definition');
    const manuscriptTags=allTags.filter(a=>a.referenceUse?.kind==='manuscript-definition');
    assert.equal(manuscriptTags.length,2);
    assert.equal(tags.length,2);
    for(const [i,qualification] of q.entries()){
      const use=qualification.referenceUse;assert.ok(use);assert.equal(tags[i].referenceUse,use);
      const att=run.semantics.entries[0].readings[i].attestations[0],m=att.referenceUse;
      assert.deepEqual(m.definition,{notation:'664',manuscriptKind:'minuscule'});
      assert.equal(att.manuscriptClassification.state,'unresolved');assert.equal(manuscriptTags[i].referenceUse,m);
      assert.deepEqual(output.document.entries[0].readings[i].attestations[0].referenceUse,m);
      assert.deepEqual(diagnostic.run.semantics.entries[0].readings[i].attestations[0].referenceUse,m);
      const manuscript=referenceSource(m,registry,bindings);assert.ok(manuscript);
      assert.equal(m.evidenceSha256,createHash('sha256').update(JSON.stringify([manuscript.record,manuscript.paragraphs])).digest('hex'));
      for(const paragraph of manuscript.paragraphs)assert.ok(!output.json.includes(JSON.stringify(paragraph.text)));
      assert.deepEqual(output.document.entries[0].readings[i].attestations[0].qualifications[0].referenceUse,use);
      assert.deepEqual(diagnostic.run.semantics.entries[0].readings[i].attestations[0].qualifications[0].referenceUse,use);
      const location=referenceSource(use,registry,bindings);assert.ok(location);
      assert.equal(use.evidenceSha256,createHash('sha256').update(JSON.stringify([location.record,location.paragraphs])).digest('hex'));
      for(const paragraph of location.paragraphs)assert.ok(!output.json.includes(JSON.stringify(paragraph.text)), 'full source paragraph leaked into interchange');
    }
    return {registry,bindings,run,q,output};
  };
  const first=project(received),repeat=project(received);
  assert.equal(first.q[0].referenceUse.outcome,'candidate-retained');assert.equal(first.q[1].referenceUse.outcome,'candidate-withheld');
  assert.equal(first.output.json,repeat.output.json);
  // The number 72 is a manuscript only in a witness grammar role, never in a citation locator.
  const mixed=runSemanticWorkbench(main,source('α] β A B 25 72 125 664; γ Ios I 72','apparatus'),profile,refs,undefined,undefined,1,undefined,undefined,undefined,first.bindings);
  const [reading,cited]=mixed.semantics.entries[0].readings;
  assert.deepEqual(reading.attestations.map(a=>[a.referenceUse?.definition.notation,a.manuscriptClassification?.candidates[0].value]),[['A','uncial'],['B','uncial'],['25','minuscule'],['72','minuscule'],['125','minuscule'],['664','minuscule']]);
  assert.equal(cited.attestations.length,0);assert.equal(cited.citations[0].ranges.at(-1).value,'72');
  assert.equal(collectAnnotations(mixed,profile.semantics).apparatus.filter(a=>a.referenceUse?.kind==='manuscript-definition').length,6);
  assert.equal(createInterchange(mixed,profile,refs,context,first.bindings).status,'valid');
  // Alter only a copied reference JSON response, never the private on-disk files.
  const altered=structuredClone(received),catalog=JSON.parse(altered.files['specifications.json']);
  const record=catalog.records.find(x=>x.id==='first-corrector');record.meaning='Synthetic acceptance definition';record.appliesTo=['printed-edition'];
  altered.files['specifications.json']=JSON.stringify(catalog);
  const changed=project(altered);
  assert.deepEqual(changed.run.syntax,first.run.syntax);
  assert.equal(changed.q[0].referenceUse.definition.meaning,record.meaning);assert.equal(changed.q[0].referenceUse.outcome,'candidate-withheld');assert.deepEqual(changed.q[0].meaning.candidates,[]);
  assert.notEqual(changed.q[0].referenceUse.evidenceSha256,first.q[0].referenceUse.evidenceSha256);
  assert.deepEqual(changed.q[1],first.q[1]);
  assert.equal(referenceSource(first.q[0].referenceUse,changed.registry,changed.bindings),undefined);
  assert.equal(createInterchange(first.run,profile,refs,context,changed.bindings).status,'invalid');
  assert.equal(project(received).output.json,first.output.json);
  const changedManuscript=structuredClone(received),introduction=JSON.parse(changedManuscript.files['introduction-1.json']);
  const paragraph=introduction.paragraphs.find(p=>p.id==='p0271');paragraph.runs[0].style=paragraph.runs[0].style.includes('bold')?[]:['bold'];
  changedManuscript.files['introduction-1.json']=JSON.stringify(introduction);
  const changedCatalogue=project(changedManuscript),before=first.run.semantics.entries[0].readings[0].attestations[0],after=changedCatalogue.run.semantics.entries[0].readings[0].attestations[0];
  assert.deepEqual(after.manuscriptClassification,before.manuscriptClassification);assert.notEqual(after.referenceUse.evidenceSha256,before.referenceUse.evidenceSha256);
  assert.deepEqual(changedCatalogue.q,first.q);assert.equal(referenceSource(before.referenceUse,changedCatalogue.registry,changedCatalogue.bindings),undefined);
  assert.equal(createInterchange(first.run,profile,refs,context,changedCatalogue.bindings).status,'invalid');

  for(const n of ['manifest.json',...Object.keys(files)])assert.equal((await fetch(new URL('/reference-data/sources/genesis/'+n,base),{headers})).status,404);
  assert.equal((await fetch(new URL(api,base))).status,403);
  assert.equal((await fetch(new URL(api,base),{headers,method:'HEAD'})).status,200);
  assert.equal((await fetch(new URL(api,base),{headers,method:'POST'})).status,405);
});

test('all installed Genesis evidence records resolve with exact original source provenance and ambiguous written labels',()=>{
  const dir=new URL('../reference-data/sources/genesis/',import.meta.url),read=n=>readFileSync(new URL(n,dir),'utf8');
  const manifest=read('manifest.json'),m=JSON.parse(manifest),files=Object.fromEntries([...m.sourceDocuments,...m.evidenceFiles].map(d=>[d.file,read(d.file)]));
  const collection=loadEditionEvidence({manifest,files},'gott-genesis-1974'),registry=createEvidenceRegistry(collection);
  let records=0,paragraphs=0;
  for(const d of m.sourceDocuments)for(const p of JSON.parse(files[d.file]).paragraphs){
    const location=registry.getParagraph(d.id,p.id);assert.deepEqual(location.paragraph,p);assert.deepEqual(location.document.declaration,d);paragraphs++;
  }
  for(const d of m.evidenceFiles)for(const r of JSON.parse(files[d.file]).records){
    const location=registry.getRecord({file:d.file,recordId:r.id});assert.deepEqual(location.record,r);
    assert.equal(location.document.declaration.id,r.source.documentId);
    assert.deepEqual(location.paragraphs.map(p=>p.id),r.source.paragraphIds);
    assert.deepEqual([...new Set(location.paragraphs.map(p=>p.printedPage))],r.source.printedPages);
    for(const label of new Set([r.notation,r.writtenLabel,...(r.notations??[]),...(r.writtenLabels??[])].filter(x=>x!==undefined)))assert.ok(registry.findByNotation(label,d.file).includes(location));
    records++;
  }
  assert.equal(records,746);assert.equal(paragraphs,1048);
  const ids=(label,file)=>registry.findByNotation(label,file).map(x=>x.record.id);
  assert.deepEqual(ids('vid','specifications.json'),['uncertain-reading','uncertain-hand']);
  assert.deepEqual(ids('↓','signs-and-operators.json'),['metobelus','cross-apparatus-reference']);
  assert.deepEqual(ids('s'),['abbreviation-0337','supplement-or-restoration','B-I-0076']);
  const c1=registry.getRecord({file:'specifications.json',recordId:'first-corrector'});
  assert.equal(c1.document.declaration.original,'LXXG-PENT Gen-Einleitung3.rtf');assert.deepEqual(c1.record.source.printedPages,[65]);
  const witness=registry.getRecord({file:'witness-evidence.json',recordId:'gr-witness-0271'});
  assert.equal(witness.record.notation,'664');assert.equal(witness.document.declaration.original,'LXXG-PENT Gen-Einleitung1.rtf');
  const citation=registry.getRecord({file:'citation-evidence.json',recordId:'greek-citation-0527'});
  assert.equal(citation.record.notation,'Ios');assert.deepEqual(citation.record.source.printedPages,[32]);
});

test('installed Genesis profile bindings resolve all explicit targets and preserve alternative meanings without activation',()=>{
  const dir=new URL('../reference-data/sources/genesis/',import.meta.url),read=n=>readFileSync(new URL(n,dir),'utf8');
  const manifest=read('manifest.json'),m=JSON.parse(manifest),files=Object.fromEntries([...m.sourceDocuments,...m.evidenceFiles].map(d=>[d.file,read(d.file)]));
  const registry=createEvidenceRegistry(loadEditionEvidence({manifest,files},'gott-genesis-1974'));
  const parsed=loadSyntaxProfile(readFileSync(new URL('../profiles/drafts/genesis.json',import.meta.url),'utf8'));
  assert.equal(parsed.status,'complete');const profile=parsed.profile;
  const refs=loadReferenceDataset(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url),'utf8'),profile.edition,profile.references);
  const bound=bindEditionEvidence(profile,[refs],registry);
  assert.equal(bound.entries.length,44);
  assert.equal(bound.entries.filter(b=>b.qualificationDefinition).length,11);
  assert.equal(bound.entries.filter(b=>b.manuscriptProvenance).length,6);
  for(const entry of profile.evidenceBindings.entries){
    const result=bound.get(entry.target);assert.ok(result);
    assert.deepEqual(result.records.map(x=>x.ref),entry.references.map(({file,recordId})=>({file,recordId})));
    for(const location of result.records)assert.equal(location,registry.getRecord(location.ref));
  }
  const get=(kind,notation,meaning)=>bound.get({kind,notation,meaning}).records[0];
  assert.equal(get('qualification','c1','first-corrector').record.id,'first-corrector');
  const c1=bound.get({kind:'qualification',notation:'c1',meaning:'first-corrector'}).qualificationDefinition;
  assert.deepEqual(c1,{meaning:'First corrector.',appliesTo:['manuscript']});
  assert.equal(bound.get({kind:'qualification',notation:'cat',meaning:'catena-reading'}).qualificationDefinition,undefined);
  assert.equal(get('qualification','cat','catena-reading').record.id,'catena-commentary-I');
  assert.equal(get('note','↓','metobelus').record.id,'metobelus');
  assert.equal(get('note','↓','apparatus-II-reference').record.id,'cross-apparatus-reference');
  const wit=bound.entries.find(e=>e.target.kind==='reference'&&e.target.siglum==='664');
  assert.equal(wit.records[0].document.declaration.original,'LXXG-PENT Gen-Einleitung1.rtf');
  assert.deepEqual(wit.records[0].record.source.printedPages,[20]);
  const work=bound.entries.find(e=>e.target.kind==='work'&&e.target.authorSiglum==='Ios');
  assert.equal(work.records[0].record.id,'greek-citation-0527');
  assert.ok(refs.assertions.every(a=>a.status==='draft'));assert.equal(registry.collection.manifest.runtimeEnabled,false);
});
