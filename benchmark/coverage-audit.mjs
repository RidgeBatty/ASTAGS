// Development-only consolidation of freshly generated diagnostics. No parser feedback.
import assert from 'node:assert/strict';
const key=x=>JSON.stringify([x.file,x.recordId]);
const sum=(xs,f)=>xs.reduce((n,x)=>n+f(x),0);
const overlap=(a,b)=>a.start<b.end&&b.start<a.end;
const rank=(a,b)=>b.characters-a.characters||a.record-b.record||a.span.start-b.span.start;

export function coverageAudit(report){
 const {summary:s,records,sourceContext:context,sourceReconstruction:repair,ordinalAlignment:ordinal,availabilityReview:extent,availabilityReconciliation:availability}=report;
 const joins=new Map(context.continuations.map(c=>[c.record,c]));
 const repairs=new Map(repair.reviews.map(r=>[r.record,r]));
 const gaps=records.flatMap(r=>r.structural.gaps.map((g,index)=>{
  const linked=g.continuationReviewRecords.map(id=>{assert.ok(joins.has(id));return joins.get(id);});
  const rec=repairs.get(r.record);
  const observations=(rec?.consensus.observations??[]).filter(o=>overlap(o,g.originalSpan));
  // One first-action assignment per fragment, not a diagnosis of every character.
  const action=g.sourceAnomalyIndices.length||observations.length?'verify-source-and-reconstruction':linked.some(c=>c.status==='candidate-matched')?'verify-continuation':linked.some(c=>c.status==='candidate-unmatched')?'investigate-continuation-and-grammar':g.status==='matched'?'review-role-projection':g.status==='unmatched'?'review-notation-and-grammar':'review-competing-or-unclassified-structure';
  const evidence=[...new Map(g.evidenceMatches.filter(m=>m.overlapsGap).flatMap(m=>m.records).map(e=>[key(e),e])).values()];
  return {record:r.record,chapter:r.chapter,verse:r.verse,association:r.association,gap:index,span:g.originalSpan,characters:g.primaryGapCharacters,unknown:g.unknownCharacters,provisional:g.provisionalCharacters,action,classes:g.classes,reviewRoutes:g.reviewRoutes,sourceAnomalyIndices:g.sourceAnomalyIndices,continuations:linked.map(c=>({record:c.record,status:c.status})),reconstruction:rec?{record:rec.record,status:rec.status,overlappingObservationCount:observations.length}:null,evidence};
 })).sort(rank);
 const partitions=Object.entries(Object.groupBy(gaps,g=>g.action)).map(([action,rows])=>({action,fragments:rows.length,characters:sum(rows,r=>r.characters),unknown:sum(rows,r=>r.unknown),provisional:sum(rows,r=>r.provisional)})).sort((a,b)=>b.characters-a.characters||a.action.localeCompare(b.action));
 assert.equal(sum(gaps,g=>g.characters),s.primaryGapCharacters);assert.equal(sum(gaps,g=>g.unknown),s.unknown);assert.equal(sum(gaps,g=>g.provisional),s.provisional);
 const semanticRows=records.flatMap(r=>r.semantic.rows.map((x,row)=>({record:r.record,row,field:x.field,disposition:x.disposition,span:x.originalSpan})));
 const semanticQueue=Object.entries(Object.groupBy(semanticRows,x=>JSON.stringify([x.disposition,x.field]))).map(([k,rows])=>{const [disposition,field]=JSON.parse(k);return {disposition,field,occurrences:rows.length,rows:rows.map(({record,row,span})=>({record,row,span}))};}).sort((a,b)=>b.occurrences-a.occurrences||a.disposition.localeCompare(b.disposition)||a.field.localeCompare(b.field));
 assert.equal(sum(semanticQueue,x=>x.occurrences),s.semanticReviewOccurrences);
 const assertions=new Map(extent.assertions.map(a=>[a.id,a.source])),headers=new Map(extent.headerDefinitions.map(a=>[a.id,a.source]));
 const reviewUses=new Map();const mark=(ref,channel)=>{assert.ok(ref);const k=key(ref),u=reviewUses.get(k)??{};u[channel]=(u[channel]??0)+1;reviewUses.set(k,u);};
 for(const r of extent.records){for(const o of r.observations)mark(assertions.get(o.assertionId),'extent');for(const h of r.headerDefinitions??[])mark(headers.get(h.id),'header');}
 const inventory=report.catalogInventory.flatMap(c=>c.records.map(r=>{const ordinary=sum(Object.values(r.actualUses),x=>x),review=reviewUses.get(key(r))??{};const observed=ordinary>0||Object.keys(review).length>0;return {file:r.file,recordId:r.recordId,labels:r.labels,source:r.source,ordinaryUses:ordinary,reviewUses:review,bindingCount:r.bindings.length,exactLabelMatches:r.exactLabelMatches,disposition:observed?'observed-use':r.exactLabelMatches.structuralOverlap?'unobserved-gap-label-lead':r.exactLabelMatches.semantic||r.exactLabelMatches.structural?'unobserved-context-label-lead':'no-observed-use-or-label-match'};}));
 assert.equal(inventory.length,s.evidence.records);for(const k of reviewUses.keys())assert.ok(inventory.some(r=>key(r)===k));
 const evidenceSummary={records:inventory.length,ordinaryUsed:inventory.filter(r=>r.ordinaryUses).length,reviewUsed:inventory.filter(r=>Object.keys(r.reviewUses).length).length,usedInEither:inventory.filter(r=>r.disposition==='observed-use').length,usedInBoth:inventory.filter(r=>r.ordinaryUses&&Object.keys(r.reviewUses).length).length,dispositions:Object.fromEntries(Object.entries(Object.groupBy(inventory,r=>r.disposition)).map(([k,v])=>[k,v.length]))};
 const outside=Object.entries(s.outsideCohort).map(([scope,v])=>({scope,...v}));
 assert.equal(sum(outside,x=>x.records),report.outsideCohort.length);assert.equal(sum(outside,x=>x.eligibleCharacters),sum(report.outsideCohort,x=>x.eligibleCharacters));
 const verificationQueue=[
 {id:'ordinal-convention',decision:'Verify the single-word exact-absent counting convention against the printed edition; do not activate on pattern alone.',unit:'complete conditional lemma targets',count:ordinal.summary.targets,relatedReadingTargets:ordinal.summary.readingTargets,records:ordinal.records.filter(r=>r.hypotheses.length).map(r=>r.record)},
 {id:'continuation-association',decision:'Check page/record continuity and passage association before adopting a joined parse.',unit:'matched continuation probes',count:context.continuationCounts['candidate-matched']??0,records:context.continuations.filter(c=>c.status==='candidate-matched').map(c=>c.record)},
 {id:'source-reconstruction',decision:'Compare original scan or print; retain competing edits and abstentions, especially after truncated searches.',unit:'records with reconstruction probes',count:repair.reviews.length,records:repair.reviews.map(r=>r.record)},
 {id:'availability-identity-and-extent',decision:'Review exact identities, interval boundaries, qualification and header applicability before selecting any availability set.',unit:'distinct conditional witness subjects',count:availability.summary.distinctConditionalSubjects,memberOccurrences:availability.summary.dispositions['conditionally-ineligible']??0,records:availability.records.filter(r=>r.candidates.some(c=>c.members.some(m=>m.disposition==='conditionally-ineligible'))).map(r=>r.record)},
 {id:'gap-evidence',decision:'Inspect exact label leads in their grammatical context; unobserved use does not mean evidence is absent or unused elsewhere.',unit:'catalogue records with gap-label leads and no observed use',count:evidenceSummary.dispositions['unobserved-gap-label-lead']??0},
 {id:'remainder',decision:'Review all remainder blockers, including universe completeness and substitution scope; do not compute a complement.',unit:'remainder occurrences',count:availability.summary.remainders},
 ];
 return {version:'1',status:'engineering review priorities; no adjudication',strict:{eligible:s.eligible,primary:s.primary,unknown:s.unknown,provisional:s.provisional,partitions,gaps},semantic:{occurrences:semanticRows.length,queue:semanticQueue},evidence:{summary:evidenceSummary,inventory},verificationQueue,scope:{selectedRecords:records.length,selectedEligibleCharacters:s.eligible,outsideRecords:report.outsideCohort.length,outsideEligibleCharacters:sum(outside,x=>x.eligibleCharacters),outside,apparatusII:outside.filter(x=>x.scope.startsWith('App II')).reduce((n,x)=>n+x.eligibleCharacters,0)},cautions:['First-action partitions assign whole fragments, not proven root causes or promised coverage gains. Other linked review leads remain visible.','Counts across semantic fields, conditional targets, witness subjects, catalogue records and source characters use different denominators; do not add them.','Observed catalogue use covers ordinary evidence bindings and extent/header review only, not indirect reference dataset derivation or prose consulted by humans. No observed use is not proof of unused knowledge.','Outside-cohort counts are indexed content characters under the same exclusion rule, not measured untagged characters or semantic coverage.']};
}

export function renderCoverageAudit(a){
 const lines=['','## Consolidated coverage audit','',`Strict gaps: ${a.strict.unknown} unknown + ${a.strict.provisional} provisional characters. First-action assignments (whole fragments, not proven causes):`,'','| First action | Fragments | Unknown | Provisional | Total |','|---|---:|---:|---:|---:|'];
 for(const p of a.strict.partitions)lines.push(`| ${p.action} | ${p.fragments} | ${p.unknown} | ${p.provisional} | ${p.characters} |`);
 lines.push('','### Ranked structural review queue','','| Record / passage | Original UTF-16 span | First action | Gap characters |','|---|---|---|---:|');
 for(const g of a.strict.gaps)lines.push(`| ${g.record} / ${g.chapter}:${g.verse} | ${g.span.start}–${g.span.end} | ${g.action} | ${g.characters} |`);
 const e=a.evidence.summary;lines.push('','### Evidence utilization across measured channels','',`${e.ordinaryUsed} ordinary, ${e.reviewUsed} extent/header review, ${e.usedInBoth} overlapping, ${e.usedInEither} distinct catalogue records observed in either channel of ${e.records}.`,'','| Disposition | Records |','|---|---:|');
 for(const [k,v] of Object.entries(e.dispositions))lines.push(`| ${k} | ${v} |`);
 lines.push('','### Scholarly verification priorities','','| Decision | Count | Unit |','|---|---:|---|');for(const q of a.verificationQueue)lines.push(`| ${q.decision} | ${q.count} | ${q.unit} |`);
 lines.push('','### Outside the benchmark','','| Scope | Indexed records | Eligible characters |','|---|---:|---:|');for(const x of a.scope.outside)lines.push(`| ${x.scope} | ${x.records} | ${x.eligibleCharacters} |`);
 lines.push('','The JSON audit also groups every unresolved semantic observation by disposition and field, with record/row coordinates and catalogue links.','',...a.cautions.map(x=>`- ${x}`),'');return lines.join('\n');
}
