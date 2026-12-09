// Development-only observations. Never imported by the parser or used to select interpretations.
import {chars,excluded,currentRoles} from './metrics.mjs';

const STATES=new Set(['resolved','unresolved','ambiguous','invalid']);
const overlap=(a,b)=>a.start<b.end&&b.start<a.end;
const key=({file,recordId})=>JSON.stringify([file,recordId]);
const increment=(counts,k,n=1)=>counts[k]=(counts[k]??0)+n;

// Runs contain only contiguous eligible scalar values with the same classification.
// Offset units are UTF-16, counts are Unicode scalar values (including combining marks).
export function coverageRuns(text,span,primary,provisional){
 const runs=[];
 for(const {c,offset} of chars(text.slice(span.start,span.end),span.start)){
  if(excluded(c))continue;
  const state=primary.has(offset)?'primary':provisional.has(offset)?'provisional':'unknown';
  const role=primary.get(offset)??provisional.get(offset)??null;
  const prev=runs.at(-1),end=offset+c.length;
  if(prev&&prev.end===offset&&prev.state===state&&prev.role===role){prev.end=end;prev.characters++;}
  else runs.push({start:offset,end,state,role,characters:1});
 }
 return runs;
}

function syntaxNodes(fragment){
 const rows=[];
 function visit(node,origin){rows.push({rule:node.rule,start:node.span.start,end:node.span.end,origin});for(const child of node.children)if(child.kind==='node')visit(child.node,origin);}
 if(fragment.status==='matched'&&fragment.candidates.length===1)visit(fragment.candidates[0],'primary');
 for(const part of fragment.recovery??[])if(part.role!=='separator'&&part.candidates.length===1)visit(part.candidates[0],'recovery');
 return rows;
}
export function structuralGaps(parse,roleMap,structuralRoles){
 const primary=currentRoles(parse,roleMap,structuralRoles),provisional=currentRoles({...parse,fragments:parse.fragments.flatMap(f=>f.framingRecovery??[])},roleMap,structuralRoles);
 const summary={eligible:0,primary:0,provisional:0,unknown:0},gaps=[];
 for(const f of parse.fragments){
  const runs=coverageRuns(parse.source.text,f.span,primary,provisional);
  for(const r of runs){summary.eligible+=r.characters;summary[r.state]+=r.characters;}
  const missing=runs.filter(r=>r.state!=='primary');if(!missing.length)continue;
  const diagnostics=parse.diagnostics.filter(d=>d.span&&overlap(d.span,f.span)).map(d=>({code:d.code,span:d.span,message:d.message}));
  const classes=[];
  if(f.status==='ambiguous'||diagnostics.some(d=>d.code==='PARSE_AMBIGUOUS'))classes.push('competing-syntax');
  if(f.status==='incomplete')classes.push('search-budget-or-incomplete');
  if(diagnostics.some(d=>d.code.startsWith('PARSE_FRAMING')||d.code==='PARSE_BOUNDARY_UNCERTAIN'))classes.push('framing-and-source-review');
  if(diagnostics.some(d=>d.code==='LEX_UNKNOWN'))classes.push('lexical-review');
  if(f.status==='unmatched')classes.push('grammar-and-recovery-review');
  if(f.status==='matched')classes.push('role-projection-review');
  if(!classes.length)classes.push('unclassified-structure-review');
  const nodes=syntaxNodes(f);
  gaps.push({span:f.span,status:f.status,classes,diagnostics,runs,primaryGapCharacters:missing.reduce((n,r)=>n+r.characters,0),
   provisionalCharacters:missing.filter(r=>r.state==='provisional').reduce((n,r)=>n+r.characters,0),
   unknownCharacters:missing.filter(r=>r.state==='unknown').reduce((n,r)=>n+r.characters,0),
   recovery:(f.recovery??[]).map(p=>({role:p.role,span:p.span,candidateRules:p.candidates.map(c=>c.rule)})),
   framingCandidates:(f.framingRecovery??[]).map(p=>({status:p.status,span:p.span,candidateRules:p.candidates.map(c=>c.rule)})),
   // The deepest enclosing grammar node(s) for each unclassified run; a role-map omission is not proof of missing syntax.
   enclosingRules:missing.map(r=>({start:r.start,end:r.end,rules:nodes.filter(n=>n.start<=r.start&&n.end>=r.end).sort((a,b)=>(a.end-a.start)-(b.end-b.start)).slice(0,4)}))});
 }
 if(summary.eligible!==summary.primary+summary.provisional+summary.unknown||summary.primary!==primary.size)throw Error('Coverage accounting mismatch');
 if(gaps.reduce((n,g)=>n+g.primaryGapCharacters,0)!==summary.eligible-summary.primary)throw Error('Gap accounting mismatch');
 return {summary,gaps};
}

// Only exact written labels, bounded by complete lexical tokens, not substring guesses,
// case folding, fuzzy matches, prose mining, or a parser for the introduction.
export function createEvidenceSearch(registry,profile,dataset){
 const bindingIndex=new Map(),catalogs=[],labels=new Set(),assertions=new Map();
 for(const b of profile.evidenceBindings?.entries??[])for(const ref of b.references){
  const k=key(ref);if(!bindingIndex.has(k))bindingIndex.set(k,[]);
  bindingIndex.get(k).push({target:b.target,disposition:b.consume??'support-only'});
 }
 for(const d of registry.collection.manifest.evidenceFiles){
  const records=registry.collection.files[d.file].records.map(r=>{
   const location=registry.getRecord({file:d.file,recordId:r.id});
   const writtenLabels=[...new Set([r.notation,r.writtenLabel,...(r.notations??[]),...(r.writtenLabels??[])].filter(x=>typeof x==='string'))];
   for(const l of writtenLabels)labels.add(l);
   return {file:d.file,recordId:r.id,kind:r.kind??null,labels:writtenLabels,source:location.record.source,bindings:bindingIndex.get(key(location.ref))??[]};
  });catalogs.push({file:d.file,records});
 }
 for(const a of dataset.assertions){labels.add(a.siglum);if(!assertions.has(a.siglum))assertions.set(a.siglum,[]);assertions.get(a.siglum).push({localId:a.witness.id.localId,kind:a.witness.kind,status:a.status,scope:a.scope});}
 const byRef=new Map(catalogs.flatMap(c=>c.records.map(r=>[key(r),r])));
 const maxLength=Math.max(0,...[...labels].map(s=>s.length));
 function find(text,tokens,span,gapRuns=[]){
  const within=tokens.filter(t=>t.span.start>=span.start&&t.span.end<=span.end),matches=[];
  for(let i=0;i<within.length;i++){
   if(/^\s+$/u.test(within[i].raw))continue;
   const start=within[i].span.start;
   for(let j=i;j<within.length;j++){
    const end=within[j].span.end;if(end-start>maxLength)break;
    if(/^\s+$/u.test(within[j].raw))continue;
    const notation=text.slice(start,end);if(!labels.has(notation))continue;
    const records=registry.findByNotation(notation).map(l=>byRef.get(key(l.ref)));
    matches.push({start,end,notation,overlapsGap:gapRuns.some(r=>overlap(r,{start,end})),
     records:records.map(r=>({file:r.file,recordId:r.recordId,bindingState:r.bindings.some(b=>b.disposition!=='support-only')?'consumption-configured':r.bindings.length?'support-only':'unbound'})),
     operationalCandidates:assertions.get(notation)??[],
     operationalIdentityLookup:assertions.has(notation)?'exact-siglum-candidates':'no-exact-siglum-candidate'});
   }
  }
  return matches;
 }
 return {catalogs,find};
}

// Enumerate interpretation occurrences by their model path and owning source span.
// Do not descend into candidate values, evidence, reference-use objects, or duplicate candidate projections.
export function semanticObservations(semantics,headerSpan){
 const rows=[],uses=[],counts={},scopeCounts={};
 const isSpan=v=>v&&typeof v==='object'&&v.source&&Number.isInteger(v.start)&&Number.isInteger(v.end);
 function visit(v,path,owner){
  if(!v||typeof v!=='object')return;
  if(Array.isArray(v)){v.forEach((x,i)=>visit(x,[...path,i],owner));return;}
  if(isSpan(v))return;
  if(typeof v.evidenceSha256==='string'&&typeof v.recordId==='string'){
   uses.push({path,span:owner,kind:v.kind,recordId:v.recordId,evidenceSha256:v.evidenceSha256,outcome:v.outcome??null});return;
  }
  const span=isSpan(v.span)?v.span:owner;
  const field=String(path.at(-1));
  if(STATES.has(v.state)&&('selected'in v||Array.isArray(v.candidates))){
   const candidates=v.state==='resolved'?[v.selected]:v.candidates;
   increment(counts,`${field}:${v.state}`);
   increment(scopeCounts,`${path.filter(x=>typeof x==='string').join('.')}:${v.state}`);
   if(v.state!=='resolved')rows.push({path,field,span,state:v.state,reason:v.reason,candidateCount:candidates.length,
    candidates:candidates.map(c=>c.value),disposition:v.state==='ambiguous'?'competing-interpretations-review':v.state==='invalid'?'invalid-interpretation-review':candidates.length?'candidate-authority-and-scope-review':'evidence-or-context-review'});
   return;
  }
  if(v.unit==='other'&&isSpan(v.span)&&typeof v.value==='string'){
   increment(counts,'citation-locator:other');increment(scopeCounts,`${path.filter(x=>typeof x==='string').join('.')}:generic-other`);rows.push({path,field:'citation-locator',span,state:'generic-other',reason:'Locator unit is not specialized',candidateCount:0,disposition:'citation-convention-review'});
  }
  if(Array.isArray(v.unsupported))for(const [i,s] of v.unsupported.entries()){
   increment(counts,'unsupported:unprojected');increment(scopeCounts,`${path.filter(x=>typeof x==='string').join('.')}.unsupported:unprojected`);rows.push({path:[...path,'unsupported',i],field:'unsupported',span:s,state:'unprojected',reason:'Semantic entry retains unsupported source span',candidateCount:0,disposition:'semantic-projection-review'});
  }
  for(const [k,x] of Object.entries(v))if(!['span','unsupported','evidence','candidates','selected','input'].includes(k))visit(x,[...path,k],span);
 }
 for(const [i,e] of semantics.entries.entries())visit(e,['entries',i],e.span);
 if(semantics.kopfleiste)visit(semantics.kopfleiste,['kopfleiste'],headerSpan);
 for(const row of [...rows,...uses])if(!isSpan(row.span))throw Error(`Missing semantic source location: ${row.path.join('.')}`);
 return {rows,uses,counts,scopeCounts};
}

// The separately authored review routes link catalogues without selecting an interpretation.
export function createReviewRoutes(config,registry){
 if(config.version!=='1'||!Array.isArray(config.routes))throw Error('Invalid diagnostic review routes');
 const ids=new Set();
 for(const r of config.routes){
  if(typeof r.id!=='string'||ids.has(r.id)||!r.review||!r.references?.length||!(r.labels?.length||r.fields?.length||r.classes?.length||r.header))throw Error('Invalid diagnostic review route');
  ids.add(r.id);
  for(const [file,recordId] of r.references)if(!registry.getRecord({file,recordId}))throw Error(`Unknown diagnostic review record ${file}/${recordId}`);
 }
 return ({matches=[],field,classes=[],header=false})=>{
  const labels=new Set(matches.map(m=>m.notation));
  return config.routes.filter(r=>r.labels?.some(l=>labels.has(l))||r.fields?.includes(field)||r.classes?.some(c=>classes.includes(c))||r.header&&header).map(r=>r.id);
 };
}

// A compact human-readable companion to the full machine-readable local inventory.
export function renderDiagnosticSummary(report){
 const s=report.summary,e=s.evidence,lines=[
  '# Genesis unknown-content diagnostics',
  '',`Engine: ${report.engine.version}. Private engineering triage; not scholarly adjudication.`,
  '',`Selected App I records: ${s.records}. Primary: ${s.primary}/${s.eligible} (${(100*s.primary/s.eligible).toFixed(2)}%); additional provisional: ${s.provisional}; still unclassified: ${s.unknown}.`,
  '',`Source inventory: ${e.records} records in ${e.catalogs} catalogues; ${e.bindingEntries} binding entries (${e.consumptionConfiguredEntries} configured for consumption); ${e.actualUseOccurrences} actual draft uses of ${e.distinctActuallyUsedRecords} distinct records.`,
  '', '## Structural review queue (largest primary gaps first)',
  '', '| Record / passage | Original UTF-16 span | Primary gap | Provisional | Unknown | Review classes | Evidence leads |',
  '|---|---|---:|---:|---:|---|---|'
 ];
 const gaps=report.records.flatMap(r=>r.structural.gaps.map(g=>({r,g}))).sort((a,b)=>b.g.primaryGapCharacters-a.g.primaryGapCharacters||a.r.record-b.r.record||a.g.originalSpan.start-b.g.originalSpan.start);
 for(const {r,g} of gaps)lines.push(`| ${r.record} / ${r.chapter}:${r.verse} | ${g.originalSpan.start}–${g.originalSpan.end} | ${g.primaryGapCharacters} | ${g.provisionalCharacters} | ${g.unknownCharacters} | ${g.classes.join(', ')} | ${g.evidenceDisposition}; ${g.reviewRoutes.join(', ')||'no topic route'} |`);
 lines.push('', '## Semantic review (field occurrences, not characters)', '', '| Disposition | Occurrences |','|---|---:|');
 for(const [k,n] of Object.entries(s.semanticDispositions).sort((a,b)=>b[1]-a[1]))lines.push(`| ${k} | ${n} |`);
 lines.push('', '### Largest unresolved model scopes', '', '| Model scope and state | Occurrences |','|---|---:|');
 for(const [k,n] of Object.entries(s.semanticScopeCounts).filter(([k])=>!k.endsWith(':resolved')).sort((a,b)=>b[1]-a[1]).slice(0,20))lines.push(`| ${k} | ${n} |`);
 lines.push('', '## Catalogue utilization', '', '| Catalogue | Records | Unbound | Support only | Consumption configured | Actually used |','|---|---:|---:|---:|---:|---:|');
 for(const c of report.catalogInventory){const n=c.counts;lines.push(`| ${c.file} | ${n.records} | ${n.unbound} | ${n.supportOnly} | ${n.consumptionConfigured} | ${n.actuallyUsed} |`);}
 lines.push('', '## Outside the structural cohort (not scored)', '', '| Scope | Records | Eligible content characters |','|---|---:|---:|');
 for(const [k,n] of Object.entries(s.outsideCohort))lines.push(`| ${k} | ${n.records} | ${n.eligibleCharacters} |`);
 if(report.sourceContext){
  const c=report.sourceContext;
  lines.push('', '## Continuation context (diagnostic only)', '', '| Record / passage | Preceding record | Status | Crosses page |', '|---|---:|---|---|');
  for(const x of c.continuations){const r=report.records.find(r=>r.record===x.record);lines.push(`| ${x.record} / ${r.chapter}:${r.verse} | ${x.previousRecord??'—'} | ${x.status} | ${x.crossesPage??'—'} |`);}
  lines.push('', 'Candidate matches are not verified joins and do not enter any coverage or semantic metric.', '', '## Observed source anomalies (not confirmed defects)', '', '| Apparatus review lead | Occurrences |','|---|---:|');
  for(const [k,n] of Object.entries(c.apparatusAnomalyCounts).sort())lines.push(`| ${k} | ${n} |`);
  lines.push('',`Main-text unrecognized characters: ${c.mainLexicalObservations.length} distinct original spans in selected passages (lexical review only).`, '', '| Record / passage | Original UTF-16 span | Observation |', '|---|---|---|');
  for(const r of report.records)for(const a of r.sourceAnomalies)lines.push(`| ${r.record} / ${r.chapter}:${r.verse} | ${a.span.start}–${a.span.end} | ${a.kind} |`);
 }
 if(report.alignmentReview){
  const {summary:a,records}=report.alignmentReview;
  lines.push('', '## Main-text alignment review (candidate-only)', '', `Unresolved targets accounted for: ${a.targets}; explicit endpoint review: ${a.reviewKinds.explicit??0}; implicit word-sequence review: ${a.reviewKinds.implicit??0}; deferred: ${a.reviewKinds.deferred??0}.`,
   `Ordinal checks with differing requested occurrences: ${a.ordinalChecks.disagree??0}. Counts are individual endpoint checks, not resolved lemmas. Targets with at least one relaxed window: ${a.targetsWithWindows}.`,
   '', '| Record / passage | Entry | Review kind | Anchor bounds | Ordinal disagreements | Candidate windows |', '|---|---:|---|---|---:|---:|');
  for(const rec of records){const r=report.records.find(r=>r.record===rec.record);for(const x of rec.reviews){const checks=x.kind==='explicit'?x.checks:x.kind==='implicit'?[x]:[];lines.push(`| ${rec.record} / ${r.chapter}:${r.verse} | ${x.entry} | ${x.kind} | ${x.bounds.status} | ${checks.filter(c=>c.ordinalStatus==='disagree').length} | ${checks.reduce((n,c)=>n+c.windows.candidates.length,0)} |`);}}
  lines.push('', 'Occurrence numbers are counted over the full supplied excerpt in each ordinary comparison mode; bounds do not renumber occurrences. Later endpoints are not constrained by lemma-start bounds. Relaxed windows and positional lexical differences are review leads only; implicit variants are expected to differ from the main text. No candidate establishes an OCR error, a correction or a semantic target.');
 }
 if(report.availabilityReview){
  const a=report.availabilityReview,s=a.summary;
  lines.push('', '## Passage extent and Kopfleiste evidence (draft review only)', '',
   `${s.assertions} manually extracted assertions for ${s.subjects} exact written subjects; ${s.distinctApplicableAssertions} applicable assertions in ${s.extentOccurrences} passage-record observations.`,
   `Observations with header terms: ${s.withHeaderTerms}; projected header-universe candidates: ${s.withHeaderUniverse}; explicit notation: ${s.withExplicitNotation} (${s.explicitNotationOccurrences} assertion-to-notation links, ${s.distinctExplicitNotationSpans} distinct original spans).`,
   `${s.distinctHeaderTerms} distinct original header term/source-definition links; repeated record-level links remain separate in the JSON.`,
   `${s.flaggedSubjects} subjects with review flags; ${s.flaggedGroupOnly} flagged observations with group-member header terms only (${s.distinctFlaggedHeaderSubjectLinks} distinct header-term/subject links). ${s.missingTextWithUnavailableHeader} missing-text observations also have unavailable header candidates (compatible evidence, not proof).`,
   'Physical extent, supplementation, collation, unsafe silence and word boundaries are separate facts. Header terms are page-scoped; group membership candidates and missing header terms do not establish availability or absence. Review flags are tensions, not verified contradictions.', '',
   '| Record / passage | Subject | Extent kind | Review flag | Header terms | Explicit notations |','|---|---|---|---|---:|---:|');
  for(const rec of a.records){const r=report.records.find(r=>r.record===rec.record);for(const x of rec.observations)for(const f of x.reviewFlags)lines.push(`| ${rec.record} / ${r.chapter}:${r.verse} | ${x.siglum} | ${x.kind} | ${f} | ${x.header.length} | ${x.attestations.length} |`);}
  lines.push('', 'See availabilityReview in the JSON for all interval assertions, exact source anchors, header selectors, candidate membership paths, and explicit notation coordinates. No ordinary availability or complement was modified.');
 }
 if(report.availabilityReconciliation){
  const a=report.availabilityReconciliation,s=a.summary;
  lines.push('', '## Conditional passage availability (not established witness sets)', '',
   `${s.projectedCandidates} existing header candidates, ${s.projectedMembers} member occurrences. ${s.distinctConditionalSubjects} distinct conditionally ineligible subjects; ${s.distinctConditionalGroupHeaderLinks} distinct group-header/subject links.`,
   'Each candidate retains the original membership and page state. Only passage-applicable draft whole-verse missing-text or not-collated assertions support a conditional restriction, subject to the existing identity candidate (including unknown registry scope). Competing extent evidence and direct/linked manuscript mentions withhold it. No positive verse-level availability follows from the remaining review pool.', '',
   '| Disposition | Member occurrences |','|---|---:|');
  for(const [k,v] of Object.entries(s.dispositions))lines.push(`| ${k} | ${v} |`);
  lines.push('', `${s.opaqueTerms} unresolved/opaque term occurrences; ${s.remainders} remainder review occurrences. No aggregate or complement was expanded.`, '', '| Remainder blocker | Occurrences |','|---|---:|');
  for(const [k,v] of Object.entries(s.remainderBlockers))lines.push(`| ${k} | ${v} |`);
  lines.push('', 'See availabilityReconciliation in JSON for member/term links, exact extent assertion IDs, interval group-definition applicability, original mention coordinates and remainder blockers. All projected sets are explicitly incomplete.');
 }
 if(report.ordinalAlignment){
  const o=report.ordinalAlignment;
  lines.push('', '## Conditional ordinal alignment (not activated for Genesis)', '', `Unreviewed full-entry hypotheses: ${o.summary.targets}; dependent reading-local targets: ${o.summary.readingTargets}. Only complete-passage, uniquely matched explicit entries are eligible. The exact single-word ledger must be empty; the configured ordinal must exist. No new ordinary targets or coverage.`, `Context: ${o.summary.context.within??0} within independent bounds, ${o.summary.context.outside??0} outside, ${o.summary.context['not-constrained']??0} unconstrained.`, '', '| Record | Entry | Dependent markers | Context | Reading-local targets |','|---|---:|---|---|---:|');
  for(const r of o.records)for(const h of r.hypotheses)lines.push(`| ${r.record} | ${h.entry} | ${h.dependentMarkers.map(m=>m.text).join(', ')} | ${h.context} | ${h.readingTargets.length} |`);
 }
 if(report.sourceReconstruction){
  const {summary:s,reviews}=report.sourceReconstruction;
  lines.push('', '## Virtual delimiter reconstruction (candidate-only)', '',
   `Searched records: ${s.records}; truncated: ${s.truncatedRecords}; trials: ${s.trials}; retained hypotheses: ${s.candidates}.`,
   `Complete: ${s.candidateCounts.complete}; partial: ${s.candidateCounts.partial}; syntactically ambiguous with no unmatched units: ${s.candidateCounts.ambiguous}.`,
   `Previously unknown original characters possibly recognized (union across hypotheses): ${s.unknownUnion}; maximum in one hypothesis per record summed: ${s.maxUnknownPerRecordSum}. Existing provisional characters recognized in at least one hypothesis: ${s.provisionalUnion}.`,
   'These are separate reconstruction-assisted possibilities, not additions to the primary or provisional score, and not a selected repair.', '',
   '| Record / passage | Search status | Trials | Hypotheses | Maximum previously unknown in one hypothesis | Unknown union |', '|---|---|---:|---:|---:|---:|');
  for(const r of reviews){const rec=report.records.find(x=>x.record===r.record);lines.push(`| ${r.record} / ${rec.chapter}:${rec.verse} | ${r.status} | ${r.trials} | ${r.candidates.length} | ${r.coverage.maxUnknownInOneCandidate} | ${r.coverage.unknownUnion} |`);}
  lines.push('', '### Agreement among retained hypotheses', '', '| Record | Search scope | Shared unknown roles | Shared unknown scope paths | Shared provisional roles | Shared provisional scope paths |', '|---|---|---:|---:|---:|---:|');
  for(const r of reviews){const c=r.consensus.counts;lines.push(`| ${r.record} | ${r.consensus.status} | ${c.unknown.roleStatus.shared} | ${c.unknown.scopeStatus.shared} | ${c.provisional.roleStatus.shared} | ${c.provisional.scopeStatus.shared} |`);}
  lines.push('', 'Shared means the same role or mapped grammar path occurs in every retained hypothesis (at least two). Missing observations abstain; competing paths are not resolved. Even agreement after a restricted search is conditional. The JSON links each alternative to its supporting edit ledgers and common edits, not proven necessary edits.', '', 'The JSON records all retained edit hypotheses, original anchors, mapped syntax, residual unmatched fragments and candidate role observations.');
 }
 lines.push('', '## Interpretation limits', '',...report.cautions.map(x=>`- ${x}`),'','See the companion JSON for exact source spans, candidate IDs, catalogue locations, review routes, semantic model paths and out-of-cohort records.','');
 return lines.join('\n');
}

export function evidenceDisposition(matches){
 const records=matches.flatMap(m=>m.records);
 if(records.some(r=>r.bindingState==='unbound'||r.bindingState==='support-only'))return 'unbound-or-support-only-labels';
 if(records.length)return 'consumption-configured-labels';
 return 'no-exact-catalog-label';
}
