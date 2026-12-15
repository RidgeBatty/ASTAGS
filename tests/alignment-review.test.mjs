import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,inspectAlignment,alignmentReviewLocalSpan,sourceText,readSemanticRules,validateSyntaxProfile,reconstructSource} from '../dist/core/index.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url)));
const profile=read('../profiles/drafts/genesis.json'),refs=read('../profiles/drafts/genesis-references.json');
function inspect(main,app,p=profile,offsets){
 const source=(text,role,offset)=>{const s=ingestText(text,{id:{edition:p.edition,kind:'source',localId:role+'-excerpt'},role,provenance:{origin:'synthetic alignment review',rights:'synthetic'},formatting:{status:'not-provided'}}).source;return offset===undefined?s:{...s,parentSpan:{source:{...s.id,localId:role+'-original'},start:offset,end:offset+text.length}};};
 const m=source(main,'main-text',offsets?.[0]),a=source(app,'apparatus',offsets?.[1]),run=runSemanticWorkbench(m,a,p,[refs]);
 const validated=validateSyntaxProfile(p);assert.equal(validated.status,'complete');const config=readSemanticRules(validated.profile.semantics,validated.profile);const before=structuredClone(run);
 const review=inspectAlignment(run,config);assert.deepEqual(run,before);assert.deepEqual(review,inspectAlignment(run,config));
 assert.equal(reconstructSource(m,run.syntax.mainTokens.tokens),main);assert.equal(reconstructSource(a,run.syntax.apparatus.tokens),app);
 return {run,review};
}
test('ordinal comparison uses whole excerpt occurrence ledgers, not contextual renumbering',()=>{
 const {run,review}=inspect('καὶ α καί β καὶ γ','α] ζ 125 | καί 2o] η 125 | β] θ 125',profile,[100,200]);
 const row=review.reviews[0],check=row.checks[0];assert.equal(row.kind,'explicit');assert.equal(row.bounds.status,'two-sided');assert.equal(check.ordinal,2);assert.equal(check.ordinalStatus,'disagree');
 assert.equal(run.semantics.entries[1].lemma.target.state,'unresolved');
 assert.deepEqual(check.comparisons.map(c=>[c.mode,c.occurrences.map(o=>o.text),c.requestedOccurrence?.text]),[['exact',['καί'],undefined],['configured',['καὶ','καί','καὶ'],'καί']]);
 assert.deepEqual(check.comparisons[1].occurrences.map(o=>o.context),['outside','within','outside']);assert.equal(check.comparisons[1].requestedOccurrence.span.start,106);
 assert.equal(check.query.span.source.localId,'apparatus-original');assert.equal(check.query.span.start,211);assert.equal(check.query.text,'καί');assert.equal(check.comparisons[1].requestedOccurrence.span.source.localId,'main-text-original');
});
test('explicit and implicit near comparisons are symmetric, candidate-only and preserve the original spellings',()=>{
 for(const [main,app] of [['λόγος','λόγον'],['λόγον','λόγος'],['λόγος','λόγους'],['λόγους','λόγος']]){
  const {run,review}=inspect(`α ${main} β`,`α] ε 125 | ${app}] ζ 125 | β] η 125`);
  const row=review.reviews[0];assert.equal(row.kind,'explicit');const w=row.checks[0].windows.candidates;assert.equal(w.length,1);assert.equal(w[0].kind,'single-scalar-difference');assert.equal(w[0].words[0].apparatus.text,app);assert.equal(w[0].words[0].main.text,main);assert.equal(run.semantics.entries[1].lemma.target.state,'unresolved');
 }
 const {run,review}=inspect('α λόγος καλός β','α] ε 125 | λογον καλος 125 | β] ζ 125');
 assert.equal(run.semantics.entries[1].lemma.target.state,'unresolved');assert.equal(review.reviews[0].kind,'implicit');assert.equal(review.reviews[0].windows.candidates[0].main.text,'λόγος καλός');assert.equal(review.reviews[0].windows.candidates[0].kind,'single-scalar-difference');
});
test('same-passage arc checks are separate and only first endpoint uses lemma-start bounds',()=>{
 const {review}=inspect('καὶ α καὶ β καὶ γ','α] ζ 125 | καί 2o◠3o 125 | β] η 125');
 const row=review.reviews.find(r=>r.kind==='explicit');assert.ok(row);assert.equal(row.checks.length,2);assert.deepEqual(row.checks.map(c=>c.ordinal),[2,3]);assert.equal(row.checks[0].comparisons[1].requestedOccurrence.context,'within');assert.equal(row.checks[1].comparisons[1].requestedOccurrence.context,'not-constrained');
});
test('relaxed windows do not cross unknown punctuation, cannot select a truncated winner, and are opt-in',()=>{
 const x=inspect('α λόγος ¶ καλός β','α] ε 125 | λογον καλος 125 | β] ζ 125');assert.deepEqual(x.review.reviews[0].windows.candidates,[]);
 const y=inspect('α '+('λόγος '.repeat(65))+'β','α] ε 125 | λογον 125 | β] ζ 125');assert.equal(y.review.reviews[0].windows.status,'limited');assert.deepEqual(y.review.reviews[0].windows.candidates,[]);
 const p=structuredClone(profile);delete p.semantics.contextualAlignment;const z=inspect('λόγος','λόγον] ζ 125',p);assert.equal(z.review.reviews[0].checks[0].windows.status,'unsupported');assert.equal(z.review.reviews[0].bounds.status,'unavailable');
});
test('marked prefix follows ordinary scanner rather than speculative spelling expansion',()=>{
 const {review}=inspect('αβγ αβδ','αβ.] ζ 125');const c=review.reviews[0].checks[0];assert.equal(c.windows.status,'unsupported');assert.equal(c.comparisons[0].occurrences.length,2);assert.equal(c.ordinalStatus,'not-requested');
});

test('review source links reverse original coordinates without searching by text',()=>{
 const {run,review}=inspect('καὶ α καί β καὶ γ','α] ζ 125 | καί 2o] η 125 | β] θ 125',profile,[100,200]);
 const main=run.syntax.mainText,app=run.syntax.apparatus.source,check=review.reviews[0].checks[0],w=check.comparisons[1].requestedOccurrence;
 const mapped=alignmentReviewLocalSpan(main,w);assert.deepEqual([mapped.start,mapped.end],[6,9]);assert.equal(sourceText(main,mapped),w.text);
 assert.equal(sourceText(app,alignmentReviewLocalSpan(app,check.query)),check.query.text);
 assert.throws(()=>alignmentReviewLocalSpan(app,w),/another source/);
 assert.throws(()=>alignmentReviewLocalSpan(main,{...w,text:'other'}),/no longer matches/);
 assert.throws(()=>alignmentReviewLocalSpan(main,{...w,span:{...w.span,start:99}}),/Invalid source span/);
});
