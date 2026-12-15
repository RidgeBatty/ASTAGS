// Run after benchmark:semantic; requires the original private Genesis pair.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {build72Profile,build71Profile,build70Profile,build54Profile,build56Profile,build57Profile,build58Profile,build59Profile,build60Profile} from './fixtures/build54-profile.mjs';
const root=new URL('../',import.meta.url),read=p=>readFileSync(new URL(p,root)),json=p=>JSON.parse(read(p));
test('M02-P06f extends and preserves earlier semantic snapshots: fixed records, explicit entry additions, prior-cohort preservation and determinism',()=>{
 const path='benchmark-results/semantic-gen.json',again='benchmark-results/semantic-integration-repeat.json';
 try{
  const r=json(path),base=json('benchmark/semantic-baseline.json'),expected=base.m02p06,current=base.m02p06f,adds=json('benchmark/p06d-additions.json'),next=json('benchmark/p06e-additions.json');
  assert.equal(r.format,'astags-semantic-benchmark');assert.equal(r.version,'1');assert.equal(base.status,'engineering-measurements-not-scholarly-gold');
  assert.equal(base.m02p06b.inherits,'m02p06');assert.equal(base.m02p06c.inherits,'m02p06b');assert.equal(base.m02p06g5.inherits,'m02p06g4');assert.equal(base.m02p06h1.inherits,'m02p06g5');assert.equal(base.m02p06h2.inherits,'m02p06h1');assert.equal(base.m02p06h3.inherits,'m02p06h2');assert.equal(base.m02p06h4.inherits,'m02p06h3');assert.equal(base.build54.inherits,'build53');assert.equal(base.build55.inherits,'build54');assert.equal(base.build56.inherits,'build55');assert.equal(base.build57.inherits,'build56');assert.equal(base.build58.inherits,'build57');assert.equal(base.build59.inherits,'build58');assert.equal(base.build60.inherits,'build59');assert.equal(base.build61.inherits,'build60');assert.equal(base.build62.inherits,'build61');assert.deepEqual(base.build62.profile,base.build61.profile);assert.equal(base.build63.inherits,'build62');assert.deepEqual(base.build63.profile,base.build62.profile);assert.equal(base.build64.inherits,'build63');assert.deepEqual(base.build64.profile,base.build63.profile);assert.equal(base.build65.inherits,'build64');assert.deepEqual(base.build65.profile,base.build64.profile);assert.equal(base.build66.inherits,'build65');assert.deepEqual(base.build66.profile,base.build65.profile);assert.equal(base.build67.inherits,'build66');assert.deepEqual(base.build67.profile,base.build66.profile);assert.equal(base.build68.inherits,'build67');assert.deepEqual(base.build68.profile,base.build67.profile);assert.equal(base.build69.inherits,'build68');assert.deepEqual(base.build69.profile,base.build68.profile);assert.equal(base.build70.inherits,'build69');assert.deepEqual(base.build70.profile,base.build69.profile);assert.deepEqual(r.engine,json('benchmark/build76-additions.json').engine);assert.deepEqual(base.build54.profile,base.build53.profile);
  // P06g.3 changes only profile-owned binding metadata. Pin the new complete profile
  // and reconstruct the exact canonical P06f profile before checking all frozen results.
  const bindings=base.m02p06g3,consumption=base.m02p06g4,configured=build54Profile(json('profiles/drafts/genesis.json'));
  assert.equal(bindings.inherits,'m02p06f');assert.equal(configured.evidenceBindings.version,bindings.bindingVersion);
  assert.equal(consumption.inherits,'m02p06g3');assert.deepEqual(r.profile,json('benchmark/build75-additions.json').profile);assert.deepEqual(r.references,current.references);
  const rawHash=b=>createHash('sha256').update(b).digest('hex');
  assert.equal(rawHash(read('profiles/drafts/genesis.json')),r.profile.sha256);
  assert.equal(rawHash(JSON.stringify(build72Profile(json('profiles/drafts/genesis.json')),null,2)+'\n'),json('benchmark/build72-additions.json').profile.sha256);
  assert.equal(rawHash(JSON.stringify(build71Profile(json('profiles/drafts/genesis.json')),null,2)+'\n'),json('benchmark/build71-additions.json').profile.sha256);
  assert.equal(rawHash(JSON.stringify(build70Profile(json('profiles/drafts/genesis.json')),null,2)+'\n'),base.build61.profile.sha256);
  assert.equal(rawHash(JSON.stringify(build60Profile(json('profiles/drafts/genesis.json')),null,2)+'\n'),base.build60.profile.sha256);
  assert.equal(rawHash(JSON.stringify(build59Profile(json('profiles/drafts/genesis.json')),null,2)+'\n'),base.build59.profile.sha256);
  assert.equal(rawHash(JSON.stringify(build58Profile(json('profiles/drafts/genesis.json')),null,2)+'\n'),base.build58.profile.sha256);
  assert.equal(rawHash(JSON.stringify(build57Profile(json('profiles/drafts/genesis.json')),null,2)+'\n'),base.build57.profile.sha256);
  assert.equal(rawHash(JSON.stringify(build56Profile(json('profiles/drafts/genesis.json')),null,2)+'\n'),base.build55.profile.sha256);
  assert.equal(rawHash(JSON.stringify(configured,null,2)+'\n'),base.build53.profile.sha256);
  assert.equal(configured.evidenceBindings.entries.filter(e=>e.context).length,base.build53.contextualDefinitions);
  assert.equal(configured.evidenceBindings.entries.filter(e=>e.target.qualifiedParts).length,base.build53.qualifiedCompoundDefinitions);
  configured.evidenceBindings.entries=configured.evidenceBindings.entries.filter(e=>!e.context&&!e.target.qualifiedParts);
  assert.equal(rawHash(JSON.stringify(configured,null,2)+'\n'),base.m02p06h4.profile.sha256);
  assert.equal(configured.evidenceBindings.entries.filter(e=>e.consume==='compound-definition').length,base.m02p06h4.compoundDefinitions);
  configured.evidenceBindings.entries=configured.evidenceBindings.entries.filter(e=>e.target.kind!=='compound');
  assert.equal(rawHash(JSON.stringify(configured,null,2)+'\n'),base.m02p06h3.profile.sha256);
  assert.equal(configured.evidenceBindings.entries.filter(e=>e.consume==='operation-definition').length,base.m02p06h3.operationDefinitions);
  for(const entry of configured.evidenceBindings.entries)if(entry.consume==='operation-definition')delete entry.consume;
  assert.equal(rawHash(JSON.stringify(configured,null,2)+'\n'),base.m02p06h2.profile.sha256);
  assert.equal(configured.evidenceBindings.entries.filter(e=>['author-definition','work-definition'].includes(e.consume)).length,base.m02p06h2.citationDefinitions);
  for(const entry of configured.evidenceBindings.entries)if(['author-definition','work-definition'].includes(entry.consume))delete entry.consume;
  assert.equal(rawHash(JSON.stringify(configured,null,2)+'\n'),base.m02p06h1.profile.sha256);
  assert.equal(configured.evidenceBindings.entries.filter(e=>e.consume==='manuscript-definition').length,base.m02p06h1.manuscriptDefinitions);
  for(const entry of configured.evidenceBindings.entries)if(entry.consume==='manuscript-definition')delete entry.consume;
  assert.equal(rawHash(JSON.stringify(configured,null,2)+'\n'),consumption.profile.sha256);
  assert.equal(configured.evidenceBindings.entries.filter(e=>e.consume==='qualification-definition').length,consumption.qualificationDefinitions);
  for(const entry of configured.evidenceBindings.entries)delete entry.consume;
  assert.equal(rawHash(JSON.stringify(configured,null,2)+'\n'),bindings.profile.sha256);
  delete configured.evidenceBindings;
  assert.equal(rawHash(JSON.stringify(configured,null,2)+'\n'),current.profile.sha256);
  assert.deepEqual({sha256:r.synthetic.sha256,counts:r.synthetic.counts},expected.synthetic);assert.equal(r.synthetic.counts.falseResolved,0);assert.equal(r.synthetic.counts.fullMatches,19);
  // Build 76: nested group alternatives are retained rather than dropped. Pin the
  // three changed observations and restore their exact prior rows for every historical gate.
  const b76=json('benchmark/build76-additions.json'),key76=x=>JSON.stringify([x.record,x.role,x.start,x.end]);
  const sets76=r.corpus.witnessSetObservations,changes76=new Map(b76.modifiedRows.map(x=>[key76(x.current),x]));
  assert.equal(changes76.size,3);assert.deepEqual(sets76.counts,b76.counts);assert.equal(sets76.observationHash,b76.observationHash);assert.equal(sets76.headerObservationHash,b76.headerObservationHash);
  assert.deepEqual(sets76.rows.filter(x=>changes76.has(key76(x))),b76.modifiedRows.map(x=>x.current));
  sets76.rows=sets76.rows.map(x=>changes76.get(key76(x))?.previous??x);sets76.observationHash=rawHash(JSON.stringify(sets76.rows));assert.equal(sets76.observationHash,b76.previousObservationHash);sets76.counts=b76.previousCounts;
  // Build 75: only the three coordinate-pinned elided-word alignments may change.
  const b75=json('benchmark/build75-additions.json'),key75=e=>JSON.stringify([e.record,e.start,e.end]);
  const changed75=new Map(b75.modifiedEntries.map(e=>[key75(e.current),e]));
  assert.deepEqual(r.corpus.entries.filter(e=>changed75.has(key75(e))),b75.modifiedEntries.map(e=>e.current));
  assert.equal(changed75.size,3);
  r.corpus.entries=r.corpus.entries.map(e=>changed75.get(key75(e))?.previous??e);
  for(const [k,pin] of Object.entries(b75.corpusFields)){assert.deepEqual(r.corpus[k],pin.current);r.corpus[k]=pin.previous;}
  // Build 72: verify exact new observations, then remove only their pinned deltas
  // before executing every historical semantic gate below.
  const b72=json('benchmark/build72-additions.json'),h72=v=>rawHash(JSON.stringify(v));
  const key72=e=>JSON.stringify([e.record,e.start,e.end]);
  const added72=new Set(b72.addedEntries.map(key72)),modified72=new Map(b72.modifiedEntries.map(e=>[key72(e.current),e]));
  assert.deepEqual(r.corpus.entries.filter(e=>added72.has(key72(e))),b72.addedEntries);
  assert.deepEqual(r.corpus.entries.filter(e=>modified72.has(key72(e))),b72.modifiedEntries.map(e=>e.current));
  r.corpus.entries=r.corpus.entries.filter(e=>!added72.has(key72(e))).map(e=>modified72.get(key72(e))?.previous??e);
  for(const [k,pin] of Object.entries(b72.corpusFields)){assert.deepEqual(r.corpus[k],pin.current);r.corpus[k]=pin.previous;}
  for(const k of ['referenceObservations','witnessSetObservations']){
   const obs=r.corpus[k],pin=b72[k],keys=new Set(pin.addedRowKeys);assert.deepEqual(obs.counts,pin.counts);assert.equal(obs.observationHash,pin.observationHash);
   const added=obs.rows.filter(x=>keys.has(h72(x)));assert.equal(added.length,pin.addedRowCount);assert.equal(h72(added),pin.addedRowHash);
   obs.rows=obs.rows.filter(x=>!keys.has(h72(x)));obs.observationHash=h72(obs.rows);assert.equal(obs.observationHash,pin.previousObservationHash);obs.counts=pin.previousCounts;
  }
  // Build 71: verify exact new observations, then remove only their pinned deltas
  // before executing every historical semantic gate below.
  const b71=json('benchmark/build71-additions.json'),h71=v=>rawHash(JSON.stringify(v));
  const key71=e=>JSON.stringify([e.record,e.start,e.end]);
  const added71=new Set(b71.addedEntries.map(key71)),modified71=new Map(b71.modifiedEntries.map(e=>[key71(e.current),e]));
  assert.deepEqual(r.corpus.entries.filter(e=>added71.has(key71(e))),b71.addedEntries);
  assert.deepEqual(r.corpus.entries.filter(e=>modified71.has(key71(e))),b71.modifiedEntries.map(e=>e.current));
  r.corpus.entries=r.corpus.entries.filter(e=>!added71.has(key71(e))).map(e=>modified71.get(key71(e))?.previous??e);
  for(const [k,pin] of Object.entries(b71.corpusFields)){assert.deepEqual(r.corpus[k],pin.current);r.corpus[k]=pin.previous;}
  for(const k of ['referenceObservations','witnessSetObservations']){
   const obs=r.corpus[k],pin=b71[k],keys=new Set(pin.addedRowKeys);assert.deepEqual(obs.counts,pin.counts);assert.equal(obs.observationHash,pin.observationHash);
   const added=obs.rows.filter(x=>keys.has(h71(x)));assert.equal(added.length,pin.addedRowCount);assert.equal(h71(added),pin.addedRowHash);
   obs.rows=obs.rows.filter(x=>!keys.has(h71(x)));obs.observationHash=h71(obs.rows);assert.equal(obs.observationHash,pin.previousObservationHash);obs.counts=pin.previousCounts;
  }
  // Build 61 adds one complete entry; restore only its coordinate-pinned observations.
  const b61=json('benchmark/build61-additions.json'),h61=v=>rawHash(JSON.stringify(v));
  const in61=x=>x.record===b61.addedEntry.record&&x.start>=b61.addedEntry.start&&x.end<=b61.addedEntry.end;
  assert.deepEqual(r.corpus.entries.filter(in61),[b61.addedEntry]);
  r.corpus.entries=r.corpus.entries.filter(x=>!in61(x));
  for(const [k,pin] of Object.entries(b61.corpusFields)){assert.deepEqual(r.corpus[k],pin.current);r.corpus[k]=pin.previous;}
  for(const k of ['referenceObservations','witnessSetObservations']){
   const obs=r.corpus[k],pin=b61[k];assert.deepEqual(obs.counts,pin.counts);assert.equal(obs.observationHash,pin.observationHash);assert.deepEqual(obs.rows.filter(in61),pin.addedRows);
   obs.rows=obs.rows.filter(x=>!in61(x));obs.observationHash=h61(obs.rows);assert.equal(obs.observationHash,pin.previousObservationHash);
   for(const [key,n] of Object.entries(pin.countsDelta)){obs.counts[key]-=n;if(obs.counts[key]===0)delete obs.counts[key];}
  }
  // Remove only the pinned Build 60 reading and its independently scoped observations.
  const b60=json('benchmark/build60-additions.json'),h60=v=>rawHash(JSON.stringify(v));
  const added60=(e,i)=>JSON.stringify([e.record,...e.readingSpans[i]])===JSON.stringify(b60.addedReadingSpan);
  assert.equal(r.corpus.entries.reduce((n,e)=>n+e.readingSpans.filter((_,i)=>added60(e,i)).length,0),1);
  const undo60=(counts,delta)=>{for(const [k,n] of Object.entries(delta)){counts[k]-=n;if(counts[k]===0)delete counts[k];}};
  for(const [k,delta] of Object.entries(b60.countDeltas)){assert.deepEqual(r.corpus[k],b60[k]);undo60(r.corpus[k],delta);}
  assert.equal(r.corpus.operationObservationHash,b60.operationObservationHash);
  r.corpus.entries=r.corpus.entries.map(e=>({...e,readingTargets:e.readingTargets.filter((_,i)=>!added60(e,i)),readingSpans:e.readingSpans.filter((_,i)=>!added60(e,i))}));
  r.corpus.operationObservationHash=h60(r.corpus.entries.map(e=>e.readingTargets));
  const in60=x=>x.record===b60.addedReadingSpan[0]&&x.start>=b60.addedReadingSpan[1]&&x.end<=b60.addedReadingSpan[2];
  for(const k of ['referenceObservations','witnessSetObservations']){
   const obs=r.corpus[k],pin=b60[k],rows=obs.rows.filter(in60);
   assert.deepEqual(obs.counts,pin.counts);assert.equal(obs.observationHash,pin.observationHash);
   assert.equal(rows.length,pin.addedRowCount);assert.equal(h60(rows),pin.addedRowHash);
   obs.rows=obs.rows.filter(x=>!in60(x));obs.observationHash=h60(obs.rows);assert.equal(obs.observationHash,pin.previousObservationHash);undo60(obs.counts,pin.countsDelta);
  }
  // Build 59: preserve every earlier observation except the explicitly enabled insertion
  // anchor on the recovered reading whose containing variation unit is now complete.
  const b59=json('benchmark/build59-additions.json'),h59=v=>rawHash(JSON.stringify(v));
  const added59=(e,i)=>JSON.stringify([e.record,...e.readingSpans[i]])===JSON.stringify(b59.addedReadingSpan);
  const aligned=(e,i)=>JSON.stringify([e.record,...e.readingSpans[i]])===JSON.stringify(b59.newlyAlignedReadingSpan);
  assert.equal(r.corpus.entries.reduce((n,e)=>n+e.readingSpans.filter((_,i)=>added59(e,i)).length,0),1);
  assert.equal(r.corpus.entries.reduce((n,e)=>n+e.readingSpans.filter((_,i)=>aligned(e,i)).length,0),1);
  const alignedEntry=r.corpus.entries.find(e=>e.readingSpans.some((_,i)=>aligned(e,i)));
  assert.deepEqual(alignedEntry.readingTargets[alignedEntry.readingSpans.findIndex((_,i)=>aligned(alignedEntry,i))],{state:'resolved',spans:[{anchor:90}]});
  const undoCounts=(counts,delta)=>{for(const [k,n] of Object.entries(delta)){counts[k]-=n;if(counts[k]===0)delete counts[k];}};
  for(const [k,delta] of Object.entries(b59.countDeltas)){assert.deepEqual(r.corpus[k],b59[k]);undoCounts(r.corpus[k],delta);}
  assert.equal(r.corpus.operationObservationHash,b59.operationObservationHash);
  r.corpus.entries=r.corpus.entries.map(e=>({...e,readingTargets:e.readingTargets.map((t,i)=>aligned(e,i)?{state:'not-projected',spans:[]}:t).filter((_,i)=>!added59(e,i)),readingSpans:e.readingSpans.filter((_,i)=>!added59(e,i))}));
  r.corpus.operationObservationHash=h59(r.corpus.entries.map(e=>e.readingTargets));
  const inNewReading=x=>x.record===b59.addedReadingSpan[0]&&x.start>=b59.addedReadingSpan[1]&&x.end<=b59.addedReadingSpan[2];
  for(const k of ['referenceObservations','witnessSetObservations']){
   const obs=r.corpus[k],pin=b59[k],rows=obs.rows.filter(inNewReading);
   assert.deepEqual(obs.counts,pin.counts);assert.equal(obs.observationHash,pin.observationHash);
   assert.equal(rows.length,pin.addedRowCount);assert.equal(h59(rows),pin.addedRowHash);
   obs.rows=obs.rows.filter(x=>!inNewReading(x));obs.observationHash=h59(obs.rows);assert.equal(obs.observationHash,pin.previousObservationHash);undoCounts(obs.counts,pin.countsDelta);
  }
  // Pin the new observation and remove only its source-coordinate additions before checking frozen history.
  const b55=json('benchmark/build55-additions.json'),h=v=>rawHash(JSON.stringify(v));
  assert.deepEqual(r.corpus.operations,base.build55.operations);
  assert.deepEqual(r.corpus.readingCitationAuthors,base.build55.readingCitationAuthors);
  assert.equal(r.corpus.operationObservationHash,base.build55.operationObservationHash);
  const refs55=r.corpus.referenceObservations;
  assert.deepEqual({counts:refs55.counts,observationHash:refs55.observationHash},base.build55.referenceObservations);
  const added55=(e,i)=>b55.addedReadingSpans.some(x=>JSON.stringify(x)===JSON.stringify([e.record,...e.readingSpans[i]]));
  assert.equal(r.corpus.entries.reduce((n,e)=>n+e.readingSpans.filter((_,i)=>added55(e,i)).length,0),1);
  r.corpus.entries=r.corpus.entries.map(e=>({...e,readingTargets:e.readingTargets.filter((_,i)=>!added55(e,i)),readingSpans:e.readingSpans.filter((_,i)=>!added55(e,i))}));
  r.corpus.operationObservationHash=h(r.corpus.entries.map(e=>e.readingTargets));
  const isNewRef=x=>b55.addedReferenceRows.some(y=>JSON.stringify(x)===JSON.stringify(y));
  assert.deepEqual(refs55.rows.filter(isNewRef),b55.addedReferenceRows);
  refs55.rows=refs55.rows.filter(x=>!isNewRef(x));refs55.observationHash=h(refs55.rows);
  for(const [key,n] of Object.entries({'author:unresolved':1,'author:with-candidates':1,'work:unresolved':1,'work:with-candidates':1,'citation-locator:other':2,'qualification:unresolved':1}))refs55.counts[key]-=n;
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
