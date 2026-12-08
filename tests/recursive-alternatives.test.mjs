import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,reconstructSource,sourceText,createInterchange,validateInterchange} from '../dist/core/index.js';
import {collectAnnotations,partition} from '../web/annotations.js';
import {build58Profile} from './fixtures/build54-profile.mjs';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const profile=read('../profiles/drafts/genesis.json'),refs=[read('../profiles/drafts/genesis-references.json')];
const source=(text,role,p)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic Build 59 regression',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function run(text,p=profile){const r=runSemanticWorkbench(source('α β γ δ','main-text',p),source(text,'apparatus',p),p,refs);const a=r.syntax.apparatus;assert.equal(reconstructSource(a.source,a.tokens),text);assert.equal(a.fragments.map(f=>sourceText(a.source,f.span)).join(''),text);return r;}
const raw=(r,x)=>sourceText(r.syntax.apparatus.source,x.span??x);
const matched=text=>{const r=run(text);assert.equal(r.syntax.apparatus.fragments[0].status,'matched',text);assert.equal(r.semantics.entries.length,1);const out=createInterchange(r,profile,refs,{mode:'api'});assert.equal(out.status,'valid',JSON.stringify(out.issues));assert.equal(validateInterchange(out.document).status,'valid');assert.deepEqual(out.document.entries,r.semantics.entries);const annotations=collectAnnotations(r,profile.semantics).apparatus;assert.equal(partition(r.syntax.apparatus.source,annotations).map(x=>x.text).join(''),text);return [r,r.semantics.entries[0].readings[0],annotations];};
const sigla=(r,a)=>a.attestations.map(x=>raw(r,x));
function unresolved(r){assert.equal(r.nestedScope.state,'unresolved');assert.equal(r.target.state,'unresolved');assert.deepEqual(r.target.candidates,[]);}
test('post-attestation alternatives recurse without inheriting parent or child witnesses',()=>{
 const text='α] β 125 (γ 664 (δ A))';const [r,a]=matched(text);const [b]=a.subreadings,[c]=b.subreadings;
 assert.deepEqual([sigla(r,a),sigla(r,b),sigla(r,c)],[['125'],['664'],['A']]);assert.deepEqual([a,b,c].map(x=>x.textSpans.map(s=>raw(r,s))),[['β'],['γ'],['δ']]);unresolved(b);unresolved(c);assert.equal(b.operation.state,'unresolved');assert.equal(c.operation.state,'unresolved');
 assert.notEqual(run(text,build58Profile(profile)).syntax.apparatus.fragments[0].status,'matched');
});
test('nested counter clauses and explicit local omissions preserve independent scope',()=>{
 const [r,a]=matched('α] β (+ γ 125 (sed hab 664); om δ 72) A');const [b,c]=a.subreadings;
 assert.deepEqual(sigla(r,a),['A']);assert.deepEqual(sigla(r,b),['125']);assert.deepEqual(sigla(r,c),['72']);assert.equal(a.counterEvidence,undefined);assert.equal(raw(r,b.counterEvidence[0]),'(sed hab 664)');assert.deepEqual(sigla(r,b.counterEvidence[0]),['664']);assert.equal(b.counterEvidence[0].relation.state,'unresolved');assert.equal(b.operation.selected.value,'addition');assert.equal(c.operation.selected.value,'omission');unresolved(b);unresolved(c);
 const [r2,d]=matched('α] β (γ Ios I 27 (sed hab 29)) A');const [e]=d.subreadings;assert.deepEqual(sigla(r2,d),['A']);assert.deepEqual(sigla(r2,e),[]);assert.deepEqual(e.citations.map(x=>raw(r2,x)),['Ios I 27']);assert.deepEqual(e.counterEvidence[0].locatorNotation.map(x=>raw(r2,x)),['29']);assert.deepEqual(e.counterEvidence[0].attestations,[]);
});
test('hand-only abbreviated alternative remains a scoped unresolved note, not a witness or hand assertion',()=>{
 const [r,a,tags]=matched('α] + β (γ 125 (-ον*); δ 664) ε A');const [b,c]=a.subreadings;
 assert.deepEqual(sigla(r,a),['A']);assert.deepEqual(sigla(r,b),['125']);assert.deepEqual(sigla(r,c),['664']);assert.deepEqual(b.attestations[0].qualifications,[]);assert.deepEqual(a.contextualNotes,[]);assert.deepEqual(c.contextualNotes,[]);
 const [note]=b.contextualNotes;assert.equal(raw(r,note),'(-ον*)');assert.equal(note.meaning.state,'unresolved');assert.equal(note.meaning.candidates[0].value,'local-qualified-reading-alternative');assert.equal(note.reference,undefined);assert.deepEqual(b.textSpans.map(x=>raw(r,x)),['γ']);assert.ok(tags.some(t=>t.role==='note'&&raw(r,t)==='(-ον*)'&&t.reading===b));assert.ok(!tags.some(t=>t.role==='witness'&&t.span.start>=note.span.start&&t.span.end<=note.span.end));unresolved(b);
});
test('malformed, unattested and unknown alternatives cannot become established matches',()=>{
 for(const t of ['α] β 125 (γ 664; δ XYZ)','α] β (γ 125 (-ον* A)) A','α] β (γ (-ον*)) A','α] β 125 (γ 664 (δ A)','α] β (γ 125 (sed hab XYZ)) A']){const r=run(t);assert.notEqual(r.syntax.apparatus.fragments[0].status,'matched',t);assert.ok(r.semantics.entries.every(e=>e.readings.length===0));}
});
