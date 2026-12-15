import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,indexDocument,parseSyntax,inspectApparatusAnomalies,inspectContinuation,sourceText,CONTEXT_LIMITS} from '../dist/core/index.js';
const profile=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis.json',import.meta.url)));
const doc=(text,p=profile)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:'synthetic-context'},role:'apparatus',provenance:{origin:'synthetic',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
const ix=(s,p=profile)=>indexDocument(doc(s,p),p);
const anomalies=(s,p=profile)=>inspectApparatusAnomalies(parseSyntax(doc(s,p),p),p);
const kinds=s=>anomalies(s).map(x=>x.kind);
const review=(i,p=profile)=>inspectContinuation(i,i.records.length-1,p);

test('guard observations are exact, distinct from parse failures and honor unpaired lemma closers',()=>{
 assert.deepEqual(kinds('α] β 125'),[]);
 assert.deepEqual(kinds('α] β 125 (γ 664)'),[]);
 assert.deepEqual(kinds('α] β 125 )'),['unexpected-closer']);
 const s='α] β 125 (γ 664';const a=anomalies(s);assert.equal(a.length,1);assert.equal(a[0].kind,'unclosed-guard');assert.equal(a[0].expectedRuleId,'close-paren');assert.equal(sourceText(doc(s),a[0].span),'(');
 assert.deepEqual(kinds('α] β 125 (γ [δ) ]'),['unclosed-guard','conflicting-closer']);
 const conflict=anomalies('α] β 125 (γ [δ) ]').find(x=>x.kind==='conflicting-closer');assert.equal(sourceText(doc('α] β 125 (γ [δ) ]'),conflict.relatedSpan),'[');
 assert.deepEqual(kinds('α|β'),['uncertain-boundary']);
 assert.ok(kinds('α] β 🧪').includes('unrecognized-character'));
 assert.deepEqual(kinds('Arab'),[]); // Unmatched alone is not evidence of a source defect.
});
test('guard diagnostic follows alternate lexical profile, not punctuation literals',()=>{
 const p=structuredClone(profile);p.lexicalRules.find(r=>r.id==='open-paren').match.value='{';p.lexicalRules.find(r=>r.id==='close-paren').match.value='}';
 const a=anomalies('α] β 125 {γ 664',p);assert.equal(a.length,1);assert.equal(a[0].kind,'unclosed-guard');assert.equal(sourceText(doc('α] β 125 {γ 664',p),a[0].span),'{');
});
test('cross-page context preserves all original segments, skipped records and parser inputs',()=>{
 const text='[Vol. I, p. 75]\r\n#1 #1 α]\r\n__________\r\n#1 #1 β\r\n[Vol. I, p. 76]\r\nMSS: B\r\nβ 125 | γ] δ 664';
 const i=ix(text),before=structuredClone(i),r=review(i);assert.equal(r.status,'candidate-matched');assert.equal(r.crossesPage,true);assert.equal(r.previousRecord,1);assert.equal(r.left.status,'unmatched');assert.deepEqual(r.skippedRecords.map(x=>x.kind),['section-divider','passage','page','kopfleiste']);
 assert.deepEqual(r.candidate.fragments.map(x=>x.status),['matched']);
 const spans=r.candidate.fragments[0].spans;assert.equal(spans.length,2);assert.equal(spans.map(s=>sourceText(i.source,s)).join(''),'α]\r\nβ 125 ');assert.ok(spans[0].end<spans[1].start);
 assert.equal(r.candidate.segments[0].end,r.candidate.segments[1].start);
 assert.deepEqual(i,before);assert.equal(i.source.text,text);assert.deepEqual(review(i),r);
});
test('context never repairs a guard, but a guard observed across a record edge can close in a candidate',()=>{
 const i=ix('#1 #1 α] β 125 (γ\n664)');const r=review(i);assert.equal(r.status,'candidate-matched');assert.deepEqual(r.candidate.anomalies,[]);
 const bad=review(ix('#1 #1 α] β 125 (γ\n664'));assert.equal(bad.status,'candidate-unmatched');assert.equal(bad.candidate.anomalies[0].kind,'unclosed-guard');
});
test('confirmed boundary blocks join; same-section nearest continuation and unsafe gaps are distinguished',()=>{
 assert.equal(review(ix('#1 #1 α] β 125 |\nγ] δ 664')).status,'boundary-separated');
 const chained=ix('#1 #1 α] β 125 |\nγ]\nδ 664');const r=review(chained);assert.equal(r.previousRecord,1);assert.equal(r.status,'candidate-matched');
 assert.equal(review(ix('#1 #1 α]\n#bad\nβ 125')).status,'blocked');
 assert.equal(review(ix('#1 #1-#2 α]\nβ 125')).status,'blocked');
 assert.equal(review(ix('#1 #1 α]\n'+(' '.repeat(CONTEXT_LIMITS.maxRecordCharacters))+'β 125')).status,'blocked');
 assert.equal(review(ix('#1 #1 α]\n'+'\n'.repeat(CONTEXT_LIMITS.maxSkippedRecords+1)+'β 125')).status,'blocked');
 assert.equal(review(ix('#1 #1 α] β 125')).status,'blocked');
});

test('prepared continuation is a clean mapped parse, discoverable from either record',async()=>{
 const {prepareContinuation,continuationsForRecord,mapContextSpan,makeSpan}=await import('../dist/core/index.js');
 const i=ix('[Vol. I, p. 75]\r\n#1 #1 α]\r\n__________\r\n#1 #1 β\r\n[Vol. I, p. 76]\r\nMSS: B\r\nβ 125 | γ] δ 664');
 const last=i.records.length-1,original=structuredClone(i),j=prepareContinuation(i,last,profile);assert.ok(j);assert.equal(j.parse.status,'complete');
 assert.equal(j.view.source.text,'α]\r\nβ 125 ');assert.equal(j.view.source.parentSpan,undefined);
 const spans=mapContextSpan(j.view,makeSpan(j.view.source,0,j.view.source.text.length));assert.equal(spans.length,2);assert.equal(spans.map(s=>sourceText(i.source,s)).join(''),j.view.source.text);
 assert.deepEqual(continuationsForRecord(i,1,profile).map(x=>x.review.record),[last]);assert.deepEqual(continuationsForRecord(i,last,profile).map(x=>x.review.record),[last]);assert.deepEqual(i,original);
});
test('joined analysis refuses separated units, skipped pages, guard defects, other sections and two complete readings',async()=>{
 const {prepareContinuation}=await import('../dist/core/index.js');
 const no=s=>{const i=ix(s);assert.equal(prepareContinuation(i,i.records.length-1,profile),undefined);};
 no('#1 #1 α] β 125 |\nγ] δ 664');
 no('[Vol. I, p. 75]\n#1 #1 α]\n[Vol. I, p. 77]\nβ 125');
 no('#1 #1 α] β 125 (γ\n664');
 no('#1 #1 α]\n__________\n#1 #1 β]\nγ 125');
 no('#1 #1 α] β 125\nγ 664');
 const yes=ix('#1 #1 α] β 125 (γ\n664)');assert.ok(prepareContinuation(yes,yes.records.length-1,profile));
});
