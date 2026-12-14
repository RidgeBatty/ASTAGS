// Private edition evidence is required; the shared apparatus fixture is synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {loadEditionEvidence,createEvidenceRegistry,loadSyntaxProfile,loadReferenceDataset,bindEditionEvidence,ingestText,runSemanticWorkbench,createInterchange,diagnosticExport,validateInterchange,reconstructSource} from '../dist/core/index.js';
import {collectAnnotations,partition,referenceSource} from '../web/annotations.js';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const fixture=JSON.parse(read('tests/fixtures/reference-closure.json'));
const dir='reference-data/sources/genesis/';
const manifest=read(dir+'manifest.json'),decl=JSON.parse(manifest);
const bundle={manifest,files:Object.fromEntries([...decl.sourceDocuments,...decl.evidenceFiles].map(d=>[d.file,read(dir+d.file)]))};
const loaded=loadSyntaxProfile(read('profiles/drafts/genesis.json'));
assert.equal(loaded.status,'complete');
const profile=loaded.profile,refs=[loadReferenceDataset(read('profiles/drafts/genesis-references.json'),profile.edition,profile.references)];
const source=(text,role)=>ingestText(text,{id:{edition:profile.edition,kind:'source',localId:`closure-${role}`},role,provenance:{origin:'synthetic release acceptance',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
const main=source(fixture.mainText,'main-text'),app=source(fixture.apparatus,'apparatus'),context={mode:'api',section:1};
const bind=b=>{const registry=createEvidenceRegistry(loadEditionEvidence(b,decl.edition.id));return {registry,bindings:bindEditionEvidence(profile,refs,registry)};};
const runWith=bindings=>runSemanticWorkbench(main,app,profile,refs,undefined,undefined,1,undefined,undefined,undefined,bindings);
const tagsFor=run=>collectAnnotations(run,profile.semantics).apparatus;
const tagUses=run=>tagsFor(run).flatMap(tag=>[...(tag.referenceUse?[tag.referenceUse]:[]),...(tag.referenceUses??[])].map(use=>({span:tag.span,use})));
const kinds=new Set(fixture.uses.map(row=>row[1]));
function usesIn(v,out=[]){
  if(!v||typeof v!=='object')return out;
  if(kinds.has(v.kind)&&typeof v.evidenceSha256==='string'){out.push(v);return out;}
  for(const x of Object.values(v))usesIn(x,out);
  return out;
}
const sorted=v=>v.map(x=>JSON.stringify(x)).sort();
const modes=['qualificationEvidence','manuscriptEvidence','versionEvidence','citationEvidence','operationEvidence','compoundEvidence','editorialEvidence'];
const digest=location=>createHash('sha256').update(JSON.stringify([location.record,location.paragraphs])).digest('hex');
function verify(run,{registry,bindings}){
  assert.deepEqual(run.syntax.apparatus.fragments.map(f=>f.status),['matched']);
  assert.equal(reconstructSource(app,run.syntax.apparatus.tokens),app.text);
  assert.equal(partition(app,tagsFor(run)).map(p=>p.text).join(''),app.text);
  const uses=tagUses(run);
  assert.deepEqual(uses.map(({span,use})=>[app.text.slice(span.start,span.end),use.kind,use.recordId,use.outcome]),fixture.uses);
  assert.deepEqual(sorted(uses.map(x=>x.use)),sorted(usesIn(run.semantics.entries)));
  for(const {use} of uses){
    const location=referenceSource(use,registry,bindings);
    assert.ok(location,`${use.kind}/${use.recordId}`);assert.equal(use.status,'draft');assert.equal(use.evidenceSha256,digest(location));
  }
  const out=createInterchange(run,profile,refs,context,bindings);
  assert.equal(out.status,'valid',JSON.stringify(out.issues));assert.equal(validateInterchange(out.document).status,'valid');
  const diagnostic=JSON.parse(diagnosticExport(run,profile,refs,context));
  assert.deepEqual(out.document.entries,diagnostic.run.semantics.entries);
  assert.deepEqual(sorted(uses.map(x=>x.use)),sorted(usesIn(out.document.entries)));
  for(const {use} of uses)for(const p of referenceSource(use,registry,bindings).paragraphs){
    assert.ok(!out.json.includes(JSON.stringify(p.text)),`Private paragraph leaked: ${p.id}`);
    assert.ok(!JSON.stringify(diagnostic).includes(JSON.stringify(p.text)),`Private paragraph leaked: ${p.id}`);
  }
  return out;
}

test('combined reference consumption: all categories, scope, fallback, projection and both exports',()=>{
  const active=bind(bundle),run=runWith(active.bindings),base=runWith();
  assert.deepEqual(run.syntax,base.syntax);
  assert.ok(modes.every(k=>run.semantics[k]==='bound'&&base.semantics[k]==='profile-only'));
  assert.deepEqual(tagUses(base),[]);assert.deepEqual(usesIn(base.semantics.entries),[]);
  const out=verify(run,active);
  const independent=bind(bundle);assert.equal(verify(runWith(independent.bindings),independent).json,out.json);
  assert.equal(createInterchange(run,profile,refs,context).status,'invalid');
  assert.equal(createInterchange(base,profile,refs,context,active.bindings).status,'invalid');
  assert.equal(createInterchange(base,profile,refs,context).status,'valid');
  const disposition=Object.fromEntries(Object.entries(Object.groupBy(profile.evidenceBindings.entries,e=>e.consume??'support-only')).map(([k,v])=>[k,v.length]));
  assert.deepEqual(disposition,{'qualification-definition':13,'support-only':9,'operation-definition':10,'manuscript-definition':16,'version-definition':21,'author-definition':21,'work-definition':3,'compound-definition':4,'editorial-definition':9,'named-work-definition':22});
  const support=active.bindings.entries.filter(e=>!e.qualificationProvenance&&!e.manuscriptProvenance&&!e.versionProvenance&&!e.citationProvenance&&!e.operationProvenance&&!e.compoundProvenance&&!e.editorialProvenance);
  assert.equal(support.length,9);
  const [addition,citation,readingUncertainty,withheld,versionExclusion,groupExclusion,handUncertainty]=run.semantics.entries[0].readings;
  assert.equal(addition.linkedAttestations[0].relation.state,'unresolved');
  assert.equal(addition.linkedAttestations[0].witnessSet.state,'unresolved');
  assert.equal(citation.attestations.length,0);assert.equal(citation.citations[0].ranges.at(-1).value,'72');
  assert.equal(readingUncertainty.attestations[0].qualifications[0].meaning.state,'unresolved');
  assert.deepEqual(withheld.attestations[0].qualifications[0].meaning.candidates,[]);
  assert.equal(versionExclusion.versionExclusions[0].memberIdentity.state,'unresolved');
  assert.equal(groupExclusion.linkedAttestations[0].relation.state,'unresolved');
  assert.equal(handUncertainty.attestations[0].qualifications[0].meaning.state,'unresolved');
});

test('combined reference consumption: selective snapshot invalidation and restoration',()=>{
  const original=bind(bundle),run=runWith(original.bindings),out=verify(run,original),uses=tagUses(run);
  const targets=new Map();
  for(const {use} of uses){const location=referenceSource(use,original.registry,original.bindings);const p=location.paragraphs[0];targets.set(`${use.sourceFile}#${p.id}`,{file:use.sourceFile,id:p.id});}
  const tested=new Set();
  for(const {file,id} of targets.values()){
    const altered=structuredClone(bundle),doc=JSON.parse(altered.files[file]);
    const paragraph=doc.paragraphs.find(p=>p.id===id);assert.ok(paragraph?.runs.length);
    const runStyle=paragraph.runs[0].style;paragraph.runs[0].style=runStyle.includes('bold')?runStyle.filter(s=>s!=='bold'):[...runStyle,'bold'];
    altered.files[file]=JSON.stringify(doc);
    const changed=bind(altered),next=runWith(changed.bindings),nextUses=tagUses(next);
    assert.deepEqual(next.syntax,run.syntax);assert.equal(nextUses.length,uses.length);
    for(const [i,{use,span}] of uses.entries()){
      const affected=use.sourceFile===file&&use.paragraphIds.includes(id),newUse=nextUses[i].use;
      assert.deepEqual(nextUses[i].span,span);
      if(affected){
        tested.add(use.kind);assert.notEqual(newUse.evidenceSha256,use.evidenceSha256);assert.equal(referenceSource(use,changed.registry,changed.bindings),undefined);
        assert.deepEqual({...newUse,evidenceSha256:use.evidenceSha256},use);
      }else{assert.deepEqual(newUse,use);assert.ok(referenceSource(use,changed.registry,changed.bindings));}
    }
    assert.equal(createInterchange(run,profile,refs,context,changed.bindings).status,'invalid');
    assert.notEqual(verify(next,changed).json,out.json);
  }
  assert.deepEqual(tested,kinds);
  const forged=structuredClone(run);
  for(const use of usesIn(forged.semantics.entries))use.evidenceSha256='0'.repeat(64);
  assert.ok(usesIn(forged.semantics.entries).every(use=>!referenceSource(use,original.registry,original.bindings)));
  assert.equal(createInterchange(forged,profile,refs,context,original.bindings).status,'invalid');
  const restored=bind(bundle);assert.equal(verify(runWith(restored.bindings),restored).json,out.json);
});
