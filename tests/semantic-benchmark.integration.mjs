// Run after benchmark:semantic; requires the original private Genesis pair.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=new URL('../',import.meta.url),read=p=>readFileSync(new URL(p,root)),json=p=>JSON.parse(read(p));
test('M02-P06f extends and preserves earlier semantic snapshots: fixed records, explicit entry additions, prior-cohort preservation and determinism',()=>{
 const path='benchmark-results/semantic-gen.json',again='benchmark-results/semantic-integration-repeat.json';
 try{
  const r=json(path),base=json('benchmark/semantic-baseline.json'),expected=base.m02p06,current=base.m02p06f,adds=json('benchmark/p06d-additions.json'),next=json('benchmark/p06e-additions.json');
  assert.equal(r.format,'astags-semantic-benchmark');assert.equal(r.version,'1');assert.equal(base.status,'engineering-measurements-not-scholarly-gold');
  assert.equal(base.m02p06b.inherits,'m02p06');assert.equal(base.m02p06c.inherits,'m02p06b');assert.equal(base.m02p06g5.inherits,'m02p06g4');assert.equal(base.m02p06h1.inherits,'m02p06g5');assert.deepEqual(r.engine,base.m02p06h1.engine);
  // P06g.3 changes only profile-owned binding metadata. Pin the new complete profile
  // and reconstruct the exact canonical P06f profile before checking all frozen results.
  const bindings=base.m02p06g3,consumption=base.m02p06g4,configured=json('profiles/drafts/genesis.json');
  assert.equal(bindings.inherits,'m02p06f');assert.equal(configured.evidenceBindings.version,bindings.bindingVersion);
  assert.equal(consumption.inherits,'m02p06g3');assert.deepEqual(r.profile,base.m02p06h1.profile);assert.deepEqual(r.references,current.references);
  const rawHash=b=>createHash('sha256').update(b).digest('hex');
  assert.equal(rawHash(read('profiles/drafts/genesis.json')),base.m02p06h1.profile.sha256);
  assert.equal(configured.evidenceBindings.entries.filter(e=>e.consume==='manuscript-definition').length,base.m02p06h1.manuscriptDefinitions);
  for(const entry of configured.evidenceBindings.entries)if(entry.consume==='manuscript-definition')delete entry.consume;
  assert.equal(rawHash(JSON.stringify(configured,null,2)+'\n'),consumption.profile.sha256);
  assert.equal(configured.evidenceBindings.entries.filter(e=>e.consume==='qualification-definition').length,consumption.qualificationDefinitions);
  for(const entry of configured.evidenceBindings.entries)delete entry.consume;
  assert.equal(rawHash(JSON.stringify(configured,null,2)+'\n'),bindings.profile.sha256);
  delete configured.evidenceBindings;
  assert.equal(rawHash(JSON.stringify(configured,null,2)+'\n'),current.profile.sha256);
  assert.deepEqual({sha256:r.synthetic.sha256,counts:r.synthetic.counts},expected.synthetic);assert.equal(r.synthetic.counts.falseResolved,0);assert.equal(r.synthetic.counts.fullMatches,19);
  for(const key of Object.keys(current.corpus).filter(k=>!['referenceObservations','witnessSetObservations','remainderObservations'].includes(k)))assert.deepEqual(r.corpus[key],current.corpus[key],key);
  const {counts:refCounts,observationHash:refHash}=r.corpus.referenceObservations;assert.deepEqual({counts:refCounts,observationHash:refHash},current.corpus.referenceObservations);
  // Remove only coordinate-pinned P06f additions and check the full P06e cohort.
  const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const newest=json('benchmark/p06f-additions.json');
  const isP06fEntry=e=>newest.addedEntrySpans.some(a=>same(a,[e.record,e.start,e.end]));
  const isP06fReading=(e,i)=>newest.addedReadingSpans.some(a=>same(a,[e.record,...e.readingSpans[i]]));
  const p06eEntries=r.corpus.entries.filter(e=>!isP06fEntry(e)).map(e=>({...e,readingTargets:e.readingTargets.filter((_,i)=>!isP06fReading(e,i)),readingSpans:e.readingSpans.filter((_,i)=>!isP06fReading(e,i))}));
  assert.equal(r.corpus.entries.filter(isP06fEntry).length,1);
  assert.equal(r.corpus.entries.filter(e=>!isP06fEntry(e)).reduce((n,e)=>n+e.readingSpans.filter((_,i)=>isP06fReading(e,i)).length,0),4);
  const p06e=base.m02p06e.corpus;
  assert.equal(p06eEntries.length,p06e.entryCount);
  assert.equal(hash(p06eEntries.map(({record,start,end,notation})=>({record,start,end,notation}))),p06e.entryCohortHash);
  assert.equal(hash(p06eEntries.map(e=>e.actual)),p06e.observationHash);
  assert.equal(hash(p06eEntries.map(e=>e.readingTargets)),p06e.operationObservationHash);
  const inP06f=x=>[...newest.addedEntrySpans,...newest.addedReadingSpans].some(([record,start,end])=>x.record===record&&start<=x.start&&x.end<=end);
  const p06eRefs=r.corpus.referenceObservations.rows.filter(x=>!inP06f(x)),p06eSets=r.corpus.witnessSetObservations.rows.filter(x=>!inP06f(x));
  assert.equal(hash(p06eRefs),p06e.referenceObservations.observationHash);
  assert.equal(hash(p06eSets),p06e.witnessSetObservations.observationHash);
  // Remove only coordinate-pinned P06e additions and verify the full P06d cohort.
  const newEntry=e=>next.addedEntrySpans.some(a=>same(a,[e.record,e.start,e.end]));
  const newReading=(e,i)=>next.addedReadingSpans.some(a=>same(a,[e.record,...e.readingSpans[i]]));
  const p06dEntries=p06eEntries.filter(e=>!newEntry(e)).map(e=>({...e,readingTargets:e.readingTargets.filter((_,i)=>!newReading(e,i)),readingSpans:e.readingSpans.filter((_,i)=>!newReading(e,i))}));
  assert.equal(p06eEntries.filter(newEntry).length,6);
  assert.equal(p06eEntries.filter(e=>!newEntry(e)).reduce((n,e)=>n+e.readingSpans.filter((_,i)=>newReading(e,i)).length,0),5);
  const p06d=base.m02p06d.corpus;
  assert.equal(p06dEntries.length,p06d.entryCount);
  assert.equal(hash(p06dEntries.map(({record,start,end,notation})=>({record,start,end,notation}))),p06d.entryCohortHash);
  assert.equal(hash(p06dEntries.map(e=>e.actual)),p06d.observationHash);
  assert.equal(hash(p06dEntries.map(e=>e.readingTargets)),p06d.operationObservationHash);
  const inP06e=x=>[...next.addedEntrySpans,...next.addedReadingSpans].some(([record,start,end])=>x.record===record&&start<=x.start&&x.end<=end);
  const p06dRefs=p06eRefs.filter(x=>!inP06e(x)),p06dSets=p06eSets.filter(x=>!inP06e(x));
  assert.equal(hash(p06dRefs),p06d.referenceObservations.observationHash);
  assert.equal(hash(p06dSets),p06d.witnessSetObservations.observationHash);
  // Two newly recognized entries and one additional reading. Pair by original source coordinates;
  // retain the previous cohort and check every prior lemma, operation target and reference observation.
  const added=[[152,17854,17902],[158,18927,18949]],key=e=>JSON.stringify([e.record,e.start,e.end]);
  const isAdded=e=>added.some(a=>JSON.stringify(a)===key(e));
  const addedEntry=e=>adds.addedEntrySpans.some(a=>same(a,[e.record,e.start,e.end]));
  const addedReading=(e,i)=>adds.addedReadingSpans.some(a=>same(a,[e.record,...e.readingSpans[i]]));
  const priorEntries=p06dEntries.filter(e=>!addedEntry(e)).map(e=>({...e,readingTargets:e.readingTargets.filter((_,i)=>!addedReading(e,i))}));
  assert.equal(priorEntries.length,230);assert.equal(p06dEntries.filter(addedEntry).length,6);
  assert.equal(p06dEntries.filter(e=>!addedEntry(e)).reduce((n,e)=>n+e.readingSpans.filter((_,i)=>addedReading(e,i)).length,0),12);
  const previous=priorEntries.filter(e=>!isAdded(e));assert.equal(previous.length,base.m02p05.corpus.entryCount);assert.equal(priorEntries.filter(isAdded).length,2);
  assert.equal(hash(priorEntries.map(({record,start,end,notation})=>({record,start,end,notation}))),expected.corpus.entryCohortHash);
  assert.equal(hash(priorEntries.map(e=>e.actual)),expected.corpus.observationHash);
  assert.equal(hash(priorEntries.map(e=>e.readingTargets)),expected.corpus.operationObservationHash);
  const inP06d=x=>[...adds.addedEntrySpans,...adds.addedReadingSpans].some(([record,start,end])=>x.record===record&&start<=x.start&&x.end<=end);
  const priorRefs=p06dRefs.filter(x=>!inP06d(x)),priorSets=p06dSets.filter(x=>!inP06d(x));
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
