import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {scoreCases,compareCorpora,validateCases,targetObservation} from '../benchmark/semantic-metrics.mjs';
const root=new URL('../',import.meta.url),json=p=>JSON.parse(readFileSync(new URL(p,root)));
test('semantic score distinguishes false resolution, abstention, absent entry, wrong span and correct ambiguity',()=>{
 const row=(e,a)=>({expected:e,actual:a});const resolved={state:'resolved',spans:[[0,1]]},wrong={state:'resolved',spans:[[2,3]]},ambiguous={state:'ambiguous',spans:[[0,1],[2,3]]},unresolved={state:'unresolved',spans:[]},absent={state:'not-projected',spans:[]};
 const counts=scoreCases([row(resolved,resolved),row(resolved,wrong),row(resolved,absent),row(ambiguous,resolved),row(ambiguous,ambiguous),row(unresolved,unresolved),row(absent,unresolved)]);
 assert.deepEqual(counts,{cases:7,expectedResolved:3,resolved:3,correctResolved:1,falseResolved:2,missedResolved:1,expectedNonResolved:4,correctNonResolved:2,stateMatches:4,spanCases:7,spanMatches:4,fullMatches:3});
 assert.deepEqual(targetObservation(undefined),absent);
});
test('synthetic expectations validate required exact spans, unique cases and UTF-16 boundaries',()=>{
 const manifest=json('benchmark/semantic-cases.json');validateCases(manifest);
 for(const expected of [{state:'resolved'},{state:'resolved',spans:[[0,100]]},{state:'ambiguous',spans:[[0,1]]},{state:'not-projected',spans:[[0,1]]}]){const m=structuredClone(manifest);m.cases[0].expected=expected;assert.throws(()=>validateCases(m));}
 const m=structuredClone(manifest);m.cases[0].main='𝔐α';m.cases[0].expected={state:'resolved',spans:[[1,2]]};assert.throws(()=>validateCases(m));
});
test('comparison rejects mismatched cohorts and distinguishes changed target from changed state',()=>{
 const report=actual=>({format:'astags-semantic-benchmark',version:'1',synthetic:{sha256:'cases'},corpus:{inputs:{a:'x'},cohortHash:'record',entryCohortHash:'entry',entries:[{record:1,start:1,end:3,notation:'explicit',actual}]}});
 const a=report({state:'resolved',spans:[[0,1]]}),b=report({state:'resolved',spans:[[2,3]]});
 const c=compareCorpora(a,b);assert.equal(c.priorResolved,1);assert.equal(c.unchangedResolved,0);assert.equal(c.changes.length,1);
 b.corpus.entryCohortHash='wrong';assert.throws(()=>compareCorpora(a,b));
});
test('semantic synthetic CLI works without private inputs and matches all P01 through P04 engineering expectations',()=>{
 const path='benchmark-results/semantic-test-synthetic.json';try{const p=spawnSync(process.execPath,['benchmark/semantic.mjs','--synthetic-only','--out','semantic-test-synthetic.json'],{cwd:root,encoding:'utf8'});assert.equal(p.status,0,p.stderr);const r=json(path);assert.equal(r.corpus,undefined);assert.equal(r.synthetic.counts.fullMatches,r.synthetic.counts.cases);assert.equal(r.synthetic.counts.falseResolved,0);assert.deepEqual(r.synthetic.counts,json('benchmark/semantic-baseline.json').m02p01.synthetic.counts);const c=r.contextualSynthetic;assert.deepEqual(c.counts,json('benchmark/semantic-baseline.json').m02p02.contextualSynthetic.counts);assert.equal(c.counts.fullMatches,c.counts.cases);assert.equal(c.counts.falseResolved,0);assert.equal(c.operationMatches,c.operationCases);const a=r.operationsSynthetic;assert.deepEqual(a.counts,json('benchmark/semantic-baseline.json').m02p03.operationsSynthetic.counts);assert.equal(a.counts.fullMatches,a.operationCases);assert.equal(a.operationMatches,a.operationCases);assert.equal(a.targetCounts.fullMatches,a.operationCases);assert.equal(a.targetCounts.falseResolved,0);assert.deepEqual(r.referenceSynthetic.counts,json('benchmark/semantic-baseline.json').m02p04.referenceSynthetic.counts);assert.equal(r.referenceSynthetic.counts.falseResolutions,0);}finally{rmSync(new URL(path,root),{force:true});}
});

test('semantic observations preserve ordered discontiguous targets and insertion anchors; invalid candidate shapes fail',()=>{
 const m=json('benchmark/operations-cases.json');validateCases(m);
 for(const spans of [[[[4,5],[0,1]]],[[[0,3],[2,4]]],[{anchor:99}],[{anchor:0,extra:1}],[[0,0]],[null]]){const bad=structuredClone(m);bad.cases[0].expected.spans=spans;assert.throws(()=>validateCases(bad));}
 const target=value=>({state:'resolved',selected:{value}});
 assert.deepEqual(targetObservation(target({kind:'insertion',anchor:{start:3,end:3}})),{state:'resolved',spans:[{anchor:3}]});
 assert.deepEqual(targetObservation(target({kind:'segments',segments:[{start:0,end:1},{start:4,end:5}]})),{state:'resolved',spans:[[[0,1],[4,5]]]});
});
