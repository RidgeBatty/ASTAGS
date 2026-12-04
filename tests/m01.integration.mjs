// Release-candidate snapshot gate, run only after regenerating the private reports.
// Unlike the evolving benchmark tests, this deliberately pins the accepted RC metrics.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {ENGINE_VERSION} from '../dist/core/index.js';
const root=new URL('../',import.meta.url);
const read=p=>readFileSync(new URL(p,root));
const hash=b=>createHash('sha256').update(b).digest('hex');
const json=p=>JSON.parse(read(p));

test('M01 structural snapshot regression on M02-P06e: fixed benchmark and review, no truncation, deterministic review',()=>{
 const benchPath='benchmark-results/gen.json',reviewPath='benchmark-results/gen-review.json';
 const b=json(benchPath),r=json(reviewPath),manifest=json('benchmark/manifest.json').gen;
 assert.equal(b.format,'astags-legacy-benchmark');assert.equal(b.version,'1');assert.equal(b.book,'gen');assert.equal(b.section,1);
 assert.deepEqual(b.engine,ENGINE_VERSION);assert.equal(b.profile.version,'0.20');assert.equal(b.references.version,'0.9');
 assert.equal(b.profile.sha256,hash(read('profiles/drafts/genesis.json')));
 assert.equal(b.references.sha256,hash(read('profiles/drafts/genesis-references.json')));
 assert.equal(b.roleMapHash,hash(read('benchmark/genesis-roles.json')));
 assert.equal(b.cohortHash,manifest.cohortHash);assert.equal(b.recordCohortHash,manifest.recordCohortHash);
 assert.deepEqual(b.inputs,manifest.hashes);for(const [p,h] of Object.entries(b.inputs))assert.equal(hash(read(p)),h);
 assert.deepEqual(b.scope.pairStatus,{paired:248,'no-source-match':6,'ambiguous-source':5});
 assert.deepEqual(b.scope.projectionStatus,{aligned:218,'not-subsequence':30});
 assert.deepEqual(b.characterRoles.totals,{characters:6317,legacy:5273,current:5803,both:4918,agree:4018,disagree:900,legacyOnly:355,currentOnly:885,neither:159});
 assert.deepEqual(b.completeGroups,{paired:248,legacyNoUnknown:108,currentUniqueComplete:221});
 // P06e adds primary roles without changing any previously classified role.
 assert.equal(b.recoveryCoverage.primaryCharacters,6801);assert.equal(b.recoveryCoverage.provisionalCharacters,100);assert.equal(b.recoveryCoverage.combinedCharacters,6901);
 assert.equal(b.recoveryCoverage.records.length,37);
 const recovery=b.recoveryCoverage.records.filter(x=>x.provisionalCharacters>0);assert.equal(recovery.length,1);
 const {primaryRoleRuns,...recoverySummary}=recovery[0];assert.deepEqual(recoverySummary,{id:30,chapter:'1',verse:'6',page:'76',association:'explicit',eligibleCharacters:172,primaryCharacters:20,provisionalCharacters:100,combinedCharacters:120,provisionalCompleteUnits:5,provisionalPartialUnits:1,provisionalUnsupportedUnits:1,failureReasons:{PARSE_FRAMING_GUARD:1,PARSE_FRAMING_DAMAGE:2,PARSE_FRAMING_CANDIDATE:6,PARSE_FRAMING_LOCAL_UNSUPPORTED:1}});
 assert.equal(b.corpus.records,37);assert.equal(b.corpus.characters,8365);assert.equal(b.corpus.currentRecognized,6801);assert.equal(b.corpus.sourcePreserved,true);assert.equal(b.corpus.fragments.incomplete??0,0);
 assert.equal(r.reviewStatus,'draft-not-independent-scholarly-review');assert.equal(r.benchmarkSha256,hash(read(benchPath)));assert.equal(r.reviewCasesSha256,hash(read('benchmark/genesis-review-cases.json')));
 assert.deepEqual(r.caseSummary,{'draft-expectation':{cases:30,characters:115,legacyMatching:6,currentMatching:112},unresolved:{cases:4,characters:12},granularity:{cases:1,characters:3,legacyMatching:3,currentMatching:3}});
 assert.deepEqual(r.queueSummary,{spans:931,characters:2299,anchoredCharacters:127,unanchoredCharacters:2172});
 const additions=json('benchmark/p06d-additions.json');
 const all=b.recoveryCoverage.records.flatMap(r=>r.primaryRoleRuns.flatMap(([a,z,role])=>Array.from({length:z-a},(_,i)=>[r.id,a+i,role])));
 const next=json('benchmark/p06e-additions.json');
 const isP06e=([id,o])=>next.addedPrimaryOffsetRuns.some(([rid,a,z])=>rid===id&&a<=o&&o<z);
 const p06d=all.filter(x=>!isP06e(x));
 assert.equal(all.length,6801);assert.equal(p06d.length,6532);assert.equal(hash(JSON.stringify(p06d)),next.previousPrimaryRoleHash);
 assert.equal(all.filter(isP06e).length,269);assert.equal(next.addedPrimaryOffsetRuns.reduce((n,[,a,z])=>n+z-a,0),269);
 const isNew=([id,o])=>additions.addedPrimaryOffsetRuns.some(([rid,a,z])=>rid===id&&a<=o&&o<z);
 assert.equal(p06d.length,6532);assert.equal(new Set(all.map(([id,o])=>`${id}:${o}`)).size,all.length);
 const prior=p06d.filter(x=>!isNew(x));assert.equal(prior.length,6067);assert.equal(hash(JSON.stringify(prior)),additions.previousPrimaryRoleHash);
 assert.equal(p06d.filter(isNew).length,465);assert.equal(additions.addedPrimaryOffsetRuns.reduce((n,[,a,z])=>n+z-a,0),465);
 const nowComplete=b.rows.filter(x=>x.currentComplete).map(x=>x.id);
 const complete=nowComplete.filter(id=>!next.newCompleteGroupIds.includes(id));
 assert.equal(complete.length,212);assert.equal(hash(JSON.stringify(complete)),next.previousCompleteGroupHash);
 assert.deepEqual(nowComplete.filter(id=>next.newCompleteGroupIds.includes(id)),next.newCompleteGroupIds);assert.equal(next.newCompleteGroupIds.length,9);
 const priorComplete=complete.filter(id=>!additions.newCompleteGroupIds.includes(id));
 assert.equal(priorComplete.length,198);assert.equal(hash(JSON.stringify(priorComplete)),additions.previousCompleteGroupHash);
 assert.deepEqual(complete.filter(id=>additions.newCompleteGroupIds.includes(id)),additions.newCompleteGroupIds);
 const before=read(reviewPath);const again=spawnSync(process.execPath,['benchmark/review.mjs'],{cwd:root,encoding:'utf8'});
 assert.equal(again.status,0,again.error?.message??again.stderr);assert.deepEqual(read(reviewPath),before);
 console.log('M02-P06e: 5803/6317 (91.86%), legacy 5273/6317 (83.47%); all prior classified roles retained.');
 console.log('Not a scholarly or public-release approval: independent review, redistribution rights/license and clean dependency installation remain separate gates.');
});
