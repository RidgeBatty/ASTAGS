import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,reconstructSource,sourceText,createInterchange,validateInterchange} from '../dist/core/index.js';
import {collectAnnotations,partition} from '../web/annotations.js';
import {build60Profile} from './fixtures/build54-profile.mjs';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const profile=read('../profiles/drafts/genesis.json'),refs=[read('../profiles/drafts/genesis-references.json')];
const src=(text,role,p)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic Build 61 test',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function run(text,p=profile){const r=runSemanticWorkbench(src('α β γ δ','main-text',p),src(text,'apparatus',p),p,refs);assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),text);return r;}
const raw=(r,x)=>sourceText(r.syntax.apparatus.source,x.span??x);
const sigla=(r,x)=>x.attestations.map(a=>raw(r,a));
function matched(text,p=profile){const r=run(text,p);assert.equal(r.syntax.apparatus.fragments[0].status,'matched',text);const e=createInterchange(r,p,refs,{mode:'api'});assert.equal(e.status,'valid',JSON.stringify(e.issues));assert.equal(validateInterchange(e.document).status,'valid');assert.deepEqual(e.document.entries,r.semantics.entries);const tags=collectAnnotations(r,p.semantics).apparatus;assert.equal(partition(r.syntax.apparatus.source,tags).map(x=>x.text).join(''),text);return [r,r.semantics.entries[0],r.semantics.entries[0].readings[0]];}
test('written discontinuous lemma and Latin variant retain exact ellipses and independent counter evidence',()=>{
 const t='α ... γ] diem ... noctem La (sed hab cod 111 Aug passim Ruf Gen I 17)';
 const [r,e,a]=matched(t);assert.equal(raw(r,e.lemma),'α ... γ');assert.equal(e.lemma.target.state,'unresolved');assert.deepEqual(e.lemma.target.candidates,[]);assert.equal(a.operation.state,'unresolved');assert.deepEqual(a.textSpans.map(s=>raw(r,s)),['diem ... noctem']);assert.equal(a.variantNotation.expansion.state,'unresolved');assert.deepEqual(sigla(r,a),['La']);assert.deepEqual(a.citations,[]);const [c]=a.counterEvidence;assert.equal(raw(r,c.preceding),'La');assert.deepEqual(sigla(r,c),['cod 111']);assert.deepEqual(c.citations.map(x=>raw(r,x)),['Aug passim','Ruf Gen I 17']);assert.equal(c.relation.state,'unresolved');assert.deepEqual(c.locatorNotation,[]);assert.notEqual(run(t,build60Profile(profile)).syntax.apparatus.fragments[0].status,'matched');
 const [,l]=matched('α ... γ] β 125');assert.equal(l.lemma.target.state,'unresolved');
});
test('positive prefix before nested counter evidence stays in child scope',()=>{
 for(const t of ['α] β (γ 125 La (sed hab 664)) A','α] β (γ 125 La (sed hab 664) Bo) A']){const [r,,a]=matched(t);const [b]=a.subreadings;assert.deepEqual(sigla(r,a),['A']);assert.deepEqual(sigla(r,b),t.includes('Bo')?['125','La','Bo']:['125','La']);assert.equal(a.counterEvidence,undefined);assert.equal(b.target.state,'unresolved');const [c]=b.counterEvidence;assert.equal(raw(r,c.preceding),'La');assert.deepEqual(sigla(r,c),['664']);assert.equal(c.relation.state,'unresolved');assert.notEqual(run(t,build60Profile(profile)).syntax.apparatus.fragments[0].status,'matched');}
 const [r,,a]=matched('α] β (γ 125 72 Mac 589 (sed hab 624) La) A');const [b]=a.subreadings;assert.deepEqual(sigla(r,b),['125','72','La']);assert.deepEqual(b.citations.map(c=>raw(r,c)),['Mac 589']);assert.deepEqual(b.counterEvidence[0].locatorNotation.map(x=>raw(r,x)),['624']);assert.deepEqual(sigla(r,b.counterEvidence[0]),[]);
});
test('no source repairs, broad Latin recognition or new citation-number fallback',()=>{
 for(const t of ['α .. γ] diem ... noctem La','α ... γ] diem .. noctem La','α ... γ] diem ... noctem 125','α] β (γ 125 La (sed hab 664) Bo A','α] β (γ 125 72 Mac 589 (sed hab 624) 125) A','α ... γ] foo ... bar La'])assert.notEqual(run(t).syntax.apparatus.fragments[0].status,'matched',t);
 const p=structuredClone(profile);p.grammar.rules.find(x=>x.name==='written-ellipsis').alternatives[0].pop();assert.notEqual(run('α ... γ] diem ... noctem La',p).syntax.apparatus.fragments[0].status,'matched');matched('α .. γ] diem .. noctem La',p);
});
