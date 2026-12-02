// Requires private frozen legacy XML plus original Genesis inputs and Python 3.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {reviewBenchmark} from '../benchmark/review-metrics.mjs';
const root=new URL('../',import.meta.url);
const python=process.env.PYTHON??(process.platform==='win32'?'python':'python3');
test('legacy adapter recognizes namespaces, citation context, unknown text and pointers',()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'astags-legacy-'));
 try{const xml=path.join(dir,'sample.xml');writeFileSync(xml,`<t:TEI xmlns:t="urn:test"><t:listApp><t:app from="B01K01V01W03"><t:rdgGrp><!--1 1 α] β 11 Ios I 27 ↓--><t:lem><t:ptr target="B01K01V01W03"/><t:w>α</t:w></t:lem><t:rdg><t:segVariant><t:w>β</t:w></t:segVariant><t:attest><t:wit>11</t:wit><t:witSpec><t:wit>Ios</t:wit><t:witDetail><t:bibl><t:citedRange>I</t:citedRange><t:citedRange>27</t:citedRange></t:bibl></t:witDetail></t:witSpec><unknown>↓</unknown></t:attest></t:rdg></t:rdgGrp></t:app></t:listApp></t:TEI>`);
 const p=spawnSync(python,['benchmark/legacy.py',xml],{cwd:root,encoding:'utf8'});assert.equal(p.status,0,p.stderr??p.error?.message);const [g]=JSON.parse(p.stdout);assert.equal(g.unknownElements,1);assert.deepEqual(g.pointers,['B01K01V01W03']);assert.deepEqual(g.chunks.map(c=>c.role),['lemma','variant','witness','citation-author','citation-locator','citation-locator','unknown']);}finally{rmSync(dir,{recursive:true,force:true});}
});
test('private benchmark is deterministic and uses fixed cohort, exact corpus, and real first reading',()=>{
 const paths=['benchmark-results/integration-a.json','benchmark-results/integration-b.json'];
 try{for(const output of paths){const p=spawnSync(process.execPath,['benchmark/run.mjs','--out',output],{cwd:root,encoding:'utf8'});assert.equal(p.status,0,p.stderr??p.error?.message);}
 const a=readFileSync(new URL(paths[0],root)),b=readFileSync(new URL(paths[1],root));assert.deepEqual(a,b);const r=JSON.parse(a);
 assert.equal(r.scope.legacyGroups,259);assert.equal(r.completeGroups.paired,248);assert.equal(r.completeGroups.legacyNoUnknown,108);assert.equal(r.scope.projectionStatus.aligned,218);assert.equal(r.characterRoles.totals.characters,6317);assert.equal(r.characterRoles.totals.legacy,5273);assert.equal(r.corpus.records,37);assert.equal(r.corpus.characters,8365);assert.ok(r.corpus.sourcePreserved);assert.equal(r.corpus.fragments.incomplete??0,0,'No search-budget truncation on the pinned corpus');
 const g=r.rows.find(x=>x.id===1);assert.equal(g.span.start,1474);assert.equal(g.chapter,'1');assert.equal(g.verse,'1');assert.deepEqual(g.legacyPointers,['B01K01V01W03']);assert.equal(g.currentLemma.state,'resolved');assert.equal(g.currentLemma.selected.value.segments[0].start,11);assert.equal(g.currentComplete,true);
 // Do not pin current coverage: future passes should improve it without changing legacy denominator.
 assert.equal(r.characterRoles.totals.both,r.characterRoles.totals.agree+r.characterRoles.totals.disagree);
 const decisions=JSON.parse(readFileSync(new URL('benchmark/genesis-review-cases.json',root)));const review=reviewBenchmark(r,decisions);assert.deepEqual(review,reviewBenchmark(JSON.parse(b),decisions));assert.equal(review.scope.comparedGroups,218);assert.equal(review.scope.excludedGroups,41);assert.equal(review.queue.reduce((sum,x)=>sum+x.characters,0),6317-r.characterRoles.totals.agree);assert.equal(review.cases.length,decisions.cases.length);assert.equal(review.cases.find(x=>x.id==='papyrus-912-version').current.matching,4);assert.equal(review.cases.find(x=>x.id==='eusebius-number').current,null);
 }finally{for(const p of paths)rmSync(new URL(p,root),{force:true});}
});
