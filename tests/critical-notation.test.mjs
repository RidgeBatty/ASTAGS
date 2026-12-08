import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,reconstructSource,sourceText,createInterchange,validateInterchange} from '../dist/core/index.js';
import {collectAnnotations,partition} from '../web/annotations.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const profile=read('../profiles/drafts/genesis.json'),refs=[read('../profiles/drafts/genesis-references.json')];
const at={edition:profile.edition,work:'Genesis',chapter:'1',verse:'1'};
const src=(text,role,p)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic P06f regression',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function run(text,p=profile){const r=runSemanticWorkbench(src('α β γ δ','main-text',p),src(text,'apparatus',p),p,refs,at,undefined,1,'complete-passage');assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),text);return r;}
const raw=(r,x)=>sourceText(r.syntax.apparatus.source,x.span??x);
function matched(text,p=profile){const r=run(text,p);assert.equal(r.syntax.apparatus.fragments[0].status,'matched',text);assert.notEqual(r.semantics.status,'failed');const e=createInterchange(r,p,refs,{mode:'api',passage:at,section:1});assert.equal(e.status,'valid',JSON.stringify(e.issues));assert.equal(validateInterchange(e.document).status,'valid');assert.equal(partition(r.syntax.apparatus.source,collectAnnotations(r,p.semantics).apparatus).map(x=>x.text).join(''),text);return [r,r.semantics.entries[0],r.semantics.entries[0].readings[0]];}
test('Hexaplaric sign evidence stays separate from reading witnesses, and sign scope is unresolved',()=>{
 const [r,e,a]=matched('α] + (※ 125 s) β (γ 72) δ 664');
 assert.equal(a.operation.selected.value,'addition');assert.deepEqual(a.attestations.map(x=>raw(r,x)),['664']);assert.equal(a.linkedAttestations,undefined);
 assert.deepEqual(a.textSpans.map(x=>raw(r,x)),['β','δ']);assert.equal(a.subreadings.length,1);assert.deepEqual(a.subreadings[0].attestations.map(x=>raw(r,x)),['72']);
 assert.equal(a.contextualNotes.length,1);const n=a.contextualNotes[0];assert.equal(raw(r,n),'(※ 125 s)');assert.equal(n.meaning.state,'unresolved');assert.equal(n.meaning.candidates[0].value,'hexaplaric-asterisk');
 const tags=collectAnnotations(r,profile.semantics).apparatus;assert.ok(tags.some(x=>x.role==='note'&&raw(r,x)===raw(r,n)));assert.ok(!tags.some(x=>x.role==='witness'&&raw(r,x)==='125'));
 const [r2,e2,b]=matched('fin] + ※ β 125');assert.equal(e2.lemma.target.state,'unresolved');assert.equal(b.target,undefined);assert.equal(raw(r2,b.contextualNotes[0]),'※');
 for(const t of ['α] + (※ XYZ) β 664','α] + (※ 125) β','α] + (※ 125 β 664','α] + (↓ 125) β 664'])assert.notEqual(run(t).syntax.apparatus.fragments[0].status,'matched');
});
test('recursive nested alternatives preserve immediate parent and independent citation evidence',()=>{
 const [r,,a]=matched('α] β (γ (δ Ios I 27) 125; ε 72) 664');
 assert.deepEqual(a.textSpans.map(x=>raw(r,x)),['β']);assert.deepEqual(a.attestations.map(x=>raw(r,x)),['664']);assert.deepEqual(a.citations,[]);
 assert.equal(a.subreadings.length,2);const [b,c]=a.subreadings;assert.deepEqual(b.textSpans.map(x=>raw(r,x)),['γ']);assert.deepEqual(b.attestations.map(x=>raw(r,x)),['125']);assert.deepEqual(b.citations,[]);
 assert.equal(b.subreadings.length,1);const d=b.subreadings[0];assert.equal(raw(r,d.citations[0]),'Ios I 27');assert.deepEqual(d.attestations,[]);assert.deepEqual(c.attestations.map(x=>raw(r,x)),['72']);assert.equal(c.subreadings.length,0);
 assert.ok([b,c,d].every(x=>x.nestedScope.state==='unresolved'&&x.target.state==='unresolved'));
 assert.notEqual(run('α] β (γ (δ 125) ) 664').syntax.apparatus.fragments[0].status,'matched');
});
test('conjectural edition evidence is not positive attestation by a printed edition',()=>{
 const [r,,a]=matched('α] > Gr. Ra. = 𝔐');assert.deepEqual(a.attestations,[]);assert.equal(a.operation.selected.value,'omission');assert.equal(a.contextualNotes[0].meaning.candidates[0].value,'conjectural-edition-evidence');assert.equal(a.contextualNotes[0].meaning.state,'unresolved');assert.equal(raw(r,a.contextualNotes[0]),'Gr. Ra.');assert.equal(a.agreements[0].scope.state,'unresolved');
 const [,,b]=matched('α] > Gr Ra');assert.equal(b.contextualNotes.length,0);assert.equal(b.attestations.length,2);
});
test('Philo source qualifiers are bibliographic, not Greek manuscript sigla or locator units',()=>{
 for(const [text,qual] of [['α] β Phil I 61.1UFL','UFL'],['α] β Phil I 61.2 s UFL','s UFL']]){
  const [r,,a]=matched(text);assert.deepEqual(a.attestations,[]);const c=a.citations[0];assert.equal(c.author.candidates[0].value.id.localId,'Phil');assert.deepEqual(c.ranges.map(x=>x.value),['I',text.includes('61.1')?'61.1':'61.2']);assert.deepEqual(c.qualifications.map(x=>raw(r,x)),[qual]);assert.equal(c.qualifications[0].meaning.state,'unresolved');
 }
 assert.notEqual(run('α] β Ios I 27UFL').syntax.apparatus.fragments[0].status,'matched');
});
test('scoped notes and citation qualification mappings must refer to configured rules',()=>{
 for(const mutate of [p=>p.semantics.scopedNoteRules=['missing'],p=>p.semantics.scopedNoteRules=['variant'],p=>p.semantics.citation.additionalQualificationRules=['citation'],p=>p.semantics.citation.additionalQualificationRules=['missing']]){const p=structuredClone(profile);mutate(p);assert.equal(run('α] β 125',p).semantics.status,'failed');}
 const p=structuredClone(profile);p.lexicalRules.find(x=>x.id==='hexaplaric-asterisk').match.value='§';const [r,,a]=matched('α] + (§ 125) β 664',p);assert.equal(raw(r,a.contextualNotes[0]),'(§ 125)');assert.deepEqual(a.attestations.map(x=>raw(r,x)),['664']);
});

test('Philo-local alternative remains a scoped note, with no inferred reading or global witness',()=>{
 const [r,,a]=matched('α] β (+ γ U) δ Phil I 61.2 s UFL');
 assert.deepEqual(a.textSpans.map(x=>raw(r,x)),['β','δ']);assert.equal(a.operation.state,'unresolved');assert.equal(a.variantNotation.expansion.state,'unresolved');assert.deepEqual(a.attestations,[]);assert.deepEqual(a.subreadings,[]);
 assert.equal(a.contextualNotes.length,1);assert.equal(raw(r,a.contextualNotes[0]),'(+ γ U)');assert.equal(a.contextualNotes[0].meaning.state,'unresolved');assert.equal(a.contextualNotes[0].meaning.candidates[0].value,'local-patristic-source-alternative');
 const c=a.citations[0];assert.equal(c.author.state,'unresolved');assert.equal(c.author.candidates[0].value.id.localId,'Phil');assert.deepEqual(c.ranges.map(x=>[x.value,x.unit]),[['I','other'],['61.2','other']]);assert.equal(raw(r,c.qualifications[0]),'s UFL');
 const tags=collectAnnotations(r,profile.semantics).apparatus;assert.ok(tags.some(x=>x.role==='note'&&raw(r,x)==='(+ γ U)'));assert.ok(!tags.some(x=>x.role==='witness'||x.role==='operation'));
 for(const t of ['α] β (+ γ U) δ Ios I 61.2 s UFL','α] β (+ γ U) δ Phil I 61.2','α] β (+ γ X) δ Phil I 61.2 s UFL','α] β (+ γ U δ Phil I 61.2 s UFL','α] β (+ γ U) δ 125'])assert.notEqual(run(t).syntax.apparatus.fragments[0].status,'matched',t);
 for(const value of [['missing'],['citation'],['philo-local-citation','philo-local-citation']]){const p=structuredClone(profile);p.semantics.citation.additionalCitationRules=value;assert.equal(run('α] β 125',p).semantics.status,'failed');}
});
