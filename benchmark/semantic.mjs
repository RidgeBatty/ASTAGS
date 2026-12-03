import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {ingestText,ingestUtf8,indexDocument,selectPassage,runSemanticWorkbench,reconstructSource,createInterchange,ENGINE_VERSION,DEFAULT_PARSE_LIMITS} from '../dist/core/index.js';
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
function run(main,app,at,scope){
 const r=runSemanticWorkbench(main,app,profile,[refs],at,undefined,1,scope);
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
if(!syntheticOnly){
 const inputs={};function pinned(p){const b=read(p);if(hash(b)!==manifest.hashes[p])throw Error(`Changed private input ${p}`);inputs[p]=hash(b);return b;}
 const mp='test-input/maintext/gen.txt',ap='test-input/apparatus/gen.txt';
 const m=indexDocument(doc(pinned(mp),'main-text',mp,true),profile),a=indexDocument(doc(pinned(ap),'apparatus',ap,true),profile);
 const records=[],entries=[],coordinates=[],skipped=[],states={},reasons={},operations={},operationTargets={},witnesses={},citations={};
 const add=(o,k)=>o[k]=(o[k]??0)+1;
 function reading(r){add(operations,r.operation.state);if(r.target)add(operationTargets,`${r.operation.state==='resolved'?r.operation.selected.value:'unknown'}:${r.target.state}`);for(const w of r.attestations)add(witnesses,w.witness.state);for(const c of r.citations)add(citations,c.author.state);for(const s of r.subreadings)reading(s);}
 for(const [id,r] of a.records.entries()){
  if(r.section!==1||!['passage','continuation'].includes(r.kind))continue;
  if(!r.chapter||!r.verse||r.throughVerse){skipped.push({id,reason:'not-selectable-single-verse'});continue;}
  let s;try{s=selectPassage(m,a,id);}catch(e){skipped.push({id,reason:e.message});continue;}
  const passage={edition:profile.edition,work:a.work,chapter:r.chapter,verse:r.verse};
  const context={mode:'documents',association:r.association,passage,section:1};
  const res=run(s.mainText,s.apparatus,r.association==='explicit'?passage:undefined,r.association==='explicit'?'complete-passage':undefined);
  if(createInterchange(res,profile,[refs],context).status!=='valid')throw Error(`Invalid interchange at ${id}`);
  records.push({id,start:r.content.start,end:r.content.end,chapter:r.chapter,verse:r.verse,association:r.association});
  coordinates.push({record:id,main:s.mainText.parentSpan,apparatus:s.apparatus.parentSpan});
  for(const e of res.semantics.entries){
   const t=e.lemma?.target,actual=targetObservation(t),notation=e.lemma?.notation??'absent';add(states,`${notation}:${actual.state}`);
   if(t&&t.state!=='resolved')add(reasons,t.reason);
   entries.push({record:id,start:s.apparatus.parentSpan.start+e.span.start,end:s.apparatus.parentSpan.start+e.span.end,notation,actual,readingTargets:e.readings.map(rd=>targetObservation(rd.target)),...(t&&t.state!=='resolved'?{reason:t.reason}:{})});
   for(const rd of e.readings)reading(rd);
  }
 }
 const cohortHash=hash(JSON.stringify(records));if(cohortHash!==manifest.recordCohortHash)throw Error(`Record cohort changed: ${cohortHash}`);
 report.corpus={status:'engine-observations-not-accuracy',inputs,cohortHash,recordCount:records.length,entryCount:entries.length,entryCohortHash:hash(JSON.stringify(entries.map(({record,start,end,notation})=>({record,start,end,notation})))),states,observationHash:hash(JSON.stringify(entries.map(e=>e.actual))),reasons,operations,operationTargets,operationObservationHash:hash(JSON.stringify(entries.map(e=>e.readingTargets))),directReadingWitnessIdentities:witnesses,readingCitationAuthors:citations,skipped,records:coordinates,entries};
 if(compare)report.comparison=compareCorpora(json(`benchmark-results/${compare}`),report);
}
mkdirSync(new URL('benchmark-results/',root),{recursive:true});writeFileSync(new URL(`benchmark-results/${out}`,root),JSON.stringify(report,null,2)+'\n');
console.log(`Synthetic engineering expectations: ${report.synthetic.counts.fullMatches}/${rows.length}; false resolutions: ${report.synthetic.counts.falseResolved}. Not independent scholarly accuracy.`);
console.log(`Contextual engineering expectations: ${report.contextualSynthetic.counts.fullMatches}/${contextualRows.length}; operation matches: ${report.contextualSynthetic.operationMatches}/${report.contextualSynthetic.operationCases}.`);
console.log(`Advanced operation engineering expectations: ${report.operationsSynthetic.counts.fullMatches}/${operationRows.length}; operation matches: ${report.operationsSynthetic.operationMatches}/${operationRows.length}; operation targets: ${report.operationsSynthetic.targetCounts.fullMatches}/${operationRows.length}.`);
if(report.corpus)console.log(`Private Genesis: ${report.corpus.recordCount} records, ${report.corpus.entryCount} entries; ${JSON.stringify(report.corpus.states)}. Coverage only.`);
console.log(`Report: benchmark-results/${out}`);
