import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,sourceText,reconstructSource,diagnosticExport} from '../dist/core/index.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const profile=read('../profiles/drafts/genesis.json'),refs=read('../profiles/drafts/genesis-references.json');
const source=(text,role,p)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic test',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
const run=(main,app,p=profile)=>{const r=runSemanticWorkbench(source(main,'main-text',p),source(app,'apparatus',p),p,[refs]);assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),app);return r;};
const e=r=>r.semantics.entries[0];
const target=r=>e(r).lemma.target;
const at=r=>target(r).selected.value.segments[0];
const raw=(r,s)=>sourceText(r.syntax.mainText,s);
test('ordinal and last occurrence select an exact occurrence; invalid/unavailable markers never select',()=>{
 for(const [marker,start] of [['1o',0],['2o',4],['ult',8]]){const r=run('α β α γ α',`α ${marker}] δ 125`);assert.equal(r.syntax.status,'complete');assert.equal(at(r).start,start);assert.ok(target(r).selected.evidence.some(x=>x.description.includes('Explicit occurrence selection')));}
 for(const marker of ['0o','4o','999999999999999999999o'])assert.equal(target(run('α β α',`α ${marker}] δ 125`)).state,'unresolved');
 assert.equal(target(run('α β α','α] δ 125')).state,'ambiguous');
});
test('accent and case guard is candidate generation, not a normalization proof',()=>{
 const r=run('καὶ καί καί','καί 2o] δε 125');assert.equal(target(r).state,'unresolved');assert.deepEqual(target(r).candidates.map(c=>c.value.segments[0].start),[8,4]);
 const q=run('Καί καί','καί 1o] δε 125');assert.equal(target(q).state,'unresolved');assert.ok(!('selected' in target(q)));
 assert.equal(at(run('καὶ καί','καί ult] δε 125')).start,4);
 const missing=run('καὶ','καί 1o] δε 125');assert.equal(target(missing).state,'unresolved');assert.equal(target(missing).candidates.length,1);
});
test('inclusive ranges support independently qualified endpoints and retain ambiguity',()=>{
 const r=run('α β α, γ δ γ','α 2o — γ 1o] ε 125');assert.equal(raw(r,at(r)),'α, γ');
 const q=run('α β γ','α - γ] δ 125');assert.equal(raw(q,at(q)),'α β γ');
 assert.equal(target(run('α β α γ','α — γ] δ 125')).state,'ambiguous');
 assert.equal(target(run('γ β α','α — γ] δ 125')).state,'unresolved');
 assert.equal(target(run('α β','α — γ] δ 125')).state,'unresolved');
 assert.equal(target(run('α β α γ','α 3o — γ] δ 125')).state,'unresolved');
});
test('standalone omission has an explicit target, omission operation and no variant text',()=>{
 const r=run('α β α','om α 2o 125 A');assert.equal(r.syntax.status,'complete');assert.equal(e(r).lemma.notation,'explicit');assert.equal(at(r).start,4);const [rd]=e(r).readings;assert.equal(rd.operation.selected.value,'omission');assert.deepEqual(rd.textSpans,[]);assert.equal(rd.attestations.length,2);
 const q=run('α β γ','om α — γ 125');assert.equal(raw(q,at(q)),'α β γ');
 assert.equal(run('α','om α').syntax.apparatus.fragments[0].status,'unmatched');
});
test('implicit reading does not manufacture a lemma or operation, even beside a matched explicit entry',()=>{
 const r=run('α β','α] γ 125 | δ 664');assert.equal(r.syntax.status,'complete');assert.equal(r.semantics.entries.length,2);const second=r.semantics.entries[1];assert.equal(second.lemma.notation,'implicit');assert.equal(second.lemma.span.start,second.lemma.span.end);assert.equal(second.lemma.target.state,'unresolved');assert.equal(second.readings[0].operation.state,'unresolved');assert.equal(sourceText(r.syntax.apparatus.source,second.readings[0].textSpans[0]),'δ');assert.equal(r.semantics.status,'partial');
 assert.equal(run('α','β XYZ').semantics.entries.length,0);assert.equal(run('α','β 125; γ 664').semantics.entries.length,0);
 const x=JSON.parse(diagnosticExport(r,profile,[refs],{mode:'api'}));assert.equal(x.run.semantics.entries[1].lemma.notation,'implicit');
});
test('profile owns occurrence notation and validates role mappings',()=>{
 const p=structuredClone(profile);p.grammar.rules.find(r=>r.name==='occurrence').alternatives[0][1].literal='th';p.semantics.lemmaForms.ordinalSuffix='th';assert.equal(at(run('α β α','α 2th] δ 125',p)).start,4);assert.equal(run('α β α','α 2o] δ 125',p).syntax.apparatus.fragments[0].status,'unmatched');
 const invalid=structuredClone(profile);invalid.semantics.lemmaForms.rangeRule='variant';assert.equal(run('α','α] β 125',invalid).semantics.status,'failed');
 const wrong=structuredClone(profile);wrong.semantics.lemmaForms.comparisonCheck='unknown';assert.equal(run('α','α] β 125',wrong).semantics.status,'failed');
});
