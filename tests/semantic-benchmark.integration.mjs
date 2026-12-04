// Run after benchmark:semantic; requires the original private Genesis pair.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=new URL('../',import.meta.url),read=p=>readFileSync(new URL(p,root)),json=p=>JSON.parse(read(p));
test('M02-P06d extends and preserves P06 semantic snapshot: fixed records, explicit entry additions, prior-cohort preservation and determinism',()=>{
 const path='benchmark-results/semantic-gen.json',again='benchmark-results/semantic-integration-repeat.json';
 try{
  const r=json(path),base=json('benchmark/semantic-baseline.json'),expected=base.m02p06,current=base.m02p06d,adds=json('benchmark/p06d-additions.json');
  assert.equal(r.format,'astags-semantic-benchmark');assert.equal(r.version,'1');assert.equal(base.status,'engineering-measurements-not-scholarly-gold');
  assert.equal(base.m02p06b.inherits,'m02p06');assert.equal(base.m02p06c.inherits,'m02p06b');assert.deepEqual(r.engine,current.engine);
  for(const key of ['profile','references'])assert.deepEqual(r[key],current[key]);
  assert.deepEqual({sha256:r.synthetic.sha256,counts:r.synthetic.counts},expected.synthetic);assert.equal(r.synthetic.counts.falseResolved,0);assert.equal(r.synthetic.counts.fullMatches,19);
  for(const key of Object.keys(current.corpus).filter(k=>!['referenceObservations','witnessSetObservations','remainderObservations'].includes(k)))assert.deepEqual(r.corpus[key],current.corpus[key],key);
  const {counts:refCounts,observationHash:refHash}=r.corpus.referenceObservations;assert.deepEqual({counts:refCounts,observationHash:refHash},current.corpus.referenceObservations);
  // Two newly recognized entries and one additional reading. Pair by original source coordinates;
  // retain the previous cohort and check every prior lemma, operation target and reference observation.
  const added=[[152,17854,17902],[158,18927,18949]],key=e=>JSON.stringify([e.record,e.start,e.end]);
  const isAdded=e=>added.some(a=>JSON.stringify(a)===key(e));
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const addedEntry=e=>adds.addedEntrySpans.some(a=>same(a,[e.record,e.start,e.end]));
  const addedReading=(e,i)=>adds.addedReadingSpans.some(a=>same(a,[e.record,...e.readingSpans[i]]));
  const priorEntries=r.corpus.entries.filter(e=>!addedEntry(e)).map(e=>({...e,readingTargets:e.readingTargets.filter((_,i)=>!addedReading(e,i))}));
  assert.equal(priorEntries.length,230);assert.equal(r.corpus.entries.filter(addedEntry).length,6);
  assert.equal(r.corpus.entries.filter(e=>!addedEntry(e)).reduce((n,e)=>n+e.readingSpans.filter((_,i)=>addedReading(e,i)).length,0),12);
  const previous=priorEntries.filter(e=>!isAdded(e));assert.equal(previous.length,base.m02p05.corpus.entryCount);assert.equal(priorEntries.filter(isAdded).length,2);
  const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
  assert.equal(hash(priorEntries.map(({record,start,end,notation})=>({record,start,end,notation}))),expected.corpus.entryCohortHash);
  assert.equal(hash(priorEntries.map(e=>e.actual)),expected.corpus.observationHash);
  assert.equal(hash(priorEntries.map(e=>e.readingTargets)),expected.corpus.operationObservationHash);
  const inP06d=x=>[...adds.addedEntrySpans,...adds.addedReadingSpans].some(([record,start,end])=>x.record===record&&start<=x.start&&x.end<=end);
  const priorRefs=r.corpus.referenceObservations.rows.filter(x=>!inP06d(x)),priorSets=r.corpus.witnessSetObservations.rows.filter(x=>!inP06d(x));
  assert.equal(hash(priorRefs),expected.corpus.referenceObservations.observationHash);
  assert.equal(hash(priorSets),expected.corpus.witnessSetObservations.observationHash);
  assert.equal(r.corpus.witnessSetObservations.headerObservationHash,expected.corpus.witnessSetObservations.headerObservationHash);
  assert.equal(r.corpus.cohortHash,base.m01.corpus.cohortHash);
  assert.equal(hash(previous.map(({record,start,end,notation})=>({record,start,end,notation}))),base.m02p05.corpus.entryCohortHash);
  assert.equal(hash(previous.map(e=>e.actual)),base.m02p05.corpus.observationHash);
  const extra=previous.find(e=>e.record===103&&e.start===11087&&e.end===11204);assert.equal(extra.readingTargets.length,3);
  assert.equal(hash(previous.map(e=>e===extra?e.readingTargets.slice(0,2):e.readingTargets)),base.m02p05.corpus.operationObservationHash);
  const inNew=x=>added.some(([record,start,end])=>x.record===record&&start<=x.start&&x.end<=end);
  assert.equal(hash(priorRefs.filter(x=>!inNew(x))),base.m02p05.corpus.referenceObservations.observationHash);
  assert.equal(hash(priorSets.filter(x=>!inNew(x))),base.m02p05.corpus.witnessSetObservations.observationHash);
  assert.equal(r.corpus.states['implicit:resolved'],2);
  const {counts:remCounts,observationHash:remHash}=r.corpus.remainderObservations;assert.deepEqual({counts:remCounts,observationHash:remHash},expected.corpus.remainderObservations);assert.deepEqual(remCounts,{unresolved:1});

  const {sha256,counts,operationCases,operationMatches}=r.contextualSynthetic;assert.deepEqual({sha256,counts,operationCases,operationMatches},expected.contextualSynthetic);assert.equal(counts.fullMatches,counts.cases);assert.equal(counts.falseResolved,0);assert.equal(operationMatches,operationCases);
  const {sha256:opHash,counts:opCounts,operationCases:opCases,operationMatches:opMatches,targetCounts}=r.operationsSynthetic;assert.deepEqual({sha256:opHash,counts:opCounts,operationCases:opCases,operationMatches:opMatches,targetCounts},expected.operationsSynthetic);assert.equal(opCounts.fullMatches,opCases);assert.equal(opCounts.falseResolved,0);assert.equal(opMatches,opCases);assert.equal(targetCounts.fullMatches,opCases);assert.equal(targetCounts.falseResolved,0);
  const {sha256:refCaseHash,counts:referenceCounts}=r.referenceSynthetic;assert.equal(refCaseHash,expected.referenceSynthetic.sha256);assert.deepEqual(referenceCounts,expected.referenceSynthetic.counts);assert.equal(referenceCounts.fullMatches,referenceCounts.cases);assert.equal(referenceCounts.falseResolutions,0);
  const {sha256:setCaseHash,counts:setCaseCounts}=r.witnessSetSynthetic;assert.deepEqual({sha256:setCaseHash,counts:setCaseCounts},expected.witnessSetSynthetic);assert.equal(setCaseCounts.fullMatches,setCaseCounts.cases);assert.equal(setCaseCounts.observationMatches,setCaseCounts.observations);assert.equal(setCaseCounts.falseResolutions,0);
  const {counts:setCounts,observationHash:setHash,headerObservationHash}=r.corpus.witnessSetObservations;assert.deepEqual({counts:setCounts,observationHash:setHash,headerObservationHash},current.corpus.witnessSetObservations);
  const p=spawnSync(process.execPath,['benchmark/semantic.mjs','--out','semantic-integration-repeat.json'],{cwd:root,encoding:'utf8'});assert.equal(p.status,0,p.stderr);assert.deepEqual(read(path),read(again));
 }finally{rmSync(new URL(again,root),{force:true});}
});
