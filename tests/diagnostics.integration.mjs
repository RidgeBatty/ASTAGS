// Requires private original Genesis files and validated introduction evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {ingestUtf8,ENGINE_VERSION} from '../dist/core/index.js';
import {chars,excluded} from '../benchmark/metrics.mjs';
const root=new URL('../',import.meta.url),read=p=>readFileSync(new URL(p,root)),json=p=>JSON.parse(read(p));
const hash=x=>createHash('sha256').update(x).digest('hex');
const dir='benchmark-results/';
const names=['gen-diagnostics-integration-a.json','gen-diagnostics-integration-b.json'];
const run=out=>spawnSync(process.execPath,['benchmark/diagnostics.mjs','--out',out],{cwd:root,encoding:'utf8'});
test('private diagnostics are deterministic, account for every gap and retain source links without changing benchmark observations',()=>{
 try{
  for(const name of names){const p=run(name);assert.equal(p.status,0,p.stderr??p.error?.message);}
  const a=read(dir+names[0]),b=read(dir+names[1]);assert.deepEqual(a,b);
  assert.deepEqual(read(dir+names[0].replace('.json','.md')),read(dir+names[1].replace('.json','.md')));
  const r=JSON.parse(a),s=r.summary,baseline=json('benchmark-results/gen.json'),sem=json('benchmark-results/semantic-gen.json');
  assert.deepEqual(r.engine,ENGINE_VERSION);assert.deepEqual(baseline.engine,ENGINE_VERSION);assert.deepEqual(sem.engine,ENGINE_VERSION);
  assert.equal(r.recordCohortHash,baseline.recordCohortHash);
  assert.deepEqual([s.records,s.eligible,s.primary,s.provisional,s.unknown],[37,8365,8056,102,207]);
  assert.equal(s.primary,baseline.corpus.currentRecognized);assert.equal(s.eligible,baseline.corpus.characters);assert.equal(s.provisional,baseline.recoveryCoverage.provisionalCharacters);
  assert.deepEqual([s.gapFragments,s.unmatchedGapFragments,s.primaryGapCharacters],[7,7,309]);
  assert.equal(s.semanticScopeCounts['entries.lemma.target:resolved'],156);
  assert.equal(s.semanticCounts['operation:resolved'],sem.corpus.operations.resolved);
  assert.equal(s.semanticCounts['citation-locator:other'],sem.corpus.referenceObservations.counts['citation-locator:other']);
  assert.deepEqual([s.evidence.records,s.evidence.bindingEntries,s.evidence.consumptionConfiguredEntries,s.evidence.actualUseOccurrences,s.evidence.distinctActuallyUsedRecords],[746,128,119,766,86]);
  const profile=json('profiles/drafts/genesis.json'),p='test-input/apparatus/gen.txt';
  const ingested=ingestUtf8(read(p),{id:{edition:profile.edition,kind:'source',localId:p},role:'apparatus',provenance:{origin:p,rights:'restricted'},formatting:{status:'not-provided'}});
  assert.equal(ingested.status,'complete');const text=ingested.source.text;
  const catalogue=new Map(r.catalogInventory.flatMap(c=>c.records.map(x=>[JSON.stringify([c.file,x.recordId]),x])));
  const routeIds=new Set(r.reviewRoutes.map(x=>x.id));
  const validMatches=(matches,base,span)=>{for(const m of matches){assert.equal(text.slice(base+m.start,base+m.end),m.notation);assert.ok(base+m.start>=span.start&&base+m.end<=span.end);for(const ref of m.records)assert.ok(catalogue.has(JSON.stringify([ref.file,ref.recordId])));}};
  const originalCoverage=new Set();let semanticRows=0;
  for(const rec of r.records){const base=rec.span.start,bench=baseline.recoveryCoverage.records.find(x=>x.id===rec.record);assert.ok(bench);
   assert.deepEqual([rec.structural.summary.eligible,rec.structural.summary.primary,rec.structural.summary.provisional],[bench.eligibleCharacters,bench.primaryCharacters,bench.provisionalCharacters]);
   const eligible=chars(text.slice(base,rec.span.end)).filter(x=>!excluded(x.c));
   const classified=new Set(bench.primaryRoleRuns.flatMap(([lo,hi])=>eligible.filter(x=>lo<=x.offset&&x.offset<hi).map(x=>x.offset)));
   for(const g of rec.structural.gaps){assert.ok(g.classes.length);assert.equal(g.source,text.slice(g.originalSpan.start,g.originalSpan.end));assert.equal(g.originalSpan.start,base+g.span.start);assert.ok(g.reviewRoutes.every(x=>routeIds.has(x)));validMatches(g.evidenceMatches,base,g.originalSpan);
    for(const run of g.runs){const points=chars(text.slice(base+run.start,base+run.end),base+run.start);assert.equal(points.length,run.characters);for(const {c,offset} of points){assert.ok(!excluded(c));assert.equal(classified.has(offset-base),run.state==='primary');if(run.state!=='primary'){assert.ok(!originalCoverage.has(offset));originalCoverage.add(offset);}}}
   }
   for(const row of rec.semantic.rows){semanticRows++;assert.equal(row.source,text.slice(row.originalSpan.start,row.originalSpan.end));assert.ok(row.disposition);assert.ok(row.reviewRoutes.every(x=>routeIds.has(x)));validMatches(row.evidenceMatches,row.evidenceSearchScope==='original-header-span'?0:base,row.originalSpan);}
  }
  assert.equal(originalCoverage.size,s.primaryGapCharacters);assert.equal(semanticRows,s.semanticReviewOccurrences);
  // Build 62 context candidates and anomaly observations remain diagnostic-only.
  assert.equal(r.version,'10');const ctx=r.sourceContext;
  assert.deepEqual(ctx.continuationCounts,{'candidate-matched':3,'boundary-separated':2});
  const joined=ctx.joinedCoverage;assert.deepEqual(joined.summary,{eligibleJoins:3,compatibleJoins:3,recoveredUnknown:72,recoveredProvisional:0,additionalCharacters:72,conditionalPrimary:8128,conditionalUnknown:135,conditionalProvisional:102,eligible:8365});
  assert.deepEqual(joined.rows.map(x=>[x.previousRecord,x.record,x.additions.length,x.priorRoleDifferences.length]),[[13,24,0,0],[107,118,4,0],[139,152,68,0]]);
  assert.deepEqual(ctx.apparatusAnomalyCounts,{'unexpected-closer':1,'unclosed-guard':1});
  assert.deepEqual(ctx.continuations.map(c=>[c.record,c.status]),[[24,'candidate-matched'],[53,'boundary-separated'],[118,'candidate-matched'],[131,'boundary-separated'],[152,'candidate-matched']]);
  const recById=new Map(r.records.map(rec=>[rec.record,rec]));
  for(const c of ctx.continuations){assert.ok(c.crossesPage);assert.equal(recById.get(c.record).association,'inherited');assert.equal(recById.get(c.previousRecord).association,'explicit');
   assert.ok(c.skippedRecords.some(x=>x.kind==='page'));assert.ok(c.skippedRecords.some(x=>x.kind==='kopfleiste'));
   if(!c.candidate){assert.equal(c.status,'boundary-separated');continue;}
   const segments=c.candidate.segments;assert.equal(segments.length,2);assert.equal(segments[0].record,c.previousRecord);assert.equal(segments[1].record,c.record);
   assert.equal(segments[0].start,0);assert.equal(segments[0].end,segments[1].start);
   for(const segment of segments){const o=segment.original;assert.deepEqual(o.source,ingested.source.id);assert.equal(o.end-o.start,segment.end-segment.start);const rec=recById.get(segment.record);assert.ok(rec.span.start<=o.start&&o.end<=rec.span.end);}
   const virtual=segments.map(x=>text.slice(x.original.start,x.original.end)).join('');
   const mapped=c.candidate.fragments.flatMap(f=>f.spans).map(x=>text.slice(x.start,x.end)).join('');assert.equal(mapped,virtual);
   assert.ok(c.candidate.fragments.flatMap(f=>f.spans).every(x=>segments.some(y=>y.original.start<=x.start&&x.end<=y.original.end)));
  }
  const anomalyRows=r.records.flatMap(rec=>rec.sourceAnomalies.map(a=>({rec,a})));assert.deepEqual(anomalyRows.map(({rec,a})=>[rec.chapter,rec.verse,a.kind,text.slice(a.span.start,a.span.end)]),[['1','6','unexpected-closer',')'],['1','6','unclosed-guard','[']]);
  for(const {rec,a} of anomalyRows){assert.deepEqual(a.span.source,ingested.source.id);assert.ok(a.span.start>=rec.span.start&&a.span.end<=rec.span.end);}
  for(const rec of r.records)for(const g of rec.structural.gaps){assert.ok(g.sourceAnomalyIndices.every(i=>rec.sourceAnomalies[i]));assert.ok(g.continuationReviewRecords.every(i=>ctx.continuations.some(c=>c.record===i)));}
  // Build 63: original-only candidate coverage, no virtual edits in ordinary scores.
  const recon=r.sourceReconstruction;assert.deepEqual(recon.summary,{records:1,truncatedRecords:1,trials:190,candidates:54,candidateCounts:{complete:0,partial:54,ambiguous:0},maxUnknownPerRecordSum:26,unknownUnion:26,provisionalUnion:96});
  const rr=recon.reviews[0],rec=recById.get(rr.record);assert.equal(rec.verse,'6');assert.equal(rr.status,'truncated');assert.equal(rr.trials,190);assert.ok(rr.trials<=rr.limits.maxTrials);assert.equal(rr.candidates.length+Object.values(rr.rejected).reduce((a,b)=>a+b,0),rr.trials);
  assert.ok(rr.steps<=rr.limits.maxSteps);const unknownUnion=new Set(),provisionalUnion=new Set();
  const states=new Map(rec.structural.gaps.flatMap(g=>g.runs.flatMap(run=>chars(text.slice(rec.span.start+run.start,rec.span.start+run.end),rec.span.start+run.start).map(x=>[x.offset,run.state]))));
  for(const c of rr.candidates){
   assert.equal(c.status,'proposed');assert.equal(c.reviewStatus,'unreviewed');assert.equal(c.match,'partial');assert.ok(c.fragments.some(f=>f.status==='unmatched'));assert.ok(c.edits.length<=rr.limits.maxEdits);
   let cursor=rr.span.start,virtual='';
   for(const e of c.edits){const o=e.originalSpan;assert.deepEqual(o.source,ingested.source.id);assert.ok(o.start>=cursor&&o.end<=rr.span.end);assert.equal(e.original,text.slice(o.start,o.end));assert.ok(rec.sourceAnomalies.some(a=>a.span.start===e.anomalySpan.start&&a.span.end===e.anomalySpan.end));if(e.operation==='insert')assert.equal(o.start,o.end);virtual+=text.slice(cursor,o.start)+e.proposed;cursor=o.end;}
   virtual+=text.slice(cursor,rr.span.end);assert.equal(c.virtualText,virtual);
   for(const seg of c.segments){assert.equal(text.slice(seg.original.start,seg.original.end),virtual.slice(seg.start,seg.end));assert.deepEqual(seg.original.source,ingested.source.id);}
   const offsets=new Set(),counts={unknown:0,provisional:0};
   for(const run of c.coverage.runs){const points=chars(text.slice(run.start,run.end),run.start);assert.equal(points.length,run.characters);for(const x of points){assert.ok(!excluded(x.c));assert.ok(!offsets.has(x.offset));offsets.add(x.offset);assert.equal(states.get(x.offset),run.prior);assert.ok(c.segments.some(seg=>seg.original.start<=x.offset&&x.offset+x.c.length<=seg.original.end));assert.ok(c.edits.every(e=>e.originalSpan.start===e.originalSpan.end||x.offset<e.originalSpan.start||x.offset>=e.originalSpan.end));counts[run.prior]++;(run.prior==='unknown'?unknownUnion:provisionalUnion).add(x.offset);}}
   assert.equal(counts.unknown,c.coverage.unknown);assert.equal(counts.provisional,c.coverage.previousProvisional);assert.equal(c.coverage.roleConflicts,0);
  }
  assert.equal(unknownUnion.size,rr.coverage.unknownUnion);assert.equal(provisionalUnion.size,rr.coverage.provisionalUnion);assert.equal(Math.max(...rr.candidates.map(c=>c.coverage.unknown)),rr.coverage.maxUnknownInOneCandidate);
  // Build 64: every gap scalar in the searched record is accounted for, even
  // if no candidate observes it. Candidate support is not independent evidence.
  const consensus=rr.consensus;assert.equal(consensus.status,'incomplete-search-only');assert.equal(consensus.candidateCount,54);assert.equal(consensus.distinctVirtualTexts,54);
  const expected=(shared,partial,unsupported)=>({'shared':shared,'single-hypothesis':0,'partial-support':partial,'competing':0,'unsupported':unsupported});
  assert.deepEqual(consensus.counts,{unknown:{roleStatus:expected(0,26,23),scopeStatus:expected(0,20,29)},provisional:{roleStatus:expected(78,18,6),scopeStatus:expected(78,18,6)}});
  const candidateIds=new Set(rr.candidates.map(c=>c.id)),byCandidate=new Map(rr.candidates.map(c=>[c.id,c]));
  const observations=new Set();
  for(const row of consensus.observations){
   assert.ok(!observations.has(row.start));observations.add(row.start);assert.equal(states.get(row.start),row.prior);assert.equal(chars(text.slice(row.start,row.end)).length,1);assert.ok(!excluded(text.slice(row.start,row.end)));
   for(const [field,abstentions] of [['roles','roleAbstentions'],['scopes','scopeAbstentions']]){
    const ids=[...row[field].flatMap(a=>a.candidateIds),...row[abstentions]];assert.equal(ids.length,54);assert.deepEqual(new Set(ids),candidateIds);
    for(const a of row[field]){assert.equal(a.dependency,'whole-supporting-candidate-ledgers');for(const id of a.candidateIds){const c=byCandidate.get(id);assert.ok(c.coverage.runs.some(run=>run.start<=row.start&&run.end>=row.end&&run.role===a.role));for(const e of a.commonEdits)assert.ok(c.edits.some(x=>x.operation===e.operation&&x.originalSpan.start===e.originalSpan.start&&x.originalSpan.end===e.originalSpan.end&&x.original===e.original&&x.proposed===e.proposed));}
     if(field==='scopes'){const spans=[a.scope.token.span,...a.scope.ancestry.flatMap(n=>n.originalSpans)];assert.ok(spans.every(s=>s.start>=rr.span.start&&s.end<=rr.span.end&&s.source.localId===ingested.source.id.localId));assert.ok(a.scope.token.span.start<=row.start&&a.scope.token.span.end>=row.end);}
    }
   }
  }
  assert.equal(observations.size,[...states.values()].filter(s=>s!=='primary').length);
  const mainPath='test-input/maintext/gen.txt',main=ingestUtf8(read(mainPath),{id:{edition:profile.edition,kind:'source',localId:mainPath},role:'main-text',provenance:{origin:mainPath,rights:'restricted'},formatting:{status:'not-provided'}}).source;
  assert.equal(ctx.mainLexicalObservations.length,3);assert.equal(new Set(ctx.mainLexicalObservations.map(x=>x.span.start)).size,3);
  for(const row of ctx.mainLexicalObservations){assert.deepEqual(row.span.source,main.id);assert.ok(main.text.slice(row.span.start,row.span.end));assert.ok(row.records.every(id=>recById.has(id)));}

  // Build 65: all unresolved lemma targets, distinct from reading-local targets.
  const ar=r.alignmentReview;assert.equal(ar.records.length,37);
  assert.deepEqual(ar.summary,{"targets":94,"reviewKinds":{"implicit":28,"explicit":46,"deferred":20},"bounds":{"one-sided":37,"two-sided":29,"unavailable":28},"ordinalChecks":{"disagree":48,"unavailable":5,"not-requested":11,"agree":3},"windowOccurrences":{"relaxed-same-order":235,"single-scalar-difference":7,"relaxed-reordered":1},"targetsWithWindows":43,"deferredReasons":{"Cross-passage repeated anchor requires another verified passage selection":6,"Complex or independently scoped implicit reading":1,"No ordinary word endpoints":10,"No supported endpoint word and marker structure":2,"Only uniquely matched syntax is eligible":1}});
  const exact=(w,source,container)=>{assert.deepEqual(w.span.source,source.id);assert.ok(w.span.start>=container.start&&w.span.end<=container.end);assert.equal(w.text,source.text.slice(w.span.start,w.span.end));};
  for(const a of ar.records){const rec=recById.get(a.record);assert.equal(a.association,rec.association);assert.deepEqual(a.mainSpan.source,main.id);
   const rows=rec.semantic.rows.filter(x=>x.path.length===4&&x.path[2]==='lemma'&&x.field==='target');assert.equal(a.reviews.length,rows.length);
   assert.equal(new Set(a.reviews.map(x=>x.entry)).size,rows.length);
   for(const x of a.reviews){const prior=rows.find(y=>y.path[1]===x.entry);assert.ok(prior);assert.equal(x.priorState,prior.state);assert.equal(x.priorCandidateCount,prior.candidateCount);assert.equal(x.reason,prior.reason);assert.deepEqual([x.lemma.span.start,x.lemma.span.end],[prior.originalSpan.start,prior.originalSpan.end]);exact(x.lemma,ingested.source,rec.span);assert.equal(x.status,'unreviewed-candidates');
    for(const anchor of [x.bounds.previous,x.bounds.following].filter(Boolean)){exact(anchor.lemma,ingested.source,rec.span);exact(anchor.main,main,a.mainSpan);}
    for(const c of x.kind==='explicit'?x.checks:x.kind==='implicit'?[x]:[]){exact(c.query,ingested.source,rec.span);if(c.marker)exact(c.marker,ingested.source,rec.span);
     for(const l of c.comparisons??[]){if(l.status!=='complete')continue;for(const w of l.occurrences)exact(w,main,a.mainSpan);const at=c.ordinal==='last'?l.occurrences.length-1:typeof c.ordinal==='number'?c.ordinal-1:-1;assert.deepEqual(l.requestedOccurrence,l.occurrences[at]??null);}
     for(const w of c.windows.candidates){exact(w.main,main,a.mainSpan);for(const q of w.words){exact(q.apparatus,ingested.source,rec.span);exact(q.main,main,a.mainSpan);}}
    }
   }
  }
  // Build 66: counterfactual full-target projections remain outside the semantic model.
  const oa=r.ordinalAlignment;assert.equal(oa.records.length,37);
  assert.deepEqual(oa.summary,{"context":{"within":24,"not-constrained":7},"targets":31,"readingTargets":15});
  const validateTarget=(t,container)=>{for(const w of t.kind==='segments'?t.segments:[t.anchor])exact(w,main,container);};
  for(const a of oa.records){const arRecord=ar.records.find(x=>x.record===a.record),rec=recById.get(a.record);assert.equal(a.scope,arRecord.scope);
   for(const h of a.hypotheses){assert.equal(a.scope,'asserted-complete-passage');assert.equal(h.status,'unreviewed-hypothesis');const row=arRecord.reviews.find(x=>x.entry===h.entry);assert.ok(row);assert.equal(row.priorState,'unresolved');assert.deepEqual(row.lemma,h.lemma);exact(h.lemma,ingested.source,rec.span);validateTarget(h.target,arRecord.mainSpan);
    assert.ok(h.dependentMarkers.length>0);for(const w of h.dependentMarkers){exact(w,ingested.source,rec.span);assert.ok(row.checks.some(c=>c.ordinalStatus==='disagree'&&c.comparisons[0].occurrences.length===0&&c.marker?.text===w.text&&JSON.stringify(c.marker.span)===JSON.stringify(w.span)));}
    for(const rt of h.readingTargets){exact(rt.source,ingested.source,rec.span);validateTarget(rt.target,arRecord.mainSpan);}
   }
  }
  // Build 67: source-linked interval facts are distinct from semantic availability and group identity.
  const av=r.availabilityReview,config=json('profiles/drafts/genesis-availability.json');assert.equal(r.version,'10');assert.equal(av.configuration.sha256,hash(read('profiles/drafts/genesis-availability.json')));
  assert.deepEqual(av.summary,{"assertions":123,"subjects":42,"records":{"draft-observations":32,"passage-not-established":5},"extentOccurrences":1046,"distinctApplicableAssertions":54,"extentKinds":{"described-content":104,"original-text-missing":64,"supplemented-content":103,"missing-text":636,"fragmentary-content":36,"not-collated":96,"word-boundary":7},"withHeaderTerms":718,"withHeaderUniverse":710,"withExplicitNotation":46,"explicitNotationOccurrences":63,"distinctExplicitNotationSpans":48,"flags":{"header-candidate-vs-missing-text":467,"explicit-notation-vs-not-collated":1},"flaggedSubjects":17,"distinctFlaggedHeaderSubjectLinks":118,"flaggedGroupOnly":467,"missingTextWithUnavailableHeader":7,"headerDefinitionUses":{"header-present":444,"header-ungrouped":32,"header-versions":32,"header-end":6,"header-start":32,"header-fragmentary":35,"header-exclusion":7},"distinctHeaderTerms":147});
  const byExtent=new Map(av.assertions.map(x=>[x.id,x])),headerDefs=new Map(av.headerDefinitions.map(x=>[x.id,x]));assert.equal(byExtent.size,config.assertions.length);
  for(const [f,digest] of Object.entries(config.sourceSnapshots))assert.equal(hash(read('reference-data/sources/genesis/'+f)),digest);
  for(const x of av.assertions){const loc=json('reference-data/sources/genesis/'+x.source.file).records.find(v=>v.id===x.source.recordId);assert.equal(loc.notation,x.catalogueSiglum);assert.ok(loc.source.paragraphIds.includes(x.source.paragraphId));assert.deepEqual(x.sourceLink,loc.source);const doc=json('reference-data/sources/genesis/introduction-1.json'),p=doc.paragraphs.find(v=>v.id===x.source.paragraphId);assert.ok(p.text.slice(x.source.start,x.source.end));assert.equal(x.sourceDocument.sha256,doc.sha256);}
  for(const row of av.records){const rec=recById.get(row.record);assert.equal(row.association,rec.association);if(rec.association!=='explicit'){assert.equal(row.status,'passage-not-established');assert.deepEqual(row.observations,[]);continue;}
   for(const o of row.observations){const f=byExtent.get(o.assertionId);assert.equal(o.kind,f.kind);assert.equal(o.siglum,f.siglum);const cmp=(b)=>Number(rec.chapter)-b.chapter||Number(rec.verse)-b.verse;assert.ok(!f.from||cmp(f.from)>0||cmp(f.from)===0&&f.from.inclusive);assert.ok(!f.through||cmp(f.through)<0||cmp(f.through)===0&&f.through.inclusive);
    for(const t of o.header){assert.deepEqual(t.span.source,ingested.source.id);assert.equal(text.slice(t.span.start,t.span.end),t.raw);assert.ok(t.span.end<=rec.span.start);}
    for(const a of o.attestations){assert.deepEqual(a.siglumSpan.source,ingested.source.id);assert.equal(text.slice(a.siglumSpan.start,a.siglumSpan.end),o.siglum);assert.ok(a.span.start>=rec.span.start&&a.span.end<=rec.span.end);}
    if(o.reviewFlags.includes('explicit-notation-vs-not-collated')){assert.deepEqual(o.reviewFlags,['explicit-notation-vs-not-collated']);assert.equal(o.kind,'not-collated');assert.equal(o.siglum,'666');assert.equal(row.record,137);assert.ok(o.attestations.length);}
    else if(o.reviewFlags.length){assert.equal(o.kind,'missing-text');assert.ok(o.header.every(t=>t.basis==='group-member-candidate'));assert.ok(o.headerUniverse.some(t=>t.availability==='available'&&t.state==='unresolved'));}
    if(o.kind==='missing-text'&&o.headerUniverse.some(t=>t.availability==='unavailable')){assert.equal(o.siglum,'246');assert.ok(o.header.some(t=>t.notation==='excluded'&&t.raw==='246'));}
   }
   for(const d of row.headerDefinitions){const def=headerDefs.get(d.id);assert.equal(d.notation,def.notation);assert.equal(text.slice(d.span.start,d.span.end),d.raw);if(def.raw)assert.equal(def.raw,d.raw);}
  }
  // Typography distinguishes 1:31 from 13:1 and 11:8 from 1:18; no false lacunae at Gen 1:18.
  assert.equal(av.assertions.find(x=>x.siglum==='56'&&x.kind==='missing-text').from.chapter,11);
  for(const sig of ['370','426'])assert.deepEqual(av.assertions.find(x=>x.siglum===sig&&x.kind==='missing-text').through,{chapter:1,verse:31,inclusive:false});
  assert.ok(!av.records.some(row=>row.observations.some(o=>o.siglum==='56'&&o.kind==='missing-text')));
  // Build 68: every existing universe member belongs to exactly one review bucket.
  const reconciliation=r.availabilityReconciliation;
  assert.deepEqual(reconciliation.summary,{records:{'draft-conditional-projection':32,'passage-not-established':5},projectedCandidates:32,projectedMembers:2678,dispositions:{'not-established':2204,'conditionally-ineligible':467,'header-unavailable':7},distinctConditionalSubjects:16,distinctConditionalGroupHeaderLinks:118,groupApplicability:{applicable:291,outside:416},opaqueTerms:88,remainders:1,remainderBlockers:{'draft-availability-not-authoritative':1,'header-incomplete':1,'header-universe-unresolved':1,'unexpanded-header-terms':1,'complete-unit-scope-not-established':1,'remainder-policy-not-reviewed':1,'exclusive-substitution-scope-not-established':1}});
  for(const row of reconciliation.records){
   assert.equal(row.complete,false);const extent=av.records.find(x=>x.record===row.record);
   if(row.status==='passage-not-established'){assert.deepEqual(row.candidates,[]);continue;}
   for(const t of row.headerTerms){assert.equal(text.slice(t.span.start,t.span.end),t.raw);assert.deepEqual(t.span.source,ingested.source.id);}
   for(const c of row.candidates){
    assert.equal(c.complete,false);assert.equal(c.headerState,'unresolved');
    assert.deepEqual([...c.remainingReviewMemberIndices,...c.conditionalExclusionIndices,...c.headerUnavailableIndices].sort((a,b)=>a-b),c.members.map((_,i)=>i));
    for(const [i,m] of c.members.entries()){
     for(const link of m.headerTerms){const t=row.headerTerms[link.term];assert.ok(t.membershipCandidates[link.membershipCandidate]);}
     for(const id of m.extentAssertions){assert.ok(extent.observations.some(o=>o.assertionId===id));assert.deepEqual(byExtent.get(id).witness,m.member.witness);assert.equal(byExtent.get(id).qualification,m.member.qualification);}
     if(m.disposition==='conditionally-ineligible'){assert.ok(c.conditionalExclusionIndices.includes(i));assert.equal(m.member.availability,'available');assert.ok(m.negativeAssertions.length);assert.ok(m.negativeAssertions.every(id=>byExtent.get(id).kind==='missing-text'));assert.ok(m.extentIdentityScopes.every(x=>x.applicability==='unknown'));assert.deepEqual(m.explicitMentions,[]);assert.deepEqual(m.competingAssertions,[]);}
     if(m.disposition==='header-unavailable'){assert.equal(m.member.availability,'unavailable');assert.equal(m.member.witness.id.localId,'246');}
    }
   }
   for(const rem of row.remainders){assert.equal(text.slice(rem.span.start,rem.span.end),'rell');assert.equal(rem.ordinaryState,'unresolved');assert.ok(rem.blockers.includes('draft-availability-not-authoritative'));}
  }
  const audit=r.coverageAudit;
  assert.equal(audit.version,'1');assert.equal(audit.strict.gaps.length,7);
  assert.deepEqual(audit.strict.partitions.map(p=>[p.action,p.fragments,p.unknown,p.provisional]),[
   ['verify-source-and-reconstruction',1,49,102],['review-notation-and-grammar',3,86,0],['verify-continuation',3,72,0]]);
  const auditKeys=new Set();for(const g of audit.strict.gaps){const original=r.records.find(x=>x.record===g.record).structural.gaps[g.gap];assert.deepEqual(g.span,original.originalSpan);assert.equal(g.characters,original.primaryGapCharacters);const k=JSON.stringify([g.record,g.gap]);assert.ok(!auditKeys.has(k));auditKeys.add(k);}
  const semanticKeys=new Set();for(const group of audit.semantic.queue)for(const link of group.rows){const original=r.records.find(x=>x.record===link.record).semantic.rows[link.row];assert.equal(original.field,group.field);assert.equal(original.disposition,group.disposition);assert.deepEqual(original.originalSpan,link.span);const k=JSON.stringify([link.record,link.row]);assert.ok(!semanticKeys.has(k));semanticKeys.add(k);}
  assert.equal(semanticKeys.size,s.semanticReviewOccurrences);
  assert.deepEqual(audit.evidence.summary,{"records":746,"ordinaryUsed":86,"reviewUsed":39,"usedInEither":120,"usedInBoth":5,"dispositions":{"observed-use":120,"no-observed-use-or-label-match":517,"unobserved-gap-label-lead":30,"unobserved-context-label-lead":79}});
  assert.equal(audit.evidence.inventory.length,catalogue.size);for(const row of audit.evidence.inventory)assert.ok(catalogue.has(JSON.stringify([row.file,row.recordId])));
  assert.deepEqual([audit.scope.selectedRecords,audit.scope.outsideRecords,audit.scope.outsideEligibleCharacters,audit.scope.apparatusII],[37,136,6945,5256]);
  assert.deepEqual(audit.verificationQueue.map(q=>q.count),[31,3,1,16,30,1]);
  const docs='reference-data/sources/genesis/';for(const [file,digest] of Object.entries(r.configuration.evidenceFileHashes))assert.equal(hash(read(docs+file)),digest);
  assert.equal(r.catalogInventory.reduce((n,c)=>n+c.records.length,0),746);
  assert.equal(s.outsideCohort['App II outside-selected-App-I-cohort'].eligibleCharacters,5256);
  assert.notEqual(run('../gen.json').status,0);assert.notEqual(run('gen.json').status,0);
 }finally{for(const name of names)for(const ext of ['.json','.md'])rmSync(new URL(dir+name.replace('.json',ext),root),{force:true});}
});
