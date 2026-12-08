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
  assert.deepEqual([s.records,s.eligible,s.primary,s.provisional,s.unknown],[37,8365,7014,100,1251]);
  assert.equal(s.primary,baseline.corpus.currentRecognized);assert.equal(s.eligible,baseline.corpus.characters);assert.equal(s.provisional,baseline.recoveryCoverage.provisionalCharacters);
  assert.deepEqual([s.gapFragments,s.unmatchedGapFragments,s.primaryGapCharacters],[85,21,1351]);
  assert.equal(s.semanticScopeCounts['entries.lemma.target:resolved'],151);
  assert.equal(s.semanticCounts['operation:resolved'],sem.corpus.operations.resolved);
  assert.equal(s.semanticCounts['citation-locator:other'],sem.corpus.referenceObservations.counts['citation-locator:other']);
  assert.deepEqual([s.evidence.records,s.evidence.bindingEntries,s.evidence.consumptionConfiguredEntries,s.evidence.actualUseOccurrences,s.evidence.distinctActuallyUsedRecords],[746,115,106,601,74]);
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
  const docs='reference-data/sources/genesis/';for(const [file,digest] of Object.entries(r.configuration.evidenceFileHashes))assert.equal(hash(read(docs+file)),digest);
  assert.equal(r.catalogInventory.reduce((n,c)=>n+c.records.length,0),746);
  assert.equal(s.outsideCohort['App II outside-selected-App-I-cohort'].eligibleCharacters,5256);
  assert.notEqual(run('../gen.json').status,0);assert.notEqual(run('gen.json').status,0);
 }finally{for(const name of names)for(const ext of ['.json','.md'])rmSync(new URL(dir+name.replace('.json',ext),root),{force:true});}
});
