import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,reconstructSource,sourceText,diagnosticExport} from '../dist/core/index.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const profile=read('../profiles/drafts/genesis.json'),refs=read('../profiles/drafts/genesis-references.json');
const source=(text,role,p)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic test',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function run(text,p=profile,datasets=[refs]){const r=runSemanticWorkbench(source('λόγος φωνή','main-text',p),source(text,'apparatus',p),p,datasets);assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),text);return r;}
const raw=(r,x)=>sourceText(r.syntax.apparatus.source,x.span??x);
function matched(text,p=profile,datasets=[refs]){const r=run(text,p,datasets);assert.equal(r.syntax.apparatus.fragments[0].status,'matched',text);assert.notEqual(r.semantics.status,'failed');return [r,r.semantics.entries[0],r.semantics.entries[0].readings[0]];}
const unsupported=text=>assert.notEqual(run(text).syntax.apparatus.fragments[0].status,'matched',text);
test('counter evidence of a group is separate from variant attestations and citations',()=>{
 const [r,e,a]=matched('λόγος] β La (sed hab Ambr passim ) Bo; γ 125');
 assert.deepEqual(a.attestations.map(x=>raw(r,x)),['La','Bo']);assert.equal(a.citations.length,0);assert.equal(e.readings[1].counterEvidence,undefined);
 const c=a.counterEvidence[0];assert.equal(raw(r,c.preceding),'La');assert.equal(raw(r,c),'(sed hab Ambr passim )');assert.equal(c.meaning.selected.value,'lemma-support');assert.equal(c.relation.state,'unresolved');assert.deepEqual(c.locatorNotation,[]);
 assert.equal(c.citations.length,1);assert.equal(raw(r,c.citations[0]),'Ambr passim');assert.equal(raw(r,c.citations[0].extentNotation),'passim');assert.equal(c.citations[0].author.candidates[0].value.id.localId,'Ambr');assert.deepEqual(c.citations[0].ranges,[]);
 assert.deepEqual(JSON.parse(diagnosticExport(r,profile,[refs],{mode:'api'})).run.semantics.entries[0].readings[0].counterEvidence,a.counterEvidence);
});
test('citation-local counter locators stay ordered and never become positive manuscripts',()=>{
 const [r,,a]=matched('λόγος] β 125 Eus VIII 2.56 201 (sed hab 1.383) La (sed hab 508) Bo');
 assert.deepEqual(a.attestations.map(x=>raw(r,x)),['125','La','Bo']);assert.deepEqual(a.citations.map(x=>raw(r,x)),['Eus VIII 2.56 201']);
 const [c,d]=a.counterEvidence;assert.equal(raw(r,c.preceding),'Eus VIII 2.56 201');assert.deepEqual(c.locatorNotation.map(x=>raw(r,x)),['1.383']);assert.equal(c.attestations.length,0);assert.equal(c.citations.length,0);assert.equal(c.relation.state,'unresolved');
 assert.deepEqual(d.attestations.map(x=>raw(r,x)),['508']);assert.equal(raw(r,d.preceding),'La');assert.equal(d.locatorNotation.length,0);
 const [r2,,b]=matched('λόγος] β Ath III 81 (sed hab I 68)');assert.deepEqual(b.counterEvidence[0].locatorNotation.map(x=>raw(r2,x)),['I','68']);
 const [r3,,v]=matched('λόγος] β Phil I 93.3 (sed hab Arm)');assert.deepEqual(v.attestations,[]);assert.deepEqual(v.counterEvidence[0].attestations.map(x=>raw(r3,x)),['Arm']);
});
test('Latin codex alias is contextual and unknown codices are not accepted as Greek witnesses',()=>{
 const [r,,a]=matched('λόγος] β La (sed hab cod 111 Aug passim Ruf Gen I 17) Bo');const c=a.counterEvidence[0];
 assert.deepEqual(a.attestations.map(x=>raw(r,x)),['La','Bo']);assert.deepEqual(c.attestations.map(x=>raw(r,x)),['cod 111']);assert.equal(c.attestations[0].witness.candidates[0].value.id.localId,'508');assert.deepEqual(c.citations.map(x=>raw(r,x)),['Aug passim','Ruf Gen I 17']);
 const [, ,b]=matched('λόγος] β Latcod 111');assert.equal(b.attestations[0].witness.candidates[0].value.id.localId,'508');
 for(const a of ['cod 999','Latcod 125','La (sed hab cod 999)','La (sed hab XYZ)','La (sed hab)','La (sed hab 125 (sed hab 664))','(sed hab 125)'])unsupported('λόγος] β '+a);
});
test('explicit lemma evidence is not variant support, including hierarchical recovery',()=>{
 const [r,e,a]=matched('λόγος La] β 125');assert.equal(raw(r,e.lemma),'λόγος');assert.equal(e.lemma.target.state,'resolved');assert.deepEqual(e.lemmaEvidence.attestations.map(x=>raw(r,x)),['La']);assert.deepEqual(a.attestations.map(x=>raw(r,x)),['125']);
 const p=run('λόγος La] β 125; γ XYZ');assert.equal(p.syntax.apparatus.fragments[0].status,'unmatched');assert.deepEqual(p.semantics.entries[0].lemmaEvidence.attestations.map(x=>raw(p,x)),['La']);assert.equal(p.semantics.entries[0].readings.length,1);assert.equal(p.semantics.entries[0].unsupported.length,1);
});
test('abbreviated and suffix variants preserve notation but do not assert expanded readings',()=>{
 const [r,e,a]=matched('λόγος] -ον 125; β. γ 664');assert.equal(raw(r,a.textSpans[0]),'-ον');assert.equal(a.variantNotation.expansion.state,'unresolved');assert.deepEqual(a.variantNotation.spans.map(x=>raw(r,x)),['-ον']);assert.equal(e.readings[1].variantNotation.expansion.state,'unresolved');assert.equal(raw(r,e.readings[1].variantNotation.spans[0]),'β.');assert.equal(r.semantics.status,'partial');
 for(const a of ['- 125','β XYZ. 125','--ον 125'])unsupported('λόγος] '+a);
});
test('explicit transposition has two aligned operands without inventing variant text',()=>{
 const [r,e,a]=matched('tr λόγος et φωνή 125');assert.equal(a.operation.selected.value,'transposition');assert.deepEqual(a.transpositionOperands.map(x=>raw(r,x)),['λόγος','φωνή']);assert.equal(e.lemma.target.state,'resolved');assert.deepEqual(e.lemma.target.selected.value.segments.map(s=>sourceText(r.syntax.mainText,s)),['λόγος','φωνή']);assert.deepEqual(a.target,e.lemma.target);assert.deepEqual(a.textSpans,[]);assert.equal(r.semantics.status,'partial');unsupported('tr λόγος 125');
});
test('counter and transposition notation are profile-owned; invalid role configurations fail closed',()=>{
 const p=structuredClone(profile);p.grammar.rules.find(r=>r.name==='counter-marker').alternatives[0][0].literal='but';p.grammar.rules.find(r=>r.name==='counter-marker').alternatives[0][2].literal='has';
 const [r,,a]=matched('λόγος] β La (but has 125)',p);assert.equal(a.counterEvidence[0].meaning.selected.value,'lemma-support');assert.equal(raw(r,a.counterEvidence[0]),'(but has 125)');assert.notEqual(run('λόγος] β La (sed hab 125)',p).syntax.apparatus.fragments[0].status,'matched');
 for(const mutate of [p=>p.semantics.counterEvidence.clauses=['missing'],p=>p.semantics.counterEvidence.attachments=['counter-group-clause'],p=>p.semantics.lemmaEvidenceRule='missing',p=>p.semantics.variantNotationRules=['variant'],p=>p.semantics.transposition.targetRule='missing',p=>p.semantics.citation.extentRule='citation-author']){const q=structuredClone(profile);mutate(q);assert.equal(run('λόγος] β 125',q).semantics.status,'failed');}
});
