import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,reconstructSource,sourceText,diagnosticExport} from '../dist/core/index.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const profile=read('../profiles/drafts/genesis.json'),refs=read('../profiles/drafts/genesis-references.json');
const source=(text,role,p)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic test',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function run(text,p=profile){const r=runSemanticWorkbench(source('λόγος φωνή','main-text',p),source(text,'apparatus',p),p,[refs]);assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),text);return r;}
const raw=(r,x)=>sourceText(r.syntax.apparatus.source,x.span??x);
const matched=text=>{const r=run(text);assert.equal(r.syntax.apparatus.fragments[0].status,'matched',text);assert.notEqual(r.semantics.status,'failed');return [r,r.semantics.entries[0],r.semantics.entries[0].readings[0]];};
const unsupported=text=>assert.notEqual(run(text).syntax.apparatus.fragments[0].status,'matched',text);
test('parenthesized suffix alternatives keep separate variant text, attestation and operation scope',()=>{
 const [r,e,a]=matched('λόγος] + β (-ον 125; -οι Ios I 27) γ A; δ 664');
 assert.equal(e.readings.length,2);assert.equal(a.operation.selected.value,'addition');assert.deepEqual(a.textSpans.map(s=>raw(r,s)),['β','γ']);assert.deepEqual(a.attestations.map(x=>raw(r,x)),['A']);assert.deepEqual(a.citations,[]);assert.equal(a.variantNotation.expansion.state,'unresolved');
 const [b,c]=a.subreadings;assert.deepEqual(b.textSpans.map(s=>raw(r,s)),['-ον']);assert.deepEqual(b.attestations.map(x=>raw(r,x)),['125']);assert.equal(b.target.state,'unresolved');assert.equal(b.nestedScope.state,'unresolved');assert.equal(b.operation.state,'unresolved');assert.equal(b.variantNotation.expansion.state,'unresolved');assert.deepEqual(c.textSpans.map(s=>raw(r,s)),['-οι']);assert.deepEqual(c.attestations,[]);assert.equal(raw(r,c.citations[0]),'Ios I 27');assert.deepEqual(c.citations[0].ranges.map(x=>x.value),['I','27']);assert.deepEqual(e.readings[1].subreadings,[]);
 assert.deepEqual(JSON.parse(diagnosticExport(r,profile,[refs],{mode:'api'})).run.semantics.entries[0].readings[0].subreadings,a.subreadings);
 const [, ,s]=matched('λόγος] β (-ον 125) γ 664');assert.equal(s.operation.selected.value,'substitution');
});
test('malformed nested alternatives do not leak local evidence into parent or bypass recovery',()=>{
 for(const a of ['β (-ον XYZ) γ 664','β (-ον 125 γ 664','β (-ον 125; ) γ 664','β (-ον (-οι 125) 664) γ A','β (-ον 125)'])unsupported('λόγος] '+a);
 const r=run('λόγος] β (-ον 125; -οι Ios I 27) γ 664; δ XYZ');assert.equal(r.syntax.apparatus.fragments[0].status,'unmatched');const e=r.semantics.entries[0];assert.equal(e.readings.length,1);assert.equal(e.unsupported.length,1);assert.equal(e.readings[0].subreadings.length,2);assert.deepEqual(e.readings[0].attestations.map(x=>raw(r,x)),['664']);
});
test('repeated works have independent local locator spans and unresolved inherited author scope',()=>{
 const [r,,a]=matched('λόγος] β 664 Aug Gen c Man I 24 Gen ad litt III 1 12 Ep 166 La');const c=a.citations[0];assert.deepEqual(a.attestations.map(x=>raw(r,x)),['664','La']);assert.equal(a.citations.length,1);assert.deepEqual(c.workNotation.map(s=>raw(r,s)),['Gen c Man']);assert.deepEqual(c.ranges.map(x=>x.value),['I','24']);assert.deepEqual(c.workContinuations.map(x=>x.workNotation.map(s=>raw(r,s))),[['Gen ad litt'],['Ep']]);assert.deepEqual(c.workContinuations.map(x=>x.ranges.map(v=>v.value)),[['III','1','12'],['166']]);assert.ok(c.workContinuations.every(x=>x.authorScope.state==='unresolved'&&x.ranges.every(v=>v.unit==='other')));assert.equal(c.workContinuations[0].authorScope.candidates[0].value.id.localId,'Aug');
 unsupported('λόγος] β Aug Gen c Man I 24 Noe 86');unsupported('λόγος] β Aug Gen c Man I 24 Gen ad litt');unsupported('λόγος] β XYZ Gen c Man I 24');
 const [r2,,b]=matched('λόγος] β La (sed hab Ambr Off min I 133 Ps duod I 14.2) Bo');assert.deepEqual(b.citations,[]);assert.deepEqual(b.counterEvidence[0].citations[0].workContinuations.map(x=>raw(r2,x)),['Ps duod I 14.2']);
});
test('cross-reference and editorial note syntax never creates a numeric manuscript or resolved destination',()=>{
 for(const target of ['supra','infra','18']){const [r,,a]=matched(`λόγος] β 664: cf ${target}`);assert.deepEqual(a.attestations.map(x=>raw(r,x)),['664']);const n=a.contextualNotes[0];assert.equal(n.meaning.state,'unresolved');assert.equal(n.meaning.candidates[0].value,'cross-reference');assert.equal(raw(r,n.targetNotation),target);assert.equal(n.reference.state,'unresolved');assert.equal(a.notes[0].reference.state,'unresolved');}
 const [,,a]=matched('om λόγος 125: homoiot');assert.equal(a.operation.selected.value,'omission');assert.equal(a.contextualNotes[0].meaning.candidates[0].value,'editorial-comment');assert.equal(a.omissionCause,undefined);
 for(const t of ['cf XYZ','cf','arbitrary','cf 18 125'])unsupported('λόγος] β 664: '+t);
});
test('version-local exclusion is not an independent positive witness; unknown members remain unsupported',()=>{
 const [r,,a]=matched('λόγος] β 664 Ios I 27 Aeth-P');assert.deepEqual(a.attestations.map(x=>raw(r,x)),['664']);assert.equal(a.citations.length,1);assert.equal(a.linkedAttestations,undefined);const x=a.versionExclusions[0];assert.equal(raw(r,x),'Aeth-P');assert.equal(raw(r,x.version),'Aeth');assert.equal(raw(r,x.member),'P');assert.equal(x.meaning.selected.value,'exclusion');assert.equal(x.memberIdentity.state,'unresolved');assert.deepEqual(x.memberIdentity.candidates,[]);assert.equal(x.version.witness.candidates[0].value.id.localId,'Aeth');
 for(const t of ['P','Aeth-XYZ','Aeth-P-P'])unsupported('λόγος] β '+t);
});
test('elided Greek forms retain exact written notation without guessing expanded words',()=>{
 for(const spelling of ['καθ᾿','καθ’',"καθ'"]){const [r,e,a]=matched(`${spelling} λόγος] ${spelling} 125`);assert.equal(raw(r,e.lemma),`${spelling} λόγος`);assert.equal(e.lemma.target.state,'unresolved');assert.equal(raw(r,a.textSpans[0]),spelling);assert.equal(a.variantNotation,undefined);assert.equal(r.syntax.apparatus.tokens.some(t=>t.kind==='unknown'),false);}
});
test('new semantic mappings are validated and remain profile-owned',()=>{
 const p=structuredClone(profile);p.grammar.rules.find(r=>r.name==='cross-reference').alternatives[0][2].literal='see';const r=run('λόγος] β 664: see supra',p);assert.equal(r.syntax.apparatus.fragments[0].status,'matched');assert.equal(r.semantics.entries[0].readings[0].contextualNotes[0].meaning.candidates[0].value,'cross-reference');
 for(const mutate of [p=>p.semantics.nestedReading.blockRule='missing',p=>p.semantics.nestedReading.childVariantRule='missing',p=>p.semantics.versionExclusion.memberRule='version-exclusion-base',p=>p.semantics.citation.workContinuationRules=['citation'],p=>p.semantics.structuredNotes[0].targetRule='missing']){const q=structuredClone(profile);mutate(q);assert.equal(run('λόγος] β 125',q).semantics.status,'failed');}
});
