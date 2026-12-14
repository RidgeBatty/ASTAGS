import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,sourceText,reconstructSource,createInterchange,validateInterchange,bindStructuralRoles} from '../dist/core/index.js';
import {collectAnnotations,partition} from '../web/annotations.js';
import {build70Profile} from './fixtures/build54-profile.mjs';
const json=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url)));
const p=json('profiles/drafts/genesis.json'),refs=[json('profiles/drafts/genesis-references.json')],structural=bindStructuralRoles(json('profiles/drafts/genesis-structural-roles.json'),p);
const doc=(text,role,profile)=>ingestText(text,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic M04-P02',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function run(text,profile=p){const r=runSemanticWorkbench(doc('α β γ','main-text',profile),doc(text,'apparatus',profile),profile,refs);assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),text);return r;}
const raw=(r,x)=>sourceText(r.syntax.apparatus.source,x.span??x);
function matched(text){const r=run(text);assert.equal(r.syntax.apparatus.fragments[0].status,'matched',text);assert.notEqual(r.semantics.status,'failed');const e=createInterchange(r,p,refs,{mode:'api'});assert.equal(e.status,'valid',JSON.stringify(e.issues));assert.equal(validateInterchange(e.document).status,'valid');assert.equal(partition(r.syntax.apparatus.source,collectAnnotations(r,p.semantics,structural,p).apparatus).map(x=>x.text).join(''),text);assert.notEqual(run(text,build70Profile(p)).syntax.apparatus.fragments[0].status,'matched',text);return [r,r.semantics.entries[0].readings[0]];}
test('written compound version sigla remain whole unresolved identities, not individual positive members',()=>{
 const [r,a]=matched('α] β LaCE AethP');assert.deepEqual(a.attestations.map(x=>raw(r,x)),['LaCE','AethP']);assert.ok(a.attestations.every(x=>x.witness.state==='unresolved'&&!x.witness.candidates.length&&x.availability.state==='unresolved'));assert.equal(a.citations.length,0);
 for(const t of ['α] β LaXYZ','α] β AethZZ','α] β Eust'])assert.notEqual(run(t).syntax.apparatus.fragments[0].status,'matched',t);
});
test('a local omission with a bare patristic source does not become parent evidence',()=>{
 const [r,a]=matched('α] + β (> Eust) γ 125');assert.deepEqual(a.textSpans.map(x=>raw(r,x)),['β','γ']);assert.deepEqual(a.attestations.map(x=>raw(r,x)),['125']);assert.equal(a.citations.length,0);const [b]=a.subreadings;assert.equal(b.operation.selected.value,'omission');assert.equal(b.nestedScope.state,'unresolved');assert.equal(b.target.state,'unresolved');assert.deepEqual(b.attestations,[]);assert.deepEqual(b.citations.map(x=>raw(r,x)),['Eust']);assert.deepEqual(b.citations[0].ranges,[]);assert.equal(b.citations[0].author.state,'unresolved');assert.equal(b.citations[0].author.candidates[0].value.id.localId,'Eust');
 for(const t of ['α] β (> XYZ) 125','α] β (> Eust 125) 664','α] β (Eust) 125'])assert.notEqual(run(t).syntax.apparatus.fragments[0].status,'matched',t);
});
test('spaced connectors and correction keep original local witness spans without inferring membership or hand',()=>{
 const [r,a]=matched('om α 125- 664-761 * (c pr m) 108 AethP');assert.deepEqual(a.attestations.map(x=>raw(r,x)),['108','AethP']);const [link]=a.linkedAttestations;assert.equal(raw(r,link),'125- 664-761 * (c pr m)');assert.equal(link.relation.state,'unresolved');assert.deepEqual(link.parts.map(x=>raw(r,x)),['125','664','761 * (c pr m)']);assert.deepEqual(link.parts[2].qualifications.map(x=>raw(r,x)),[' * (c pr m)']);assert.equal(link.parts[2].qualifications[0].meaning.state,'unresolved');
 for(const t of ['α] β 125-','α] β 125- XYZ','α] β 125 * (c pr XYZ)','α] β 125 - 664'])assert.notEqual(run(t).syntax.apparatus.fragments[0].status,'matched',t);
});
test('marked Philo alternative is citation-local unresolved notation, never Greek witness support',()=>{
 const text='α] β Phil III 1.2ap (γ (x+)GHP(-x); sed hab pap) ↓';const [r,a]=matched(text);assert.deepEqual(a.textSpans.map(x=>raw(r,x)),['β']);assert.deepEqual(a.attestations,[]);assert.equal(a.counterEvidence,undefined);assert.deepEqual(a.citations.map(x=>raw(r,x)),['Phil III 1.2ap']);assert.deepEqual(a.citations[0].ranges.map(x=>[x.value,x.unit]),[['III','other'],['1.2','other']]);const [note,arrow]=a.contextualNotes;assert.equal(raw(r,note),'(γ (x+)GHP(-x); sed hab pap)');assert.equal(note.meaning.state,'unresolved');assert.equal(note.meaning.candidates[0].value,'local-patristic-source-alternative');assert.equal(raw(r,arrow),'↓');assert.equal(arrow.meaning.state,'ambiguous');assert.deepEqual(arrow.meaning.candidates.map(x=>x.value),['metobelus','apparatus-II-reference']);const tags=collectAnnotations(r,p.semantics,structural,p).apparatus;assert.ok(tags.some(t=>t.role==='note'&&raw(r,t)==='↓'&&!t.lexicalOnly));assert.ok(!tags.some(t=>t.role==='witness'));
 for(const t of [text.replace('Phil','Tht'),text.replace('GHP','XYZ'),text.replace('(-x)','(-y)'),text.replace('pap','125'),text.replace('; sed hab pap',''),text.replace('(-x);','(-x;')])assert.notEqual(run(t).syntax.apparatus.fragments[0].status,'matched',t);
});
