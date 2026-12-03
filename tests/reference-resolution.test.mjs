import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,createInterchange,loadReferenceDataset,resolveReferenceIdentity,makeSpan} from '../dist/core/index.js';
import {evaluateReferenceCases} from '../benchmark/reference-metrics.mjs';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url)));
const profile=read('../profiles/drafts/genesis.json'),refs=read('../profiles/drafts/genesis-references.json');
function doc(text,role,p=profile){return ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic test',rights:'synthetic'},formatting:{status:'not-provided'}}).source;}
function run(text,p=profile,d=[refs],at){return runSemanticWorkbench(doc('α','main-text',p),doc(text,'apparatus',p),p,d,at);}
const rd=r=>r.semantics.entries[0].readings[0];
const api={mode:'api'};
const id=(kind,localId)=>({edition:profile.edition,kind,localId});
test('reference engineering benchmark pins exact candidate identities, units, qualification status and valid interchange',()=>{
 const report=evaluateReferenceCases(read('../benchmark/reference-cases.json'),profile);
 assert.equal(report.counts.cases,27);assert.equal(report.counts.fullMatches,27);assert.equal(report.counts.observationMatches,51);assert.equal(report.counts.falseResolutions,0);
});
test('scope filtering excludes out-of-passage conflicts, keeps unknown-scope alternatives and merges corroboration across declared datasets',()=>{
 const main=doc('A','apparatus'),span=makeSpan(main,0,1),at={edition:profile.edition,work:'Genesis',chapter:'1',verse:'2'};
 const assertion=(local,scope,status='reviewed')=>({siglum:'A',witness:{kind:'manuscript',id:id('manuscript',local)},status,source:'synthetic assertion',...(status==='reviewed'?{reviewer:'synthetic reviewer'}:{}),scope});
 const d=(name,assertions)=>({id:name,version:'1',edition:profile.edition,assertions});
 const a=d('a',[assertion('one',{kind:'interval',from:at,through:at}),assertion('old',{kind:'interval',from:{...at,verse:'1'},through:{...at,verse:'1'}})]),b=d('b',[assertion('one',{kind:'edition-wide'})]);
 const ctx={datasets:[a,b],declarations:[{id:'a',version:'1'},{id:'b',version:'1'}],profileStatus:'draft',passage:at};
 const w=resolveReferenceIdentity('A',span,'witness',ctx);assert.equal(w.state,'resolved');assert.equal(w.selected.value.id.localId,'one');assert.deepEqual(w.selected.evidence.map(e=>e.authority.id),['a','b']);
 assert.equal(resolveReferenceIdentity('A',span,'witness',{...ctx,datasets:[a]}).state,'unresolved');
 assert.equal(resolveReferenceIdentity('A',span,'witness',{...ctx,passage:undefined}).state,'ambiguous');
 assert.equal(resolveReferenceIdentity('A',span,'witness',{...ctx,passage:{...at,chapter:'wrong'}}).state,'unresolved');
});
test('Genesis bibliographic draft is source-backed but not silently approved or used to assign unknown locators',()=>{
 assert.equal(refs.works.length,31);assert.ok(refs.works.every(w=>w.status==='draft'&&w.source.startsWith('Genesis introduction')&&!w.reviewer));
 assert.ok(refs.assertions.every(a=>a.status==='draft'));
 const r=run('α] β LatAug Gen c Man I 24');const c=rd(r).citations[0];assert.equal(c.author.state,'unresolved');assert.equal(c.work.state,'unresolved');assert.equal(c.work.candidates[0].value.localId,'augustine-gen-c-man');assert.deepEqual(c.ranges.map(r=>r.unit),['other','other']);assert.equal(createInterchange(r,profile,[refs],api).status,'valid');
 const t=rd(run('α] β Tht I 169 III 72')).citations[0];assert.equal(t.work.candidates[0].value.localId,'theodoret-pg');assert.deepEqual(t.ranges.map(r=>r.unit),['volume','page','volume','page']);
 const a=rd(run('α] β Aug Serm I 24')).citations[0];assert.equal(a.work.state,'ambiguous');assert.equal(a.work.candidates.length,2);
 const q=rd(run('α] β A*')).attestations[0];assert.equal(q.qualifications[0].meaning.state,'unresolved');assert.equal(q.qualifications[0].meaning.candidates[0].value,'original-hand');assert.equal(q.availability.state,'unresolved');
});
test('malformed bibliography/review configuration fails closed, including foreign ids and unsupported units',()=>{
 for(const mutate of [d=>d.works[0].author.kind='manuscript',d=>d.works[0].work.edition.version='foreign',d=>{d.works[0].status='reviewed';delete d.works[0].reviewer;},d=>d.works[0].rangeUnits={first:'column',second:'page'},d=>d.works[0].notation='',d=>d.works[0].scope={kind:'interval',from:{edition:profile.edition,work:'Genesis',chapter:'2',verse:'1'},through:{edition:profile.edition,work:'Genesis',chapter:'1',verse:'1'}}]){
  const d=structuredClone(refs);mutate(d);assert.throws(()=>loadReferenceDataset(JSON.stringify(d),profile.edition,profile.references));assert.equal(run('α] β A',profile,[d]).semantics.status,'failed');
 }
 const p=structuredClone(profile);p.semantics.qualificationMeanings[0].status='reviewed';assert.equal(run('α] β A*',p).semantics.status,'failed');
});
test('interchange rejects forged work selection, changed locator units, missing provenance, and promoted draft qualification',()=>{
 const r=run('α] β LatAug Gen c Man I 24');
 for(const mutate of [c=>c.work={state:'resolved',selected:c.work.candidates[0]},c=>c.work.candidates[0].value.localId='forged-work',c=>c.ranges[1].unit='page',c=>delete c.work,c=>c.work.candidates[0].evidence[0].description='forged']){
  const changed=structuredClone(r);mutate(rd(changed).citations[0]);assert.equal(createInterchange(changed,profile,[refs],api).status,'invalid');
 }
 const q=run('α] β A*'),m=rd(q).attestations[0].qualifications[0];m.meaning={state:'resolved',selected:m.meaning.candidates[0]};assert.equal(createInterchange(q,profile,[refs],api).status,'invalid');
});
