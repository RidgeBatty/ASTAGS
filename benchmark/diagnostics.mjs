// Local, private development report. No input data or generated report is part of a release overlay.
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {bindStructuralRoles,ingestUtf8,indexDocument,selectPassage,tokenize,sourceText,reconstructSource,runSemanticWorkbench,ENGINE_VERSION,DEFAULT_PARSE_LIMITS,loadEvidenceManifest,loadEditionEvidence,createEvidenceRegistry,bindEditionEvidence,inspectApparatusAnomalies,inspectContinuation,CONTEXT_LIMITS,makeSpan,inspectReconstruction,RECONSTRUCTION_LIMITS,inspectAlignment,inspectOrdinalAlignment,bindAvailabilityEvidence,inspectAvailability,inspectAvailabilityReconciliation,ALIGNMENT_REVIEW_LIMITS,readSemanticRules,validateSyntaxProfile} from '../dist/core/index.js';
import {chars,excluded} from './metrics.mjs';
import {structuralGaps,createEvidenceSearch,semanticObservations,createReviewRoutes,renderDiagnosticSummary,evidenceDisposition} from './diagnostic-metrics.mjs';
import {coverageAudit,renderCoverageAudit} from './coverage-audit.mjs';
import {reconstructionObservations} from './reconstruction-metrics.mjs';
import {continuationCoverage} from './continuation-metrics.mjs';
const root=new URL('../',import.meta.url),read=p=>readFileSync(new URL(p,root)),json=p=>JSON.parse(read(p));
const hash=b=>createHash('sha256').update(b).digest('hex');
const args=process.argv.slice(2);let out='gen-diagnostics.json';
if(args.length){if(args.length!==2||args[0]!=='--out'||!/^gen-diagnostics(?:-[a-zA-Z0-9_-]+)?\.json$/.test(args[1]))throw Error('Usage: node benchmark/diagnostics.mjs [--out gen-diagnostics-NAME.json] (under benchmark-results/)');out=args[1];}
const profilePath='profiles/drafts/genesis.json',refsPath='profiles/drafts/genesis-references.json',rolePath='benchmark/genesis-roles.json';
const profile=json(profilePath),refs=json(refsPath),roleMap=json(rolePath),cfg=json('benchmark/manifest.json').gen;
const structuralRolePath='profiles/drafts/genesis-structural-roles.json',structuralRoles=bindStructuralRoles(json(structuralRolePath),profile);
for(const rule of Object.keys(roleMap))if(!profile.grammar.rules.some(r=>r.name===rule))throw Error(`Unknown role-map rule: ${rule}`);
const validated=validateSyntaxProfile(profile);assert.equal(validated.status,'complete');
const alignmentRules=readSemanticRules(validated.profile.semantics,validated.profile);assert.ok(alignmentRules);
const dir='reference-data/sources/genesis/',manifest=read(dir+'manifest.json').toString('utf8');
const decl=loadEvidenceManifest(manifest,profile.evidenceBindings.sourceEditionId);
const files=Object.fromEntries([...decl.sourceDocuments,...decl.evidenceFiles].map(d=>[d.file,read(dir+d.file).toString('utf8')]));
const registry=createEvidenceRegistry(loadEditionEvidence({manifest,files},decl.edition.id));
const bindings=bindEditionEvidence(profile,[refs],registry);assert.ok(bindings,'Evidence bindings required');
const availabilityPath='profiles/drafts/genesis-availability.json',availabilityConfig=json(availabilityPath);
for(const [file,digest] of Object.entries(availabilityConfig.sourceSnapshots))assert.equal(hash(files[file]),digest,`Changed availability source snapshot: ${file}`);
const availabilityData=bindAvailabilityEvidence(availabilityConfig,refs,registry,Object.fromEntries(Object.entries(files).map(([p,v])=>[p,hash(v)]))),availabilityReviews=[],reconciliationReviews=[];
const routesPath='benchmark/genesis-diagnostic-routes.json',routesConfig=json(routesPath),reviewRoutes=createReviewRoutes(routesConfig,registry);
const search=createEvidenceSearch(registry,profile,refs),inputs={};
function doc(p,role){const bytes=read(p);inputs[p]=hash(bytes);if(inputs[p]!==cfg.hashes[p])throw Error(`Changed private input ${p}`);const r=ingestUtf8(bytes,{id:{edition:profile.edition,kind:'source',localId:p},role,provenance:{origin:p,rights:'restricted'},formatting:{status:'not-provided'}});if(r.status!=='complete')throw Error(`Invalid source: ${p}`);return r.source;}
const m=indexDocument(doc('test-input/maintext/gen.txt','main-text'),profile),a=indexDocument(doc('test-input/apparatus/gen.txt','apparatus'),profile);
const headerTokens=tokenize(a.source,profile).tokens;
const recordParses=new Map(),mainLexical=new Map(),continuations=[],anomalyCounts={},reconstructionReviews=[],alignmentReviews=[],ordinalReviews=[];
const cohort=[],records=[],outside=[],totals={eligible:0,primary:0,provisional:0,unknown:0},semanticCounts={},semanticScopeCounts={},classCounts={},semanticDispositions={},actualUses=new Map(),matchedRecords=new Map();
const add=(o,k,n=1)=>o[k]=(o[k]??0)+n;
const spanOnDocument=(span,excerpt)=>{if(!span)return null;if(span.source.localId===excerpt.id.localId)return {start:excerpt.parentSpan.start+span.start,end:excerpt.parentSpan.start+span.end};if(span.source.localId===a.source.id.localId)return {start:span.start,end:span.end};throw Error('Unexpected apparatus source span');};
const markMatches=(matches,kind)=>{for(const match of matches)for(const r of match.records){const k=r.recordId;if(!matchedRecords.has(k))matchedRecords.set(k,{structural:0,semantic:0,structuralOverlap:0});matchedRecords.get(k)[kind]++;if(kind==='structural'&&match.overlapsGap)matchedRecords.get(k).structuralOverlap++;}};
for(const [id,r] of a.records.entries()){
 let reason,s;
 if(r.section!==1||!['passage','continuation'].includes(r.kind))reason='outside-selected-App-I-cohort';
 else if(!r.chapter||!r.verse||r.throughVerse)reason='not-selectable-single-verse';
 else try{s=selectPassage(m,a,id);}catch(e){reason=e.message;}
 if(reason){outside.push({record:id,kind:r.kind,section:r.section??null,span:r.content,reason,eligibleCharacters:chars(sourceText(a.source,r.content)).filter(x=>!excluded(x.c)).length});continue;}
 const {mainText,apparatus}=s,parseAt=r.association==='explicit'?{edition:profile.edition,work:a.work,chapter:r.chapter,verse:r.verse}:undefined,scope=parseAt?'complete-passage':undefined;
 const header=parseAt&&r.kopfleiste?{span:r.kopfleiste,text:sourceText(a.source,r.kopfleiste)}:undefined;
 // Same record and passage scope as the existing benchmarks, but with the actual private source bindings enabled.
 const run=runSemanticWorkbench(mainText,apparatus,profile,[refs],parseAt,undefined,1,scope,header,undefined,bindings),parse=run.syntax.apparatus;
 if(run.semantics.status==='failed'||run.semantics.status==='not-configured'||parse.fragments.some(f=>f.status==='incomplete'))throw Error(`Failed/truncated diagnostic run at ${id}`);
 assert.equal(reconstructSource(apparatus,parse.tokens),apparatus.text);assert.equal(reconstructSource(mainText,run.syntax.mainTokens.tokens),mainText.text);
 assert.equal(parse.fragments.map(f=>apparatus.text.slice(f.span.start,f.span.end)).join(''),apparatus.text);
 availabilityReviews.push({record:id,association:r.association,...inspectAvailability(run,availabilityData,refs)});
 reconciliationReviews.push({record:id,association:r.association,...inspectAvailabilityReconciliation(run,availabilityData,refs,alignmentRules)});
 const alignment=inspectAlignment(run,alignmentRules);alignmentReviews.push({record:id,association:r.association,mainSpan:mainText.parentSpan,...alignment});
 const ordinal=inspectOrdinalAlignment(run,alignmentRules);
 const hypotheses=ordinal.hypotheses.map(h=>{
  const b=alignment.reviews.find(x=>x.entry===h.entry)?.bounds;assert.ok(b);
  const start=(h.target.kind==='segments'?h.target.segments[0].span:h.target.anchor.span).start;
  const context=b.status==='unavailable'||b.status==='conflicting'?'not-constrained':(b.previous&&start<b.previous.main.span.start||b.following&&start>b.following.main.span.start)?'outside':'within';
  return {...h,context};
 });ordinalReviews.push({record:id,...ordinal,hypotheses});
 const structural=structuralGaps(parse,roleMap,structuralRoles),semantic=semanticObservations(run.semantics,header?.span);
 const original=(span,excerpt,document)=>makeSpan(document,excerpt.parentSpan.start+span.start,excerpt.parentSpan.start+span.end);
 const sourceAnomalies=inspectApparatusAnomalies(parse,profile).map(d=>({...d,span:original(d.span,apparatus,a.source),...(d.relatedSpan?{relatedSpan:original(d.relatedSpan,apparatus,a.source)}:{})}));
 for(const row of sourceAnomalies)add(anomalyCounts,row.kind);
 if(sourceAnomalies.some(d=>['unclosed-guard','unexpected-closer','conflicting-closer'].includes(d.kind))){
  const review=reconstructionObservations(inspectReconstruction(apparatus,profile),parse,roleMap,structuralRoles);
  reconstructionReviews.push({record:id,span:apparatus.parentSpan,...review});
 }
 // The apparatus grammar is not a main-text grammar. Only lexical review leads are
 // recorded here; repeated main-text selections share one original observation.
 for(const d of run.syntax.mainTokens.diagnostics)if(d.code==='LEX_UNKNOWN'&&d.span){
  const span=original(d.span,mainText,m.source),key=JSON.stringify([span.start,span.end]);
  if(!mainLexical.has(key))mainLexical.set(key,{kind:'unrecognized-character',span,records:[]});
  mainLexical.get(key).records.push(id);
 }
 recordParses.set(id,parse);
 if(r.kind==='continuation')continuations.push(inspectContinuation(a,id,profile));
 for(const [k,n] of Object.entries(structural.summary))totals[k]+=n;
 for(const [k,n] of Object.entries(semantic.counts))add(semanticCounts,k,n);
 for(const [k,n] of Object.entries(semantic.scopeCounts))add(semanticScopeCounts,k,n);
 for(const gap of structural.gaps){
  gap.originalSpan=spanOnDocument(gap.span,apparatus);gap.source=apparatus.text.slice(gap.span.start,gap.span.end);
  if(r.association==='inherited')gap.classes.push('continuation-context-review');
  const missing=gap.runs.filter(x=>x.state!=='primary');
  gap.evidenceMatches=search.find(apparatus.text,parse.tokens,gap.span,missing);markMatches(gap.evidenceMatches,'structural');
  gap.evidenceDisposition=evidenceDisposition(gap.evidenceMatches.filter(x=>x.overlapsGap))+'-in-gap';
  gap.reviewRoutes=reviewRoutes({matches:gap.evidenceMatches,classes:gap.classes});
  for(const c of gap.classes){const n=classCounts[c]??={fragments:0,primaryGapCharacters:0};n.fragments++;n.primaryGapCharacters+=gap.primaryGapCharacters;}
 }
 for(const row of semantic.rows){
  row.originalSpan=spanOnDocument(row.span,apparatus);row.source=a.source.text.slice(row.originalSpan.start,row.originalSpan.end);
  const inHeader=row.span.source.localId===a.source.id.localId;
  row.evidenceMatches=inHeader?search.find(a.source.text,headerTokens,row.span):search.find(apparatus.text,parse.tokens,row.span);
  row.evidenceSearchScope=inHeader?'original-header-span':'owning-apparatus-span';
  row.evidenceDisposition=evidenceDisposition(row.evidenceMatches);
  row.identityDataReview=['witness','author','memberIdentity','authorScope'].includes(row.field)&&row.candidateCount===0?'no-projected-identity-candidate':null;
  row.reviewRoutes=reviewRoutes({matches:row.evidenceMatches,field:row.field,header:inHeader});
  markMatches(row.evidenceMatches,'semantic');add(semanticDispositions,row.disposition);
 }
 for(const use of semantic.uses){use.originalSpan=spanOnDocument(use.span,apparatus);const counts=actualUses.get(use.recordId)??{};add(counts,use.kind);actualUses.set(use.recordId,counts);}
 cohort.push({id,start:r.content.start,end:r.content.end,chapter:r.chapter,verse:r.verse,association:r.association});
 records.push({record:id,chapter:r.chapter,verse:r.verse,page:r.page??null,association:r.association,span:apparatus.parentSpan,continuationAnchor:r.continuationAnchor??null,structural,semantic,sourceAnomalies});
}
// Link review leads to existing gaps by original offsets; neither candidate joins
// nor anomaly observations participate in structural or semantic scoring.
const overlaps=(x,y)=>x.start<y.end&&y.start<x.end;
for(const r of records)for(const g of r.structural.gaps){
 g.sourceAnomalyIndices=r.sourceAnomalies.flatMap((d,i)=>overlaps(d.span,g.originalSpan)||d.relatedSpan&&overlaps(d.relatedSpan,g.originalSpan)?[i]:[]);
 g.continuationReviewRecords=continuations.filter(c=>[c.left,c.right].some(f=>f?.spans.some(s=>overlaps(s,g.originalSpan)))).map(c=>c.record);
}
const contextCounts={};for(const c of continuations)add(contextCounts,c.status);
const recordCohortHash=hash(JSON.stringify(cohort));assert.equal(recordCohortHash,cfg.recordCohortHash,'Benchmark record cohort changed');
const catalogInventory=search.catalogs.map(c=>{
 const records=c.records.map(r=>({...r,actualUses:actualUses.get(r.recordId)??{},exactLabelMatches:matchedRecords.get(r.recordId)??{structural:0,semantic:0,structuralOverlap:0}}));
 return {file:c.file,counts:{records:records.length,unbound:records.filter(r=>!r.bindings.length).length,supportOnly:records.filter(r=>r.bindings.length&&!r.bindings.some(b=>b.disposition!=='support-only')).length,consumptionConfigured:records.filter(r=>r.bindings.some(b=>b.disposition!=='support-only')).length,actuallyUsed:records.filter(r=>Object.keys(r.actualUses).length).length},records};
});
const allGaps=records.flatMap(r=>r.structural.gaps),allSemantic=records.flatMap(r=>r.semantic.rows),outsideCounts={};
for(const r of outside){const k=['passage','continuation'].includes(r.kind)?`App ${r.section===2?'II':'I'} ${r.reason}`:r.kind;const n=outsideCounts[k]??={records:0,eligibleCharacters:0};n.records++;n.eligibleCharacters+=r.eligibleCharacters;}
assert.equal(records.length+outside.length,a.records.length,'Document index accounting failed');
const alignmentRows=alignmentReviews.flatMap(r=>r.reviews),alignmentCounts={},alignmentBounds={},alignmentOrdinalCounts={},alignmentWindowCounts={},alignmentDeferred={};
let alignmentWithWindows=0;
for(const r of alignmentRows){
 add(alignmentCounts,r.kind);add(alignmentBounds,r.bounds.status);
 if(r.kind==='deferred'){add(alignmentDeferred,r.deferredReason);continue;}
 const checks=r.kind==='explicit'?r.checks:[r];
 if(checks.some(c=>c.windows.candidates.length))alignmentWithWindows++;
 for(const c of checks){if(c.ordinalStatus)add(alignmentOrdinalCounts,c.ordinalStatus);for(const w of c.windows.candidates)add(alignmentWindowCounts,w.kind);}
}
const ordinalContextCounts={};for(const r of ordinalReviews)for(const h of r.hypotheses)add(ordinalContextCounts,h.context);
const alignmentSummary={targets:alignmentRows.length,reviewKinds:alignmentCounts,bounds:alignmentBounds,ordinalChecks:alignmentOrdinalCounts,windowOccurrences:alignmentWindowCounts,targetsWithWindows:alignmentWithWindows,deferredReasons:alignmentDeferred};
assert.equal(alignmentRows.length,allSemantic.filter(r=>r.path.length===4&&r.path[2]==='lemma'&&r.field==='target').length,'Unresolved lemma target accounting failed');
const availabilityRows=availabilityReviews.flatMap(r=>r.observations),extentKinds={},availabilityFlags={},availabilityStatus={},headerDefinitionUses={},distinctHeaderTerms=new Set();
for(const r of availabilityReviews){add(availabilityStatus,r.status);for(const d of r.headerDefinitions??[]){add(headerDefinitionUses,d.id);distinctHeaderTerms.add(JSON.stringify([d.id,d.span]));}}
for(const r of availabilityRows){add(extentKinds,r.kind);for(const f of r.reviewFlags)add(availabilityFlags,f);}
const availabilitySummary={assertions:availabilityData.assertions.length,subjects:new Set(availabilityData.assertions.map(a=>a.siglum)).size,records:availabilityStatus,extentOccurrences:availabilityRows.length,distinctApplicableAssertions:new Set(availabilityRows.map(r=>r.assertionId)).size,extentKinds,withHeaderTerms:availabilityRows.filter(r=>r.header.length).length,withHeaderUniverse:availabilityRows.filter(r=>r.headerUniverse.length).length,withExplicitNotation:availabilityRows.filter(r=>r.attestations.length).length,explicitNotationOccurrences:availabilityRows.reduce((n,r)=>n+r.attestations.length,0),distinctExplicitNotationSpans:new Set(availabilityRows.flatMap(r=>r.attestations.map(a=>JSON.stringify(a.siglumSpan)))).size,flags:availabilityFlags,flaggedSubjects:new Set(availabilityRows.filter(r=>r.reviewFlags.length).map(r=>r.siglum)).size,distinctFlaggedHeaderSubjectLinks:new Set(availabilityRows.filter(r=>r.reviewFlags.length).flatMap(r=>r.header.map(t=>JSON.stringify([r.siglum,t.span])))).size,flaggedGroupOnly:availabilityRows.filter(r=>r.reviewFlags.length&&r.header.length&&r.header.every(t=>t.basis==='group-member-candidate')).length,missingTextWithUnavailableHeader:availabilityRows.filter(r=>r.kind==='missing-text'&&r.headerUniverse.some(t=>t.availability==='unavailable')).length,headerDefinitionUses,distinctHeaderTerms:distinctHeaderTerms.size};
const reconciliationStatus={},dispositions={},distinctConditionalSubjects=new Set(),distinctConditionalHeaderLinks=new Set(),groupApplicability={},remainderBlockers={};
let projectedCandidates=0,projectedMembers=0,opaqueTerms=0,remainders=0;
for(const r of reconciliationReviews){
 add(reconciliationStatus,r.status);opaqueTerms+=r.opaqueTerms.length;remainders+=r.remainders.length;
 for(const rem of r.remainders)for(const b of rem.blockers)add(remainderBlockers,b);
 for(const t of r.groupTerms)for(const d of t.definitions)add(groupApplicability,d.applicability);
 for(const c of r.candidates){projectedCandidates++;projectedMembers+=c.members.length;
  for(const m of c.members){add(dispositions,m.disposition);if(m.disposition==='conditionally-ineligible'){
   const identity=JSON.stringify([m.member.witness.id,m.member.qualification??null]);distinctConditionalSubjects.add(identity);
   for(const link of m.headerTerms){const term=r.groupTerms.find(t=>t.term===link.term);if(term)distinctConditionalHeaderLinks.add(JSON.stringify([term.span,identity]));}
  }}
 }
}
const reconciliationSummary={records:reconciliationStatus,projectedCandidates,projectedMembers,dispositions,distinctConditionalSubjects:distinctConditionalSubjects.size,distinctConditionalGroupHeaderLinks:distinctConditionalHeaderLinks.size,groupApplicability,opaqueTerms,remainders,remainderBlockers};
const report={format:'astags-unknown-content-diagnostics',version:'10',status:'private engineering triage; not scholarly adjudication',engine:ENGINE_VERSION,scope:'Genesis selected single-verse Apparatus I records; other records accounted for separately, not parsed',coordinateUnit:'UTF-16 half-open spans; coverage counts Unicode scalars, same exclusions as structural benchmark',recordCohortHash,inputs,configuration:{profile:{id:profile.id,version:profile.version,sha256:hash(read(profilePath))},references:{id:refs.id,version:refs.version,sha256:hash(read(refsPath))},roleMapSha256:hash(read(rolePath)),structuralRoleProjection:{id:structuralRoles.id,version:structuralRoles.version,sha256:hash(read(structuralRolePath))},reviewRoutesSha256:hash(read(routesPath)),evidenceManifestSha256:hash(manifest),evidenceFileHashes:Object.fromEntries(Object.entries(files).map(([p,v])=>[p,hash(v)])),limits:DEFAULT_PARSE_LIMITS,contextLimits:CONTEXT_LIMITS,reconstructionLimits:RECONSTRUCTION_LIMITS,alignmentReviewLimits:ALIGNMENT_REVIEW_LIMITS},
 cautions:['Exact written labels are search candidates, not evidence of contextual meaning. No match does not establish missing evidence.','Binding configuration is not actual use; actual uses are draft and do not imply resolution.','Structural classes and semantic dispositions are non-adjudicated development queues, not proven root causes. Classes overlap; do not sum their character totals.','Semantic observations count model fields, not source characters, and include repeated header observations per record. Owning spans may be broader than the exact notation; label matches are not role-filtered.','Plain-text apparatus formatting is not provided; potential loss of typography requires source review, never automatic restoration.','Guard and lexical observations are review leads, not confirmed source defects; an excerpt edge can reflect incomplete context. Context candidates only concatenate exact mapped content slices, never propose punctuation edits or establish passage/attestation scope. They are excluded from strict coverage and semantic counts; the explicitly separate joined-unit coverage is conditional.','Reconstruction is a separate bounded guard-edit search. Partial or complete virtual matches are unreviewed hypotheses; retained roles and union counts are possibilities, not consensus, verified corrections or semantic evidence. Search truncation prevents exhaustiveness claims. Inserted, deleted and substituted characters do not count as reconstructed original characters.','Alignment review compares original texts and occurrence ledgers. Relaxed comparison and one-scalar differences are candidate-generation observations, not proof of transcription defects or corrected spellings. Context bounds are review leads, not a renumbering of occurrences.','Consensus observations compare all retained candidates, not all possible repairs. Missing roles or scopes abstain; single hypotheses are not consensus. Scope paths are syntactic prerequisites, not semantic assertions. All edits in supporting candidate ledgers remain potential dependencies, even when some edits recur across supports.'],
 summary:{records:records.length,...totals,primaryGapCharacters:totals.provisional+totals.unknown,gapFragments:allGaps.length,unmatchedGapFragments:allGaps.filter(g=>g.status==='unmatched').length,semanticReviewOccurrences:allSemantic.length,semanticCounts,semanticScopeCounts,outsideCohort:outsideCounts,structuralClasses:classCounts,semanticDispositions,evidence:{...registry.collection.counts,bindingEntries:profile.evidenceBindings.entries.length,consumptionConfiguredEntries:profile.evidenceBindings.entries.filter(b=>b.consume).length,actualUseOccurrences:records.reduce((n,r)=>n+r.semantic.uses.length,0),distinctActuallyUsedRecords:actualUses.size,operationalReferenceCounts:Object.fromEntries(['assertions','groups','works'].map(k=>[k,Object.groupBy(refs[k],r=>r.status)]).map(([k,v])=>[k,Object.fromEntries(Object.entries(v).map(([s,rs])=>[s,rs.length]))]))}},
 availabilityReview:{status:'draft extent and header observations only; no availability selection or remainder expansion',configuration:{id:availabilityData.id,version:availabilityData.version,sha256:hash(read(availabilityPath)),sourceSnapshots:availabilityConfig.sourceSnapshots},summary:availabilitySummary,assertions:availabilityData.assertions,headerDefinitions:availabilityData.headerDefinitions,records:availabilityReviews},
 availabilityReconciliation:{status:'conditional draft projection only; remaining members are not established available; no complement computed',summary:reconciliationSummary,records:reconciliationReviews},
 ordinalAlignment:{status:'counterfactual only; Genesis counting convention not reviewed',summary:{context:ordinalContextCounts,targets:ordinalReviews.reduce((n,r)=>n+r.hypotheses.length,0),readingTargets:ordinalReviews.reduce((n,r)=>n+r.hypotheses.reduce((m,h)=>m+h.readingTargets.length,0),0)},records:ordinalReviews},
 alignmentReview:{status:'diagnostic-only; no selected alignment or source repair',summary:alignmentSummary,records:alignmentReviews},
 sourceReconstruction:{status:'diagnostic-only; no repairs or semantic promotion',reviews:reconstructionReviews,summary:{records:reconstructionReviews.length,truncatedRecords:reconstructionReviews.filter(r=>r.status==='truncated').length,trials:reconstructionReviews.reduce((n,r)=>n+r.trials,0),candidates:reconstructionReviews.reduce((n,r)=>n+r.candidates.length,0),candidateCounts:Object.fromEntries(['complete','partial','ambiguous'].map(k=>[k,reconstructionReviews.reduce((n,r)=>n+r.candidates.filter(c=>c.match===k).length,0)])),maxUnknownPerRecordSum:reconstructionReviews.reduce((n,r)=>n+r.coverage.maxUnknownInOneCandidate,0),unknownUnion:reconstructionReviews.reduce((n,r)=>n+r.coverage.unknownUnion,0),provisionalUnion:reconstructionReviews.reduce((n,r)=>n+r.coverage.provisionalUnion,0)}},
 sourceContext:{status:'diagnostic-only; no repairs or semantic promotion',continuationCounts:contextCounts,apparatusAnomalyCounts:anomalyCounts,mainLexicalObservations:[...mainLexical.values()],continuations,joinedCoverage:continuationCoverage(a,profile,recordParses,roleMap,structuralRoles,totals)},reviewRoutes:routesConfig.routes,catalogInventory,records,outsideCohort:outside};
report.coverageAudit=coverageAudit(report);
mkdirSync(new URL('benchmark-results/',root),{recursive:true});writeFileSync(new URL(`benchmark-results/${out}`,root),JSON.stringify(report,null,2)+'\n');
writeFileSync(new URL(`benchmark-results/${out.replace(/\.json$/,'.md')}`,root),renderDiagnosticSummary(report)+renderCoverageAudit(report.coverageAudit)+`\n## Conditional joined-unit coverage (M04-P04)\n\n${report.sourceContext.joinedCoverage.status}. ${report.sourceContext.joinedCoverage.summary.compatibleJoins} compatible joins; +${report.sourceContext.joinedCoverage.summary.additionalCharacters} original characters, projected ${report.sourceContext.joinedCoverage.summary.conditionalPrimary}/${totals.eligible}. Strict counts unchanged.\n`);
console.log(`Genesis diagnostics: ${records.length} records, ${totals.primary}/${totals.eligible} primary, +${totals.provisional} provisional, ${totals.unknown} unknown. ${allGaps.length} gap fragments; ${allSemantic.length} semantic review occurrences; ${actualUses.size} distinct actually used source records.\nPrivate report: benchmark-results/${out}`);
