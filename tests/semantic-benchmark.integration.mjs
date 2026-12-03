// Run after benchmark:semantic; requires the original private Genesis pair.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const root=new URL('../',import.meta.url),read=p=>readFileSync(new URL(p,root)),json=p=>JSON.parse(read(p));
test('M02-P04 semantic snapshot: fixed input and entry cohorts, exact baseline metrics and deterministic report',()=>{
 const path='benchmark-results/semantic-gen.json',again='benchmark-results/semantic-integration-repeat.json';
 try{
  const r=json(path),base=json('benchmark/semantic-baseline.json'),expected=base.m02p04;
  assert.equal(r.format,'astags-semantic-benchmark');assert.equal(r.version,'1');assert.equal(base.status,'engineering-measurements-not-scholarly-gold');
  for(const key of ['engine','profile','references'])assert.deepEqual(r[key],expected[key]);
  assert.deepEqual({sha256:r.synthetic.sha256,counts:r.synthetic.counts},expected.synthetic);assert.equal(r.synthetic.counts.falseResolved,0);assert.equal(r.synthetic.counts.fullMatches,19);
  for(const key of Object.keys(expected.corpus).filter(k=>k!=='referenceObservations'))assert.deepEqual(r.corpus[key],expected.corpus[key],key);
  const {counts:refCounts,observationHash:refHash}=r.corpus.referenceObservations;assert.deepEqual({counts:refCounts,observationHash:refHash},expected.corpus.referenceObservations);
  assert.equal(r.corpus.entryCohortHash,base.m01.corpus.entryCohortHash);assert.equal(r.corpus.cohortHash,base.m01.corpus.cohortHash);assert.deepEqual(r.corpus.states,base.m02p03.corpus.states);assert.equal(r.corpus.observationHash,base.m02p03.corpus.observationHash);assert.equal(r.corpus.operationObservationHash,base.m02p03.corpus.operationObservationHash);assert.equal(r.corpus.states['implicit:resolved'],2);
  const {sha256,counts,operationCases,operationMatches}=r.contextualSynthetic;assert.deepEqual({sha256,counts,operationCases,operationMatches},expected.contextualSynthetic);assert.equal(counts.fullMatches,counts.cases);assert.equal(counts.falseResolved,0);assert.equal(operationMatches,operationCases);
  const {sha256:opHash,counts:opCounts,operationCases:opCases,operationMatches:opMatches,targetCounts}=r.operationsSynthetic;assert.deepEqual({sha256:opHash,counts:opCounts,operationCases:opCases,operationMatches:opMatches,targetCounts},expected.operationsSynthetic);assert.equal(opCounts.fullMatches,opCases);assert.equal(opCounts.falseResolved,0);assert.equal(opMatches,opCases);assert.equal(targetCounts.fullMatches,opCases);assert.equal(targetCounts.falseResolved,0);
  const {sha256:refCaseHash,counts:referenceCounts}=r.referenceSynthetic;assert.equal(refCaseHash,expected.referenceSynthetic.sha256);assert.deepEqual(referenceCounts,expected.referenceSynthetic.counts);assert.equal(referenceCounts.fullMatches,referenceCounts.cases);assert.equal(referenceCounts.falseResolutions,0);
  const p=spawnSync(process.execPath,['benchmark/semantic.mjs','--out','semantic-integration-repeat.json'],{cwd:root,encoding:'utf8'});assert.equal(p.status,0,p.stderr);assert.deepEqual(read(path),read(again));
 }finally{rmSync(new URL(again,root),{force:true});}
});
