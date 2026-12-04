import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,reconstructSource,sourceText,createInterchange,validateInterchange} from '../dist/core/index.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const profile=read('../profiles/drafts/genesis.json'),refs=[read('../profiles/drafts/genesis-references.json')];
const src=(text,role,p)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic test',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function run(text,main='α β γ α',p=profile){const r=runSemanticWorkbench(src(main,'main-text',p),src(text,'apparatus',p),p,refs);assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),text);return r;}
const raw=(r,x)=>sourceText(r.syntax.apparatus.source,x.span??x);
function matched(text,main,p){const r=run(text,main,p);assert.equal(r.syntax.apparatus.fragments[0].status,'matched',text);assert.notEqual(r.semantics.status,'failed');const e=createInterchange(r,p??profile,refs,{mode:'api'});assert.equal(e.status,'valid',JSON.stringify(e.issues));assert.equal(validateInterchange(e.document).status,'valid');return [r,r.semantics.entries[0],r.semantics.entries[0].readings[0]];}
const unsupported=text=>assert.notEqual(run(text).syntax.apparatus.fragments[0].status,'matched',text);
test('bounded Latin reading forms preserve written text without inferring Greek equivalents or default substitution',()=>{
 const [r,e,a]=matched('α] maris LaC; + omnia Aug Serm 3','α');assert.equal(a.operation.state,'unresolved');assert.equal(a.variantNotation.expansion.state,'unresolved');assert.deepEqual(a.textSpans.map(s=>raw(r,s)),['maris']);assert.equal(a.attestations[0].witness.candidates[0].value.kind,'version');const b=e.readings[1];assert.equal(b.operation.selected.value,'addition');assert.equal(b.variantNotation.expansion.state,'unresolved');assert.deepEqual(b.attestations,[]);assert.equal(b.citations.length,1);
 const [,,c]=matched('α] pr terrae BoK','α');assert.equal(c.operation.selected.value,'addition');assert.equal(c.variantNotation.expansion.state,'unresolved');
 for(const t of ['α] aquae 125','α] foo LaC','aquae LaC','α] aquae LaC 125'])unsupported(t);
});
test('local full Greek alternatives and operators keep their evidence distinct from outer readings',()=>{
 const [r,,a]=matched('α] β (+ γ 125) 664','α');assert.deepEqual(a.textSpans.map(s=>raw(r,s)),['β']);assert.deepEqual(a.attestations.map(x=>raw(r,x)),['664']);assert.equal(a.variantNotation.expansion.state,'unresolved');const b=a.subreadings[0];assert.equal(b.operation.selected.value,'addition');assert.equal(b.target.state,'unresolved');assert.equal(b.nestedScope.state,'unresolved');assert.deepEqual(b.attestations.map(x=>raw(r,x)),['125']);
 const [r2,,c]=matched('α] β (γ 125) δ 664','α');assert.deepEqual(c.textSpans.map(s=>raw(r2,s)),['β','δ']);assert.equal(c.subreadings[0].operation.state,'unresolved');
 const [,,d]=matched('α] β (> 125) 664','α');assert.equal(d.subreadings[0].operation.selected.value,'omission');assert.equal(d.subreadings[0].target.state,'unresolved');unsupported('α] β (γ 125)');
});
test('mixed ordinary and work-specific citation sequences retain independent locator scope',()=>{
 const [r,,a]=matched('α] β Chr VII 61 F V 391 F VI 137','α');assert.deepEqual(a.attestations,[]);const c=a.citations[0];assert.deepEqual(c.ranges.map(x=>x.value),['VII','61']);assert.deepEqual(c.workContinuations.map(x=>x.workNotation.map(s=>raw(r,s))),[['F'],['F']]);assert.deepEqual(c.workContinuations.map(x=>x.ranges.map(v=>v.value)),[['V','391'],['VI','137']]);assert.ok(c.workContinuations.every(x=>x.authorScope.state==='unresolved'&&x.ranges.every(v=>v.unit==='other')));
});
test('compound and bar qualifications preserve exact local notation and uncertainty',()=>{
 const [r,,a]=matched('α] β 125c pr m(vid) 664 (||) 75(|)','α');assert.equal(a.attestations.length,3);assert.deepEqual(a.attestations.flatMap(x=>x.qualifications.map(q=>raw(r,q))),['c pr m(vid)',' (||)','(|)']);assert.ok(a.attestations.every(x=>x.qualifications.every(q=>q.meaning.state==='unresolved')));
});
test('double dash range and repeated occurrence syntax are distinguished without inventing target scope',()=>{
 const [r,e]=matched('α -- γ] δ 125','α β γ');assert.equal(e.lemma.target.state,'resolved');assert.equal(raw(r,e.lemma),'α -- γ');
 const [r2,e2,a]=matched('om α 1o 2o 125');assert.equal(e2.lemma.target.state,'unresolved');assert.equal(a.operation.selected.value,'omission');assert.equal(raw(r2,e2.lemma),'α 1o 2o');
 const ambiguous=run('α] β Aeth-C','α');assert.equal(ambiguous.syntax.apparatus.fragments[0].status,'ambiguous');assert.equal(ambiguous.semantics.entries.length,0);
});
test('foreign reading role is configured, and invalid semantic mappings fail closed',()=>{
 const p=structuredClone(profile);p.semantics.foreignVariantRule='missing';assert.equal(run('α] β 125','α',p).semantics.status,'failed');const q=structuredClone(profile);q.semantics.foreignVariantRule=q.semantics.variantRule;assert.equal(run('α] β 125','α',q).semantics.status,'failed');
});
