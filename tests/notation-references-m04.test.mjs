import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,sourceText,reconstructSource,createInterchange,validateInterchange,bindStructuralRoles} from '../dist/core/index.js';
import {collectAnnotations,partition} from '../web/annotations.js';
import {build71Profile} from './fixtures/build54-profile.mjs';
const json=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url)));
const p=json('profiles/drafts/genesis.json'),refs=[json('profiles/drafts/genesis-references.json')],structural=bindStructuralRoles(json('profiles/drafts/genesis-structural-roles.json'),p);
const doc=(text,role,profile)=>ingestText(text,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic M04-P03',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function run(text,profile=p){const r=runSemanticWorkbench(doc('α β γ','main-text',profile),doc(text,'apparatus',profile),profile,refs);assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),text);return r;}
const raw=(r,x)=>sourceText(r.syntax.apparatus.source,x.span??x);
function matched(text){const r=run(text);assert.equal(r.syntax.apparatus.fragments[0].status,'matched',text);assert.notEqual(r.semantics.status,'failed');const e=createInterchange(r,p,refs,{mode:'api'});assert.equal(e.status,'valid',JSON.stringify(e.issues));assert.equal(validateInterchange(e.document).status,'valid');assert.equal(partition(r.syntax.apparatus.source,collectAnnotations(r,p.semantics,structural,p).apparatus).map(x=>x.text).join(''),text);assert.notEqual(run(text,build71Profile(p)).syntax.apparatus.fragments[0].status,'matched',text);return [r,r.semantics.entries[0].readings[0]];}
test('Ethiopic sigla remain case-sensitive whole unresolved witnesses',()=>{
 const [r,a]=matched('α] β AethM Aethp');assert.deepEqual(a.attestations.map(x=>raw(r,x)),['AethM','Aethp']);assert.ok(a.attestations.every(x=>x.witness.state==='unresolved'&&!x.witness.candidates.length&&x.availability.state==='unresolved'));
 for(const t of ['α] β Aethm','α] β AethXYZ'])assert.notEqual(run(t).syntax.apparatus.fragments[0].status,'matched',t);
});
test('Latin citation forms preserve citation-local locators and bare source',()=>{
 const [r,a]=matched('α] β DialTA 78v LatPsPhil XV 6 MissMoz');assert.deepEqual(a.citations.map(x=>raw(r,x)),['DialTA 78v','LatPsPhil XV 6','MissMoz']);assert.deepEqual(a.attestations,[]);assert.deepEqual(a.citations[1].ranges.map(x=>[x.value,x.unit]),[['XV','other'],['6','other']]);assert.deepEqual(a.citations[2].ranges,[]);assert.ok(a.citations.slice(1).every(x=>x.author.state==='unresolved'));
 for(const t of ['α] β MissMoz 125','α] β LatPsPhil XYZ 6'])assert.notEqual(run(t).syntax.apparatus.fragments[0].status,'matched',t);
});
test('balanced conjectural letters remain unresolved rather than reconstructing variant text',()=>{
 for(const word of ['β[γ]','[β]γ','β[γ]δ']){const [r,a]=matched(`α] ${word} 125`);assert.deepEqual(a.variantNotation.spans.map(x=>raw(r,x)),[word]);assert.equal(a.variantNotation.expansion.state,"unresolved");}
 for(const t of ['α] β[γ 125','α] β[] 125','α] β[12] 125'])assert.notEqual(run(t).syntax.apparatus.fragments[0].status,'matched',t);
});
test('physical loss and compressed cross-passage locators do not imply omission or aligned targets',()=>{
 const [r,a]=matched('[α]β’ — 38 γ] absc 246');assert.equal(a.operation.selected.value,'other');assert.equal(a.target.state,'unresolved');assert.equal(r.semantics.entries[0].lemma.target.state,'unresolved');assert.deepEqual(a.attestations.map(x=>raw(r,x)),['246']);
 const [s]=matched('α — (25) γ] β 125');assert.equal(s.semantics.entries[0].lemma.target.state,'unresolved');
 assert.notEqual(run('α] absc Aeth').syntax.apparatus.fragments[0].status,'matched');
});
