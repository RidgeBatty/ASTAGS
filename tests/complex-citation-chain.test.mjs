import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,reconstructSource,sourceText,createInterchange,validateInterchange} from '../dist/core/index.js';
import {collectAnnotations,partition} from '../web/annotations.js';
import {build59Profile} from './fixtures/build54-profile.mjs';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const profile=read('../profiles/drafts/genesis.json'),refs=[read('../profiles/drafts/genesis-references.json')];
const src=(text,role,p)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic Build 60 regression',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function run(text,p=profile){const r=runSemanticWorkbench(src('α β γ δ','main-text',p),src(text,'apparatus',p),p,refs);assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),text);return r;}
const raw=(r,x)=>sourceText(r.syntax.apparatus.source,x.span??x);
const sigla=(r,x)=>x.attestations.map(a=>raw(r,a));
function matched(text,p=profile){const r=run(text,p);assert.equal(r.syntax.apparatus.fragments[0].status,'matched',text);const e=createInterchange(r,p,refs,{mode:'api'});assert.equal(e.status,'valid',JSON.stringify(e.issues));assert.equal(validateInterchange(e.document).status,'valid');assert.deepEqual(e.document.entries,r.semantics.entries);const tags=collectAnnotations(r,p.semantics).apparatus;assert.equal(partition(r.syntax.apparatus.source,tags).map(x=>x.text).join(''),text);return [r,r.semantics.entries[0].readings[0],tags];}
test('complex citation chain after local transposition preserves locator, counter and work-continuation scopes',()=>{
 const t='α] tr post β 125 Chr VII 76 VIII 587-594 F V 231 240 Clem II 344 Clem R 33 DialAZ 7 8 11 s (sed hab 3 5) Mac 589 (sed hab 624) La';
 const [r,a,tags]=matched(t);assert.equal(a.operation.selected.value,'transposition');assert.equal(a.target.state,'unresolved');assert.deepEqual(sigla(r,a),['125','La']);assert.deepEqual(a.citations.map(c=>raw(r,c)),['Chr VII 76 VIII 587-594 F V 231 240','Clem II 344','Clem R 33','DialAZ 7 8 11 s','Mac 589']);
 const [chr,,clem,dial]=a.citations;assert.deepEqual(chr.ranges.map(x=>x.value),['VII','76','VIII','587-594']);assert.deepEqual(chr.workContinuations[0].ranges.map(x=>x.value),['V','231','240']);assert.equal(chr.workContinuations[0].authorScope.state,'unresolved');assert.equal(clem.author.state,'unresolved');assert.deepEqual(clem.author.candidates,[]);assert.deepEqual(clem.ranges.map(x=>x.value),['33']);assert.deepEqual(dial.ranges.map(x=>x.value),['7','8','11 s']);assert.ok(dial.ranges.every(x=>x.unit==='other'));
 assert.deepEqual(a.counterEvidence.map(c=>raw(r,c.preceding)),['DialAZ 7 8 11 s','Mac 589']);assert.deepEqual(a.counterEvidence.map(c=>c.locatorNotation.map(x=>raw(r,x))),[['3','5'],['624']]);assert.ok(a.counterEvidence.every(c=>c.relation.state==='unresolved'&&!c.attestations.length&&!c.citations.length));assert.ok(tags.some(x=>x.role==='citation'&&raw(r,x)==='DialAZ 7 8 11 s'&&x.details.some(d=>d.label==='Locator notation'&&d.text.includes('11 s (unit unverified)'))));assert.notEqual(run(t,build59Profile(profile)).syntax.apparatus.fragments[0].status,'matched');
});
test('nested sequence with counter evidence retains child scope and distinct later witnesses and citations',()=>{
 const t='α] β (+ γ La (sed hab 664) Bo Mac 589 (sed hab 624) Arm; om δ 72) A';
 const [r,a]=matched(t);const [b,c]=a.subreadings;assert.deepEqual(sigla(r,a),['A']);assert.deepEqual(sigla(r,b),['La','Bo','Arm']);assert.deepEqual(sigla(r,c),['72']);assert.equal(a.counterEvidence,undefined);assert.equal(c.counterEvidence,undefined);assert.deepEqual(b.citations.map(x=>raw(r,x)),['Mac 589']);assert.deepEqual(b.counterEvidence.map(x=>raw(r,x.preceding)),['La','Mac 589']);assert.deepEqual(sigla(r,b.counterEvidence[0]),['664']);assert.deepEqual(b.counterEvidence[1].locatorNotation.map(x=>raw(r,x)),['624']);assert.ok(b.counterEvidence.every(x=>x.relation.state==='unresolved'));assert.equal(b.target.state,'unresolved');assert.equal(c.target.state,'unresolved');assert.notEqual(run(t,build59Profile(profile)).syntax.apparatus.fragments[0].status,'matched');
 const [r2,d]=matched('α] β (γ DialAZ 7 8 11 ss (sed hab 3 5) Mac 589 (sed hab 624) La) A');const [e]=d.subreadings;assert.deepEqual(sigla(r2,d),['A']);assert.deepEqual(sigla(r2,e),['La']);assert.deepEqual(e.citations.map(x=>raw(r2,x)),['DialAZ 7 8 11 ss','Mac 589']);assert.deepEqual(e.counterEvidence.map(c=>c.locatorNotation.map(x=>raw(r2,x))),[['3','5'],['624']]);
});
test('profile owns the added notation; malformed or unattested suffixes and counter scopes remain unsupported',()=>{
 for(const t of ['α] β Clem XYZ 33','α] β DialAZ 7 11 sss (sed hab 3 5)','α] β DialAZ 7 11 s (sed hab XYZ)','α] β (γ La (sed hab 125 (sed hab 664)) Bo) A','α] β (γ Mac 589 (sed hab 624) 125) A'])assert.notEqual(run(t).syntax.apparatus.fragments[0].status,'matched',t);
 const p=structuredClone(profile);p.grammar.rules.find(r=>r.name==='spaced-citation-author').alternatives[0][2].literal='Z';const [r,a]=matched('α] β Clem Z 33',p);assert.equal(raw(r,a.citations[0]),'Clem Z 33');assert.equal(a.citations[0].author.state,'unresolved');assert.notEqual(run('α] β Clem R 33',p).syntax.apparatus.fragments[0].status,'matched');
});
