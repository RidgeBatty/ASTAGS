import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {ingestText,ingestUtf8,indexDocument,selectPassage,runSemanticWorkbench,reconstructSource,createInterchange,sourceText,ENGINE_VERSION,DEFAULT_PARSE_LIMITS} from '../dist/core/index.js';
import {evaluateWitnessSetCases} from './witness-set-metrics.mjs';
import {evaluateReferenceCases,referenceObservation} from './reference-metrics.mjs';
import {scoreCases,targetObservation,compareCorpora,validateCases} from './semantic-metrics.mjs';
const root=new URL('../',import.meta.url),read=p=>readFileSync(new URL(p,root)),json=p=>JSON.parse(read(p));
const hash=b=>createHash('sha256').update(b).digest('hex');
const profilePath='profiles/drafts/genesis.json',refsPath='profiles/drafts/genesis-references.json',casesPath='benchmark/semantic-cases.json';
const profile=json(profilePath),refs=json(refsPath),cases=json(casesPath),manifest=json('benchmark/manifest.json').gen;
const args=process.argv.slice(2);let syntheticOnly=false,out='semantic-gen.json',compare;
for(let i=0;i<args.length;i++){if(args[i]==='--synthetic-only')syntheticOnly=true;else if(args[i]==='--out'&&args[i+1])out=args[++i];else if(args[i]==='--compare'&&args[i+1])compare=args[++i];else throw Error(`Unknown/incomplete option ${args[i]}`);}
if(![out,...(compare?[compare]:[])].every(x=>/^[a-zA-Z0-9_-]+\.json$/.test(x))||compare===out||compare&&syntheticOnly)throw Error('Use distinct .json filenames under benchmark-results/; comparison requires the private corpus');
function doc(text,role,id,privateInput=false){
 const options={id:{edition:profile.edition,kind:'source',localId:id},role,provenance:{origin:id,rights:privateInput?'restricted':'synthetic'},formatting:{status:'not-provided'}};
 const r=privateInput?ingestUtf8(text,options):ingestText(text,options);if(r.status!=='complete')throw Error(`Invalid source ${id}`);return r.source;
}
function run(main,app,at,scope,header){
 const r=runSemanticWorkbench(main,app,profile,[refs],at,undefined,1,scope,header);
 if(reconstructSource(main,r.syntax.mainTokens.tokens)!==main.text||reconstructSource(app,r.syntax.apparatus.tokens)!==app.text||r.syntax.apparatus.fragments.map(f=>app.text.slice(f.span.start,f.span.end)).join('')!==app.text)throw Error('Source preservation failed');
 if(r.semantics.status==='failed'||r.semantics.status==='not-configured'||r.syntax.apparatus.fragments.some(f=>f.status==='incomplete'))throw Error('Semantic evaluation failed or truncated');
 return r;
}
validateCases(cases);
const rows=cases.cases.map(c=>{
 const r=run(doc(c.main,'main-text',`${c.id}:main`),doc(c.apparatus,'apparatus',`${c.id}:app`));
 if(r.semantics.entries.length>1)throw Error(`Unexpected multiple entries: ${c.id}`);
 return {id:c.id,expected:c.expected,actual:targetObservation(r.semantics.entries[0]?.lemma?.target)};
});
const report={format:'astags-semantic-benchmark',version:'1',engine:ENGINE_VERSION,profile:{id:profile.id,version:profile.version,semanticVersion:profile.semantics.version,sha256:hash(read(profilePath))},references:{id:refs.id,version:refs.version,sha256:hash(read(refsPath))},limits:DEFAULT_PARSE_LIMITS,coordinateUnit:'UTF-16 half-open excerpt spans',synthetic:{status:cases.status,sha256:hash(read(casesPath)),counts:scoreCases(rows),rows}};
const contextualPath='benchmark/contextual-cases.json',contextual=json(contextualPath);
validateCases(contextual);
const contextualRows=contextual.cases.map(c=>{
 if(!Number.isSafeInteger(c.entryIndex)||c.entryIndex<0||c.expected.operation!==undefined&&!['substitution','addition','omission','transposition','unresolved'].includes(c.expected.operation))throw Error(`Invalid contextual expectation: ${c.id}`);
 const r=run(doc(c.main,'main-text',`${c.id}:main`),doc(c.apparatus,'apparatus',`${c.id}:app`)),e=r.semantics.entries[c.entryIndex];
 if(!e)throw Error(`Missing contextual entry: ${c.id}`);
 const op=e.readings[0]?.operation;
 return {id:c.id,expected:c.expected,actual:targetObservation(e.lemma?.target),actualOperation:op?.state==='resolved'?op.selected.value:op?.state??'not-projected'};
});
report.contextualSynthetic={status:contextual.status,sha256:hash(read(contextualPath)),counts:scoreCases(contextualRows),operationCases:contextualRows.filter(r=>r.expected.operation!==undefined).length,operationMatches:contextualRows.filter(r=>r.expected.operation!==undefined&&r.expected.operation===r.actualOperation).length,rows:contextualRows};
// Advanced operation expectations include the reading's own target independently of the lemma.
const operationPath='benchmark/operations-cases.json',advanced=json(operationPath);validateCases(advanced);
const operationRows=advanced.cases.map(c=>{
 if(!Number.isSafeInteger(c.entryIndex)||c.entryIndex<0||typeof c.completePassage!=='boolean'||!c.expected.operationTarget||!['substitution','addition','omission','transposition','unresolved'].includes(c.expected.operation))throw Error(`Invalid operation expectation: ${c.id}`);
 const at=c.completePassage?{edition:profile.edition,work:'Genesis',chapter:'1',verse:'1'}:undefined;
 const r=run(doc(c.main,'main-text',`${c.id}:main`),doc(c.apparatus,'apparatus',`${c.id}:app`),at,c.completePassage?'complete-passage':undefined),e=r.semantics.entries[c.entryIndex];
 if(!e)throw Error(`Missing operation entry: ${c.id}`);
 const rd=e.readings[0],op=rd?.operation;
 return {id:c.id,expected:c.expected,actual:targetObservation(e.lemma?.target),actualOperation:op?.state==='resolved'?op.selected.value:op?.state??'not-projected',actualOperationTarget:targetObservation(rd?.target)};
});
report.operationsSynthetic={status:advanced.status,sha256:hash(read(operationPath)),counts:scoreCases(operationRows),operationCases:operationRows.length,operationMatches:operationRows.filter(r=>r.expected.operation===r.actualOperation).length,targetCounts:scoreCases(operationRows.map(r=>({expected:r.expected.operationTarget,actual:r.actualOperationTarget}))),rows:operationRows};
const referencePath='benchmark/reference-cases.json',referenceCases=json(referencePath);
report.referenceSynthetic={status:referenceCases.status,sha256:hash(read(referencePath)),...evaluateReferenceCases(referenceCases,profile)};
const setsPath='benchmark/witness-set-cases.json',sets=json(setsPath);
report.witnessSetSynthetic={status:sets.status,sha256:hash(read(setsPath)),...evaluateWitnessSetCases(sets,profile)};
if(!syntheticOnly){
 const inputs={};function pinned(p){const b=read(p);if(hash(b)!==manifest.hashes[p])throw Error(`Changed private input ${p}`);inputs[p]=hash(b);return b;}
 const mp='test-input/maintext/gen.txt',ap='test-input/apparatus/gen.txt';
 const m=indexDocument(doc(pinned(mp),'main-text',mp,true),profile),a=indexDocument(doc(pinned(ap),'apparatus',ap,true),profile);
 const records=[],entries=[],coordinates=[],skipped=[],states={},reasons={},operations={},operationTargets={},witnesses={},citations={},referenceCounts={},referenceRows=[],setCounts={},setRows=[],headerRows=[],remainderCounts={},remainderRows=[];
 const add=(o,k)=>o[k]=(o[k]??0)+1;
 function reading(r){add(operations,r.operation.state);if(r.target)add(operationTargets,`${r.operation.state==='resolved'?r.operation.selected.value:'unknown'}:${r.target.state}`);for(const w of r.attestations)add(witnesses,w.witness.state);for(const c of r.citations)add(citations,c.author.state);for(const s of r.subreadings)reading(s);}
 // Traverse every semantic evidence scope, including nested readings and counter/lemma-side evidence.
 // Exact source offsets and candidate IDs make the local report a review queue rather than a gold label set.
 function referenceRowsFor(value,record,base){
  if(!value||typeof value!=='object')return;
  if(Array.isArray(value)){for(const x of value)referenceRowsFor(x,record,base);return;}
  for(const [role,target] of [['witness',value.witness],['author',value.author],['work',value.work],['inherited-author',value.authorScope],['version-member',value.memberIdentity]]){
   if(!target||!value.span||typeof target.state!=='string')continue;
   const observed=referenceObservation(target);add(referenceCounts,`${role}:${observed[0]}`);if(observed.length>1)add(referenceCounts,`${role}:with-candidates`);
   referenceRows.push({record,role,start:base+value.span.start,end:base+value.span.end,actual:observed});
  }
  for(const x of value.remainders??[]){const s=x.witnessSet;add(remainderCounts,s.state);remainderRows.push({record,start:base+x.span.start,end:base+x.span.end,state:s.state,candidateCount:s.state==='resolved'?1:s.candidates.length});}
  if(value.witnessSet){const s=value.witnessSet,cs=s.state==='resolved'?[s.selected]:s.candidates,role=value.parts?'linked-set':'group-set';add(setCounts,`${role}:${s.state}`);if(cs.length)add(setCounts,`${role}:with-candidates`);if(cs.some(c=>c.value.complete))add(setCounts,`${role}:complete-candidate`);setRows.push({record,role,start:base+value.span.start,end:base+value.span.end,state:s.state,candidates:cs.map(c=>({complete:c.value.complete,members:c.value.members.map(m=>[m.witness.id.localId,m.qualification??null])}))});}
  if(value.availability){const s=value.availability,observed=referenceObservation(s);add(setCounts,`availability:${s.state}`);if(observed.length>1)add(setCounts,'availability:with-candidates');setRows.push({record,role:'availability',start:base+value.span.start,end:base+value.span.end,actual:observed});}
  for(const q of value.qualifications??[]){const observed=referenceObservation(q.meaning);add(referenceCounts,`qualification:${observed[0]}`);if(observed.length>1)add(referenceCounts,'qualification:with-candidates');referenceRows.push({record,role:'qualification',start:base+q.span.start,end:base+q.span.end,actual:observed});}
  if(value.author&&Array.isArray(value.ranges))for(const range of value.ranges)add(referenceCounts,`citation-locator:${range.unit}`);
  if(value.authorScope&&Array.isArray(value.ranges))for(const range of value.ranges)add(referenceCounts,`citation-locator:${range.unit}`);
  for(const k of ['readings','subreadings','lemmaEvidence','attestations','linkedAttestations','parts','versionExclusions','version','citations','workContinuations','counterEvidence','exclusions'])referenceRowsFor(value[k],record,base);
 }
 for(const [id,r] of a.records.entries()){
  if(r.section!==1||!['passage','continuation'].includes(r.kind))continue;
  if(!r.chapter||!r.verse||r.throughVerse){skipped.push({id,reason:'not-selectable-single-verse'});continue;}
  let s;try{s=selectPassage(m,a,id);}catch(e){skipped.push({id,reason:e.message});continue;}
  const passage={edition:profile.edition,work:a.work,chapter:r.chapter,verse:r.verse};
  const header=r.kopfleiste?{span:r.kopfleiste,text:sourceText(a.source,r.kopfleiste)}:undefined;
  const context={mode:'documents',association:r.association,passage,section:1,...(header?{kopfleiste:header}:{})};
  const res=run(s.mainText,s.apparatus,r.association==='explicit'?passage:undefined,r.association==='explicit'?'complete-passage':undefined,r.association==='explicit'?header:undefined);
  if(createInterchange(res,profile,[refs],context).status!=='valid')throw Error(`Invalid interchange at ${id}`);
  if(res.semantics.kopfleiste){const h=res.semantics.kopfleiste;headerRows.push({record:id,syntax:h.syntax,complete:h.complete,state:h.universe.state,terms:h.terms.map(t=>({start:t.span.start,end:t.span.end,notation:t.notation,raw:t.raw})),members:(h.universe.state==='resolved'?[h.universe.selected]:h.universe.candidates).map(c=>c.value.map(m=>[m.witness.id.localId,m.qualification??null,m.availability]))});}
  records.push({id,start:r.content.start,end:r.content.end,chapter:r.chapter,verse:r.verse,association:r.association});
  coordinates.push({record:id,main:s.mainText.parentSpan,apparatus:s.apparatus.parentSpan});
  for(const e of res.semantics.entries){
   const t=e.lemma?.target,actual=targetObservation(t),notation=e.lemma?.notation??'absent';add(states,`${notation}:${actual.state}`);
   if(t&&t.state!=='resolved')add(reasons,t.reason);
   entries.push({record:id,start:s.apparatus.parentSpan.start+e.span.start,end:s.apparatus.parentSpan.start+e.span.end,notation,actual,readingTargets:e.readings.map(rd=>targetObservation(rd.target)),readingSpans:e.readings.map(rd=>[s.apparatus.parentSpan.start+rd.span.start,s.apparatus.parentSpan.start+rd.span.end]),...(t&&t.state!=='resolved'?{reason:t.reason}:{})});
   for(const rd of e.readings)reading(rd);
   referenceRowsFor(e,id,s.apparatus.parentSpan.start);
  }
 }
 const cohortHash=hash(JSON.stringify(records));if(cohortHash!==manifest.recordCohortHash)throw Error(`Record cohort changed: ${cohortHash}`);
 report.corpus={status:'engine-observations-not-accuracy',inputs,cohortHash,recordCount:records.length,entryCount:entries.length,entryCohortHash:hash(JSON.stringify(entries.map(({record,start,end,notation})=>({record,start,end,notation})))),states,observationHash:hash(JSON.stringify(entries.map(e=>e.actual))),reasons,operations,operationTargets,operationObservationHash:hash(JSON.stringify(entries.map(e=>e.readingTargets))),directReadingWitnessIdentities:witnesses,readingCitationAuthors:citations,referenceObservations:{status:'engine-observations-not-accuracy',counts:referenceCounts,observationHash:hash(JSON.stringify(referenceRows)),rows:referenceRows},witnessSetObservations:{status:'engine-observations-not-accuracy',counts:setCounts,observationHash:hash(JSON.stringify(setRows)),rows:setRows,headerObservationHash:hash(JSON.stringify(headerRows)),headers:headerRows},remainderObservations:{status:'engine-observations-not-accuracy',counts:remainderCounts,observationHash:hash(JSON.stringify(remainderRows)),rows:remainderRows},skipped,records:coordinates,entries};
 if(compare)report.comparison=compareCorpora(json(`benchmark-results/${compare}`),report);
}
mkdirSync(new URL('benchmark-results/',root),{recursive:true});writeFileSync(new URL(`benchmark-results/${out}`,root),JSON.stringify(report,null,2)+'\n');
console.log(`Synthetic engineering expectations: ${report.synthetic.counts.fullMatches}/${rows.length}; false resolutions: ${report.synthetic.counts.falseResolved}. Not independent scholarly accuracy.`);
console.log(`Contextual engineering expectations: ${report.contextualSynthetic.counts.fullMatches}/${contextualRows.length}; operation matches: ${report.contextualSynthetic.operationMatches}/${report.contextualSynthetic.operationCases}.`);
console.log(`Advanced operation engineering expectations: ${report.operationsSynthetic.counts.fullMatches}/${operationRows.length}; operation matches: ${report.operationsSynthetic.operationMatches}/${operationRows.length}; operation targets: ${report.operationsSynthetic.targetCounts.fullMatches}/${operationRows.length}.`);
console.log(`Reference engineering expectations: ${report.referenceSynthetic.counts.fullMatches}/${report.referenceSynthetic.counts.cases}; observations: ${report.referenceSynthetic.counts.observationMatches}/${report.referenceSynthetic.counts.observations}; false resolutions: ${report.referenceSynthetic.counts.falseResolutions}.`);
console.log(`Witness-set engineering expectations: ${report.witnessSetSynthetic.counts.fullMatches}/${report.witnessSetSynthetic.counts.cases}; observations: ${report.witnessSetSynthetic.counts.observationMatches}/${report.witnessSetSynthetic.counts.observations}; false resolutions: ${report.witnessSetSynthetic.counts.falseResolutions}.`);
if(report.corpus)console.log(`Private Genesis: ${report.corpus.recordCount} records, ${report.corpus.entryCount} entries; ${JSON.stringify(report.corpus.states)}. Coverage only.`);
console.log(`Report: benchmark-results/${out}`);
