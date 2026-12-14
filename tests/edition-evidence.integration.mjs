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
  // All five opted-in author sigla and both default-work targets are exercised
  // through the real loopback response. Locator conventions remain unchanged.
  const citationRun=(notation,binding)=>runSemanticWorkbench(main,source(`α] β ${notation}`,'apparatus'),profile,refs,undefined,undefined,1,undefined,undefined,undefined,binding);
  for(const [notation,authorId,workId] of [['Ios I 72','josephus','josephus-niese'],['Phil I 72','Phil','philo-cohn-wendland'],['Eus I 72','Eus'],['Procop 72','Procop'],['Sev 72','Sev']]){
    const run=citationRun(notation,first.bindings),base=citationRun(notation),c=run.semantics.entries[0].readings[0].citations[0],old=base.semantics.entries[0].readings[0].citations[0];
    const {referenceUses,...rest}=c;assert.deepEqual(rest,old);assert.deepEqual(run.syntax,base.syntax);assert.equal(run.semantics.citationEvidence,'bound');
    assert.deepEqual(referenceUses.map(u=>u.kind),workId?['author-definition','work-definition']:['author-definition']);assert.equal(referenceUses[0].authorId,authorId);assert.equal(referenceUses[1]?.workId,workId);
    assert.equal(run.semantics.entries[0].readings[0].attestations.length,0);assert.equal(c.ranges.at(-1).value,'72');assert.ok(c.ranges.every(r=>r.unit==='other'));
    const tag=collectAnnotations(run,profile.semantics).apparatus.find(a=>a.referenceUses);assert.equal(tag.referenceUses,referenceUses);
    const out=createInterchange(run,profile,refs,context,first.bindings);assert.equal(out.status,'valid',JSON.stringify(out.issues));assert.deepEqual(out.document.entries[0].readings[0].citations[0].referenceUses,referenceUses);
    const diagnostic=JSON.parse(diagnosticExport(run,profile,refs,context));assert.deepEqual(diagnostic.run.semantics.entries[0].readings[0].citations[0].referenceUses,referenceUses);
    for(const use of referenceUses){const location=referenceSource(use,first.registry,first.bindings);assert.ok(location);assert.equal(use.definition.description,location.record.description);assert.equal(use.evidenceSha256,createHash('sha256').update(JSON.stringify([location.record,location.paragraphs])).digest('hex'));for(const paragraph of location.paragraphs)assert.ok(!out.json.includes(JSON.stringify(paragraph.text)));}
  }
  const boundTht=citationRun('Tht I 169 III 72',first.bindings).semantics.entries[0].readings[0].citations[0];assert.deepEqual(boundTht.referenceUses.map(u=>u.kind),['author-definition','work-definition']);assert.deepEqual(boundTht.ranges.map(r=>r.unit),['volume','page','volume','page']);
  const changedCitation=structuredClone(received),cCatalog=JSON.parse(changedCitation.files['citation-evidence.json']);cCatalog.records.find(x=>x.id==='greek-citation-0527').description='Synthetic revised bibliographic description';changedCitation.files['citation-evidence.json']=JSON.stringify(cCatalog);
  const changedRegistry=createEvidenceRegistry(loadEditionEvidence(changedCitation,'gott-genesis-1974')),changedBindings=bindEditionEvidence(profile,refs,changedRegistry),oldRun=citationRun('Ios I 72',first.bindings),newRun=citationRun('Ios I 72',changedBindings);
  const oldCitation=oldRun.semantics.entries[0].readings[0].citations[0],newCitation=newRun.semantics.entries[0].readings[0].citations[0];
  assert.equal(newCitation.referenceUses[0].definition.description,'Synthetic revised bibliographic description');assert.deepEqual(newCitation.ranges,oldCitation.ranges);assert.notEqual(newCitation.referenceUses[0].evidenceSha256,oldCitation.referenceUses[0].evidenceSha256);assert.equal(referenceSource(oldCitation.referenceUses[0],changedRegistry,changedBindings),undefined);assert.equal(createInterchange(oldRun,profile,refs,context,changedBindings).status,'invalid');

  // Every explicit operation target is independently exercised through the delivered evidence.
  const opRun=(notation,binding)=>runSemanticWorkbench(main,source(notation,'apparatus'),profile,refs,undefined,undefined,1,undefined,undefined,undefined,binding);
  const examples=[['α] + β 125','addition','+'],['α] > 125','omission','>'],['om α 125','omission-word','om'],['α 1o◠2o 125','arc-sign','◠'],['α] pr β 125','prepend','pr'],['tr α et γ 125','transposition-sign','tr'],['α] om β 125','reading-local-omission','om'],['α] tr post β 125','destination-transposition','tr'],['α] tr 125','bare-transposition','tr']];
  for(const [notation,rule,marker] of examples){
    const run=opRun(notation,first.bindings),base=opRun(notation),r=run.semantics.entries[0].readings[0],prior=base.semantics.entries[0].readings[0],{operationDefinition,...rest}=r;
    assert.equal(run.semantics.operationEvidence,'bound');assert.deepEqual(run.syntax,base.syntax);assert.deepEqual(rest.operation,prior.operation);assert.deepEqual(rest.target,prior.target);assert.deepEqual(rest.textSpans,prior.textSpans);
    const use=operationDefinition.referenceUse;assert.equal(use.definition.rule,rule);assert.equal(notation.slice(operationDefinition.span.start,operationDefinition.span.end),marker);assert.equal(use.definition.meaning,r.operation.selected.value);
    const location=referenceSource(use,first.registry,first.bindings);assert.ok(location);assert.equal(use.definition.description,location.record.meaning??location.record.definition);assert.equal(use.evidenceSha256,createHash('sha256').update(JSON.stringify([location.record,location.paragraphs])).digest('hex'));
    const tags=collectAnnotations(run,profile.semantics).apparatus.filter(a=>a.referenceUse?.kind==='operation-definition');assert.equal(tags.length,1);assert.deepEqual(tags[0].span,operationDefinition.span);assert.equal(tags[0].referenceUse,use);
    const out=createInterchange(run,profile,refs,context,first.bindings);assert.equal(out.status,'valid',JSON.stringify(out.issues));assert.deepEqual(out.document.entries[0].readings[0].operationDefinition,operationDefinition);
    for(const paragraph of location.paragraphs)assert.ok(!out.json.includes(JSON.stringify(paragraph.text)));
  }
  assert.equal(opRun('α] β 125',first.bindings).semantics.entries[0].readings[0].operationDefinition,undefined);
  const changedOp=structuredClone(received),opCatalog=JSON.parse(changedOp.files['signs-and-operators.json']);opCatalog.records.find(x=>x.id==='addition').meaning='Synthetic revised operation definition';changedOp.files['signs-and-operators.json']=JSON.stringify(opCatalog);
  const opRegistry=createEvidenceRegistry(loadEditionEvidence(changedOp,'gott-genesis-1974')),opBindings=bindEditionEvidence(profile,refs,opRegistry),oldOp=opRun(examples[0][0],first.bindings),newOp=opRun(examples[0][0],opBindings);
  const oldReading=oldOp.semantics.entries[0].readings[0],newReading=newOp.semantics.entries[0].readings[0];assert.deepEqual(oldReading.operation,newReading.operation);assert.equal(newReading.operationDefinition.referenceUse.definition.description,'Synthetic revised operation definition');assert.equal(referenceSource(oldReading.operationDefinition.referenceUse,opRegistry,opBindings),undefined);assert.equal(createInterchange(oldOp,profile,refs,context,opBindings).status,'invalid');

  // Compound relationship evidence is expression-local and does not settle membership or the version member.
  const compound=(run)=>{const r=run.semantics.entries[0].readings[0];return r.linkedAttestations?.[0]??r.versionExclusions?.[0];};
  for(const [notation,meaning,record] of [['25-72-125','conjunction','linked-witnesses'],['C-25','exclusion','group-exclusion'],['Aeth-P','version-exclusion','group-exclusion']]){
    const run=opRun('α] β '+notation,first.bindings),base=opRun('α] β '+notation),item=compound(run),{compoundDefinition:use,...rest}=item,prior=compound(base);
    assert.equal(run.semantics.compoundEvidence,'bound');assert.deepEqual(run.syntax,base.syntax);
    // Child manuscript classification is separate from the compound definition.
    const strip=a=>{const {referenceUse,manuscriptClassification,versionDefinition,...out}=a;return out;};
    if(rest.parts){assert.deepEqual(rest.relation,prior.relation);assert.deepEqual(rest.witnessSet,prior.witnessSet);assert.deepEqual(rest.parts.map(strip),prior.parts);assert.equal(rest.relation.state,'unresolved');}
    else{assert.deepEqual({...rest,version:strip(rest.version)},prior);assert.equal(rest.memberIdentity.state,'unresolved');}
    assert.equal(use.definition.meaning,meaning);assert.equal(use.recordId,record);assert.equal(use.status,'draft');
    const location=referenceSource(use,first.registry,first.bindings);assert.ok(location);assert.equal(use.definition.description,location.record.meaning);assert.equal(use.evidenceSha256,createHash('sha256').update(JSON.stringify([location.record,location.paragraphs])).digest('hex'));
    const tags=collectAnnotations(run,profile.semantics).apparatus.filter(a=>a.referenceUse?.kind==='compound-definition');assert.equal(tags.length,1);assert.deepEqual(tags[0].span,item.span);assert.equal(tags[0].referenceUse,use);
    const out=createInterchange(run,profile,refs,context,first.bindings);assert.equal(out.status,'valid',JSON.stringify(out.issues));assert.deepEqual(compound({semantics:out.document}),item);
    for(const paragraph of location.paragraphs)assert.ok(!out.json.includes(JSON.stringify(paragraph.text)));
    const diagnostic=JSON.parse(diagnosticExport(run,profile,refs,context));assert.deepEqual(compound(diagnostic.run),item);
  }
  for(const notation of ['25-25','C-25-72','z-120c','C-999999','Aeth-C','25-72´']){const run=opRun('α] β '+notation,first.bindings);assert.ok(run.semantics.entries.every(e=>e.readings.every(r=>[...(r.linkedAttestations??[]),...(r.versionExclusions??[])].every(x=>!x.compoundDefinition))),notation);}
  const changedCompound=structuredClone(received),compoundCatalog=JSON.parse(changedCompound.files['signs-and-operators.json']);compoundCatalog.records.find(x=>x.id==='linked-witnesses').meaning='Synthetic revised link definition';changedCompound.files['signs-and-operators.json']=JSON.stringify(compoundCatalog);
  const compoundRegistry=createEvidenceRegistry(loadEditionEvidence(changedCompound,'gott-genesis-1974')),compoundBindings=bindEditionEvidence(profile,refs,compoundRegistry),oldCompound=opRun('α] β 25-72',first.bindings),newCompound=opRun('α] β 25-72',compoundBindings);
  assert.deepEqual(compound(oldCompound).relation,compound(newCompound).relation);assert.equal(compound(newCompound).compoundDefinition.definition.description,'Synthetic revised link definition');assert.equal(referenceSource(compound(oldCompound).compoundDefinition,compoundRegistry,compoundBindings),undefined);assert.equal(createInterchange(oldCompound,profile,refs,context,compoundBindings).status,'invalid');

  // Build 53: contextual uncertainty and qualified-link definitions are separate evidence uses.
  const qOf=r=>r.semantics.entries[0]?.readings[0]?.attestations[0]?.qualifications[0];
  for(const [notation,scope,record] of [['31(vid)','reading','uncertain-reading'],['31*vid','original-or-corrected-state','uncertain-hand']]){
    const run=opRun('α] β '+notation,first.bindings),prior=opRun('α] β '+notation),q=qOf(run),use=q.referenceUse;
    assert.deepEqual(q.meaning,qOf(prior).meaning);assert.equal(use.definition.context.uncertaintyScope,scope);assert.equal(use.recordId,record);assert.equal(use.outcome,'candidate-retained');
    const location=referenceSource(use,first.registry,first.bindings);assert.ok(location);assert.equal(use.definition.meaning,location.record.meaning);
    assert.equal(collectAnnotations(run,profile.semantics).apparatus.filter(a=>a.referenceUse?.definition.context).length,1);
    const out=createInterchange(run,profile,refs,context,first.bindings);assert.equal(out.status,'valid',JSON.stringify(out.issues));assert.deepEqual(qOf({semantics:out.document}),q);
    for(const mutate of [d=>d.version='0.9',d=>qOf({semantics:d}).referenceUse.definition.context.notation='vid',d=>qOf({semantics:d}).referenceUse.definition.context.meaning='fabricated',d=>qOf({semantics:d}).span.start--]){const bad=structuredClone(out.document);mutate(bad);assert.equal(validateInterchange(bad).status,'invalid');}
    const priorFormat=structuredClone(out.document);delete qOf({semantics:priorFormat}).referenceUse;priorFormat.version='0.9';assert.equal(validateInterchange(priorFormat).status,'valid');
    const altered=structuredClone(received),c=JSON.parse(altered.files['specifications.json']);c.records.find(x=>x.id===record).meaning='Changed contextual definition';altered.files['specifications.json']=JSON.stringify(c);
    const registry=createEvidenceRegistry(loadEditionEvidence(altered,'gott-genesis-1974')),bindings=bindEditionEvidence(profile,refs,registry);assert.equal(referenceSource(use,registry,bindings),undefined);assert.equal(createInterchange(run,profile,refs,context,bindings).status,'invalid');
    assert.equal(qOf(opRun('α] β '+notation,bindings)).referenceUse.definition.meaning,'Changed contextual definition');
    c.records.find(x=>x.id===record).uncertaintyScope='wrong';altered.files['specifications.json']=JSON.stringify(c);assert.throws(()=>bindEditionEvidence(profile,refs,createEvidenceRegistry(loadEditionEvidence(altered,'gott-genesis-1974'))),/contextual qualification/);
  }
  for(const notation of ['31vid','31* (vid)','31 (vid)','Aeth(vid)','999999*vid','25c pr m(vid)'])assert.ok(!qOf(opRun('α] β '+notation,first.bindings))?.referenceUse?.definition.context,notation);
  for(const notation of ['25c-72','25-72*','25c-72c1']){
    const run=opRun('α] β '+notation,first.bindings),item=compound(run),use=item.compoundDefinition;
    assert.equal(use.definition.qualifiedParts,true);assert.equal(item.relation.state,'unresolved');assert.equal(item.witnessSet.state,'unresolved');
    assert.ok(item.parts.some(a=>a.qualifications[0]?.referenceUse?.outcome==='candidate-retained'));assert.ok(referenceSource(use,first.registry,first.bindings));
    const out=createInterchange(run,profile,refs,context,first.bindings);assert.equal(out.status,'valid',JSON.stringify(out.issues));
    for(const mutate of [d=>d.version='0.9',d=>delete compound({semantics:d}).compoundDefinition.definition.qualifiedParts,d=>delete compound({semantics:d}).parts.find(a=>a.qualifications.length).qualifications[0].referenceUse,d=>{const members=compound({semantics:d}).witnessSet.candidates[0].value.members;members.find(m=>m.qualification).qualification='fabricated';}]){const bad=structuredClone(out.document);mutate(bad);assert.equal(validateInterchange(bad).status,'invalid');}
    const previous=structuredClone(profile);previous.evidenceBindings.entries=previous.evidenceBindings.entries.filter(e=>!e.context&&!e.target.qualifiedParts);
    const oldBindings=bindEditionEvidence(previous,refs,first.registry),old=runSemanticWorkbench(main,source('α] β '+notation,'apparatus'),previous,refs,undefined,undefined,1,undefined,undefined,undefined,oldBindings);
    const {compoundDefinition,...rest}=item;assert.deepEqual(rest,compound(old));
  }
  for(const notation of ['25*vid-72','25-72(vid)','25te-72','25c-25','z-120c','C-25c'])assert.ok(!compound(opRun('α] β '+notation,first.bindings))?.compoundDefinition,notation);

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
  assert.equal(bound.entries.length,128);assert.equal(bound.entries.filter(b=>b.versionProvenance).length,21);
  assert.equal(bound.entries.filter(b=>b.qualificationDefinition).length,13);
  assert.equal(bound.entries.filter(b=>b.manuscriptProvenance).length,16);assert.equal(bound.entries.filter(b=>b.operationProvenance).length,10);assert.equal(bound.entries.filter(b=>b.compoundProvenance).length,4);
  assert.equal(bound.entries.filter(b=>b.citationProvenance?.kind==='author-definition').length,21);assert.equal(bound.entries.filter(b=>b.citationProvenance?.kind==='work-definition').length,3);assert.equal(bound.entries.filter(b=>b.citationProvenance?.kind==='named-work-definition').length,22);assert.equal(bound.entries.filter(b=>b.editorialProvenance).length,9);
  // New M04-P03 definitions are consumed locally, not selected as identities.
  const source=(text,role)=>ingestText(text,{id:{edition:profile.edition,kind:'source',localId:'p03-'+role},role,provenance:{origin:'synthetic M04-P03',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
  const run=runSemanticWorkbench(source('α β γ','main-text'),source('α] absc 246; β Sam Tar; γ 707 128 129 74 730 D 54 135 761','apparatus'),profile,[refs],undefined,undefined,1,undefined,undefined,undefined,bound);
  const [loss,versions,manuscripts]=run.semantics.entries[0].readings;
  assert.equal(loss.operation.selected.value,'other');assert.equal(loss.target.state,'unresolved');
  const operation=loss.operationDefinition.referenceUse;assert.equal(operation.recordId,'abbreviation-0268');
  assert.deepEqual(versions.attestations.map(a=>a.versionDefinition.definition.notation),['Sam','Tar']);
  const all=[...loss.attestations,...manuscripts.attestations];assert.deepEqual(all.map(a=>a.referenceUse.definition.notation),['246','707','128','129','74','730','D','54','135','761']);
  assert.ok([...all,...versions.attestations].every(a=>a.witness.state==='unresolved'&&a.availability.state==='unresolved'));
  for(const use of [operation,...all.map(a=>a.referenceUse),...versions.attestations.map(a=>a.versionDefinition)]){assert.equal(use.status,'draft');assert.ok(referenceSource(use,registry,bound));}
  const exported=createInterchange(run,profile,[refs],{mode:'api',section:1},bound);assert.equal(exported.status,'valid',JSON.stringify(exported.issues));assert.deepEqual(exported.document.entries,run.semantics.entries);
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
