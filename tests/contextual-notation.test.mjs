import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,sourceText,reconstructSource,diagnosticExport} from '../dist/core/index.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const profile=read('../profiles/drafts/genesis.json'),refs=read('../profiles/drafts/genesis-references.json');
const source=(text,role,p)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic test',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function run(main,app,p=profile){const r=runSemanticWorkbench(source(main,'main-text',p),source(app,'apparatus',p),p,[refs]);assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),app);return r;}
const entry=r=>r.semantics.entries[0];
const reading=r=>entry(r).readings[0];
const raw=(r,s)=>sourceText(r.syntax.apparatus.source,s);
const matched=r=>assert.equal(r.syntax.apparatus.fragments[0].status,'matched');
const unresolved=x=>{assert.equal(x.state,'unresolved');assert.ok(!('selected' in x));};
test('homoioteleuton is an omission with separate repeated anchors and deletion scope; cross-verse targets remain unresolved',()=>{
 for(const a of ['α 1o◠2o 125','α 1o ◠ 2o 125','α 1o◠(2)1o 125','α ◠ (2) 125']){const r=run('α β α',a);matched(r);if(a.includes('('))unresolved(entry(r).lemma.target);else{assert.deepEqual(entry(r).lemma.target.selected.value.segments.map(s=>[s.start,s.end]),[[0,1],[4,5]]);assert.deepEqual(reading(r).target.selected.value.segments.map(s=>[s.start,s.end]),[[0,3]]);}assert.equal(reading(r).operation.selected.value,'omission');assert.equal(reading(r).omissionCause.selected.value,'homoioteleuton');assert.equal(raw(r,reading(r).omissionCause.selected.evidence[0].span),'◠');assert.deepEqual(reading(r).textSpans,[]);assert.equal(reading(r).attestations.length,1);}
 for(const a of ['α 1o◠ 125','init ◠ (2) 125','α 1o◠(2 125','α 1o◠2o XYZ'])assert.notEqual(run('α β α',a).syntax.apparatus.fragments[0].status,'matched');
 const ordinary=run('α β γ','om α — γ 125');assert.equal(entry(ordinary).lemma.target.state,'resolved');assert.equal(reading(ordinary).omissionCause,undefined);
});
test('boundary and unexpandable abbreviated lemmas remain explicit without manufactured targets',()=>{
 for(const a of ['init] pr β 125','fin] + β 125','om init — γ 125','om α — fin 125','α. γ] β 125','om α — γ. 125']){const r=run('α β γ',a);matched(r);assert.equal(entry(r).lemma.notation,'explicit');unresolved(entry(r).lemma.target);}
 const r=run('α β γ','α. γ] β 125');assert.match(entry(r).lemma.target.reason,/Abbreviated/);assert.equal(raw(r,entry(r).lemma.span),'α. γ');
});
test('prepend maps to addition before target, while an ordinary plus does not assert placement',()=>{
 const r=run('α β','β] pr γ 125');matched(r);assert.equal(entry(r).lemma.target.state,'resolved');assert.equal(reading(r).operation.selected.value,'addition');assert.equal(reading(r).placement.selected.value,'before');assert.equal(raw(r,reading(r).placement.selected.evidence[0].span),'pr');assert.equal(raw(r,reading(r).textSpans[0]),'γ');assert.equal(reading(run('β','β] + γ 125')).placement,undefined);
});
test('agreement targets are preserved separately from positive attestations, scope remains unresolved',()=>{
 for(const a of ['α] β 125 = Ald Sixt','om α 125 = 𝔐','β 125 = Compl','α 1o◠2o 125 = 𝔐']){const r=run('α β α',a);matched(r);const rd=reading(r);assert.equal(rd.attestations.length,1);assert.equal(rd.agreements.length,1);assert.equal(rd.agreements[0].meaning.selected.value,'agreement');unresolved(rd.agreements[0].scope);assert.equal(rd.agreements[0].targets.map(s=>raw(r,s)).join(' '),a.split(' = ')[1]);assert.equal(r.semantics.status,'partial');const exportRun=JSON.parse(diagnosticExport(r,profile,[refs],{mode:'api'}));assert.deepEqual(exportRun.run.semantics.entries[0].readings[0].agreements,rd.agreements);}
 for(const a of ['α] β 125 = XYZ','α] β 125 = 664','α] β = Ald','α] β 125 = Ald 664'])assert.notEqual(run('α',a).syntax.apparatus.fragments[0].status,'matched');
});
test('source-specific single-locator citations never turn their locator into a manuscript',()=>{
 const r=run('α','α] β 125 Procop 64 LaC');matched(r);const rd=reading(r);assert.deepEqual(rd.attestations.map(a=>raw(r,a.span)),['125','LaC']);assert.deepEqual(rd.citations[0].ranges.map(x=>[x.value,x.unit]),[['64','other']]);assert.equal(rd.citations[0].author.candidates[0].value.id.localId,'Procop');
 for(const a of ['α] β Ios 27','α] β Procop 64 125','α] β XYZ 64'])assert.notEqual(run('α',a).syntax.apparatus.fragments[0].status,'matched');
});
test('arc symbol and prepend placement are profile-owned; invalid new mappings fail closed',()=>{
 const p=structuredClone(profile);p.grammar.rules.find(r=>r.name==='arc-sign').alternatives[0][0].ruleId='division';p.grammar.rules.find(r=>r.name==='prepend').alternatives[0][0].literal='pre';p.semantics.operations.find(o=>o.rule==='prepend').placement='after';
 const arc=run('α β α','α 1o÷2o 125',p);matched(arc);assert.equal(reading(arc).omissionCause.selected.value,'homoioteleuton');assert.equal(run('α β α','α 1o◠2o 125',p).syntax.apparatus.fragments[0].status,'unmatched');assert.equal(reading(run('α','α] pre β 125',p)).placement.selected.value,'after');
 for(const mutate of [p=>p.semantics.arcOmission.markerRule='variant',p=>p.semantics.agreement.targetRule='missing',p=>p.semantics.lemmaForms.boundaryRule='variant',p=>p.semantics.operations.find(o=>o.rule==='prepend').placement='somewhere',p=>p.semantics.citation.singleAuthorRule='citation-author']){const invalid=structuredClone(profile);mutate(invalid);assert.equal(run('α','α] β 125',invalid).semantics.status,'failed');}
});
