import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {bindStructuralRoles,ingestUtf8,indexDocument,selectPassage,runSemanticWorkbench,reconstructSource,ENGINE_VERSION,DEFAULT_PARSE_LIMITS} from '../dist/core/index.js';
import {METRIC_VERSION,pairGroups,projectLegacy,currentRoles,compareRoles,chars,excluded} from './metrics.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const hash=x=>createHash('sha256').update(x).digest('hex');
const read=p=>readFileSync(path.join(root,p));
const json=p=>JSON.parse(read(p));
const manifest=json('benchmark/manifest.json');
const args=process.argv.slice(2);let book='gen',out='benchmark-results/gen.json';
for(let i=0;i<args.length;i++){if(args[i]==='--book'&&args[i+1])book=args[++i];else if(args[i]==='--out'&&args[i+1])out=args[++i];else if(args[i]==='--help'){console.log('npm run benchmark -- --book gen [--out benchmark-results/gen.json]\nPython 3 required for frozen XML adapter. Set PYTHON to override executable.');process.exit(0);}else throw Error(`Unknown or incomplete option: ${args[i]}`);}
if(book!=='gen')throw Error('Only Genesis apparatus I is benchmarked in P05; Isaiah requires its own edition profile.');
const cfg=manifest.gen;
const destination=path.resolve(root,out),dir=path.join(root,'benchmark-results');
if(path.dirname(destination)!==dir||path.extname(destination)!=='.json')throw Error('Output must be a .json file directly under benchmark-results/');
function pinned(p){let b;try{b=read(p);}catch(e){if(e.code!=='ENOENT')throw e;throw Error(`Missing private benchmark input: ${p}. Extract the private input overlay at the repository root (not into a wrapper folder). See benchmark/README.md.`);}if(hash(b)!==cfg.hashes[p])throw Error(`Unexpected input hash: ${p}; do not compare a changed corpus to this baseline.`);return b;}
const profile=json('profiles/drafts/genesis.json'),refs=json('profiles/drafts/genesis-references.json'),ruleRoles=json('benchmark/genesis-roles.json');
const structuralRolePath='profiles/drafts/genesis-structural-roles.json',structuralRoles=bindStructuralRoles(json(structuralRolePath),profile);
for(const rule of Object.keys(ruleRoles))if(!profile.grammar.rules.some(r=>r.name===rule))throw Error(`Benchmark role mapping references missing grammar rule: ${rule}`);
function doc(p,role){const r=ingestUtf8(pinned(p),{id:{edition:profile.edition,kind:'source',localId:p},role,provenance:{origin:p,rights:'restricted'},formatting:{status:'not-provided'}});if(r.status!=='complete')throw Error(`Invalid source: ${p}`);return r.source;}
const m=indexDocument(doc('test-input/maintext/gen.txt','main-text'),profile),a=indexDocument(doc('test-input/apparatus/gen.txt','apparatus'),profile);
const xml='test-input/legacy/output_gen.xml';pinned(xml);
const py=spawnSync(process.env.PYTHON??(process.platform==='win32'?'python':'python3'),[path.join(root,'benchmark/legacy.py'),path.join(root,xml)],{encoding:'utf8',maxBuffer:32*1024*1024});
if(py.error||py.status!==0)throw Error(`Legacy XML adapter failed: ${py.error?.message??py.stderr}`);
const legacy=JSON.parse(py.stdout);
const records=[], skipped=[];const runs=new Map();const recoveryCoverage={primaryCharacters:0,provisionalCharacters:0,combinedCharacters:0,records:[]};const corpus={records:0,characters:0,currentRecognized:0,fragments:{},sourcePreserved:true};
for(const [id,r] of a.records.entries()){
 if(r.section!==1||!['passage','continuation'].includes(r.kind))continue;
 if(!r.chapter||!r.verse||r.throughVerse){skipped.push({id,reason:'not-selectable-single-verse',start:r.content.start,end:r.content.end});continue;}
 let s;try{s=selectPassage(m,a,id);}catch(e){skipped.push({id,reason:e.message,start:r.content.start,end:r.content.end});continue;}
 const {mainText,apparatus}=s;const run=runSemanticWorkbench(mainText,apparatus,profile,[refs],r.association==='explicit'?{edition:profile.edition,work:a.work,chapter:r.chapter,verse:r.verse}:undefined,undefined,1,r.association==='explicit'?'complete-passage':undefined);const parse=run.syntax.apparatus;
 if(reconstructSource(apparatus,parse.tokens)!==apparatus.text||reconstructSource(mainText,run.syntax.mainTokens.tokens)!==mainText.text)throw Error(`Source reconstruction failed at record ${id}`);
 if(parse.fragments.map(f=>apparatus.text.slice(f.span.start,f.span.end)).join('')!==apparatus.text)throw Error(`Fragment coverage failed at record ${id}`);
 const roles=currentRoles(parse,ruleRoles,structuralRoles);runs.set(id,{s,run,roles});records.push({id,chapter:r.chapter,verse:r.verse,page:r.page,association:r.association,start:r.content.start,end:r.content.end,text:apparatus.text});
 corpus.records++;corpus.characters+=chars(apparatus.text).filter(x=>!excluded(x.c)).length;corpus.currentRecognized+=roles.size;
 for(const f of parse.fragments)corpus.fragments[f.status]=(corpus.fragments[f.status]??0)+1;
 // Alternative framing is a separate structural measurement, never merged into
 // the legacy role comparison or the established semantic benchmark.
 const provisional=parse.fragments.flatMap(f=>f.framingRecovery??[]);
 const candidateRoles=currentRoles({...parse,fragments:provisional},ruleRoles,structuralRoles);
 const additional=[...candidateRoles.keys()].filter(offset=>!roles.has(offset)).length;
 const eligible=chars(apparatus.text).filter(x=>!excluded(x.c)).length;
 recoveryCoverage.primaryCharacters+=roles.size;recoveryCoverage.provisionalCharacters+=additional;recoveryCoverage.combinedCharacters+=roles.size+additional;
 // Source-local, role-labeled runs permit exact earlier-cohort comparison without storing text.
 const primaryRoleRuns=[];for(const [offset,role] of [...roles].sort((a,b)=>a[0]-b[0])){const prev=primaryRoleRuns.at(-1);if(prev&&prev[1]===offset&&prev[2]===role)prev[1]++;else primaryRoleRuns.push([offset,offset+1,role]);}
 const failureReasons={};for(const d of parse.diagnostics)failureReasons[d.code]=(failureReasons[d.code]??0)+1;
 recoveryCoverage.records.push({id,chapter:r.chapter,verse:r.verse,page:r.page,association:r.association,eligibleCharacters:eligible,primaryCharacters:roles.size,provisionalCharacters:additional,combinedCharacters:roles.size+additional,primaryRoleRuns,provisionalCompleteUnits:provisional.filter(f=>f.status==='matched').length,provisionalPartialUnits:provisional.filter(f=>f.status==='unmatched'&&f.recovery?.some(x=>x.candidates.length===1)).length,provisionalUnsupportedUnits:provisional.filter(f=>['unmatched','ambiguous','incomplete'].includes(f.status)&&!f.recovery?.some(x=>x.candidates.length===1)).length,failureReasons});
}
const recordCohortHash=hash(JSON.stringify(records.map(({id,start,end,chapter,verse,association})=>({id,start,end,chapter,verse,association}))));
if(recordCohortHash!==cfg.recordCohortHash)throw Error(`Benchmark record cohort changed: ${recordCohortHash}`);
const paired=pairGroups(legacy,records);const cohort=paired.filter(g=>g.pairStatus==='paired').map(g=>({id:g.id,...g.candidates[0]}));
const cohortHash=hash(JSON.stringify(cohort));if(cohortHash!==cfg.cohortHash)throw Error(`Benchmark cohort changed: ${cohortHash}. Investigate alignment before comparing scores.`);
const pairStatus={},projectionStatus={},rows=[],total={},byRole={};let legacyComplete=0,currentComplete=0,allPairedCharacters=0,allPairedCurrent=0;
for(const g of paired){pairStatus[g.pairStatus]=(pairStatus[g.pairStatus]??0)+1;
 if(g.pairStatus!=='paired'){rows.push({id:g.id,pairStatus:g.pairStatus,comment:g.comment,candidates:g.candidates});continue;}
 const p=g.candidates[0], {s,run,roles}=runs.get(p.record),base=s.apparatus.parentSpan.start,lo=p.start-base,hi=p.end-base,source=s.apparatus.text.slice(lo,hi);
 const cur=new Map([...roles].filter(([o])=>o>=lo&&o<hi).map(([o,r])=>[o-lo,r]));
 const matching=run.syntax.apparatus.fragments.filter(f=>f.status==='matched'&&f.candidates.length===1&&s.apparatus.text.slice(f.span.start,f.span.end).trim()===source.trim()&&f.span.start<=lo&&f.span.end>=hi);
 const complete=matching.length===1; if(complete)currentComplete++;if(!g.unknownElements)legacyComplete++;
 const projection=projectLegacy(source,g.chunks);projectionStatus[projection.status]=(projectionStatus[projection.status]??0)+1;
 const counts=compareRoles(source,projection.roles,cur);allPairedCharacters+=counts.totals.characters;allPairedCurrent+=counts.totals.current;
 if(projection.status==='aligned'){for(const [k,v] of Object.entries(counts.totals))total[k]=(total[k]??0)+v;for(const [k,v] of Object.entries(counts.roles)){const x=byRole[k]??={legacy:0,current:0,agree:0};for(const field of Object.keys(x))x[field]+=v[field];}}
 const entry=run.semantics.entries.find(e=>e.span.start<=lo&&e.span.end>=hi);
 // Retain original pointer strings and current targets for inspection; ordinal conventions differ.
 rows.push({id:g.id,pairStatus:g.pairStatus,chapter:s.record.chapter,verse:s.record.verse,page:s.record.page,association:s.record.association,span:{start:p.start,end:p.end},source,legacyUnknownElements:g.unknownElements,legacyComplete:!g.unknownElements,currentComplete:complete,projection:{status:projection.status,mapped:projection.mapped,output:projection.output},currentRecognized:counts.totals.current,eligibleCharacters:counts.totals.characters,legacyChunks:g.chunks,counts:projection.status==='aligned'?counts.totals:null,roles:projection.status==='aligned'?counts.roles:null,disagreements:projection.status==='aligned'?counts.disagreements.map(d=>({...d,originalOffset:p.start+d.offset})):[],legacyPointers:g.pointers,currentLemma:entry?.lemma?.target??null,diagnostics:run.diagnostics.filter(d=>!d.span||d.span.source.localId===s.apparatus.id.localId&&d.span.start<hi&&d.span.end>lo).map(d=>({code:d.code,message:d.message,span:d.span}))});
}
const result={format:'astags-legacy-benchmark',version:METRIC_VERSION,book,section:1,coordinateUnit:'UTF-16 half-open spans; coverage counts Unicode scalar values',engine:ENGINE_VERSION,profile:{id:profile.id,version:profile.version,sha256:hash(read('profiles/drafts/genesis.json'))},references:{id:refs.id,version:refs.version,sha256:hash(read('profiles/drafts/genesis-references.json'))},roleMapHash:hash(read('benchmark/genesis-roles.json')),structuralRoleProjection:{id:structuralRoles.id,version:structuralRoles.version,sha256:hash(read(structuralRolePath))},limits:DEFAULT_PARSE_LIMITS,inputs:cfg.hashes,cohortHash,recordCohortHash,scope:{legacyGroups:legacy.length,pairStatus,projectionStatus,skipped,allPairedCharacters,allPairedCurrent},corpus,recoveryCoverage,completeGroups:{paired:cohort.length,legacyNoUnknown:legacyComplete,currentUniqueComplete:currentComplete},characterRoles:{totals:total,byRole},rows};
// Reports remain local, separate from inputs.
mkdirSync(dir,{recursive:true});writeFileSync(destination,JSON.stringify(result,null,2)+'\n');
const pct=(n,d)=>d?`${(100*n/d).toFixed(2)}%`:'n/a';
console.log(`ASTAGS legacy benchmark v${METRIC_VERSION} — Genesis apparatus I\nLegacy groups: ${legacy.length}; paired: ${cohort.length}; projection: ${JSON.stringify(projectionStatus)}\nPairing: ${JSON.stringify(pairStatus)}\nCohort SHA-256: ${cohortHash}\nComplete groups (proxy): legacy ${legacyComplete}/${cohort.length}; current ${currentComplete}/${cohort.length}\nComparable character coverage: legacy ${total.legacy}/${total.characters} (${pct(total.legacy,total.characters)}); current ${total.current}/${total.characters} (${pct(total.current,total.characters)})\nRole agreement on jointly classified characters: ${total.agree}/${total.both} (${pct(total.agree,total.both)})\nAll selected records: ${corpus.records}; current role coverage ${corpus.currentRecognized}/${corpus.characters} (${pct(corpus.currentRecognized,corpus.characters)})\nProvisional framing: +${recoveryCoverage.provisionalCharacters} candidate characters; combined structural recognition ${recoveryCoverage.combinedCharacters}/${corpus.characters} (${pct(recoveryCoverage.combinedCharacters,corpus.characters)}). Not established semantic evidence.\nCoverage/agreement are NOT scholarly accuracy. Unaligned and unpaired cases reported separately.\nReport: ${path.relative(root,destination)}`);
