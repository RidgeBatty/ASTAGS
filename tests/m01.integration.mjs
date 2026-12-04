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

test('M01 structural snapshot regression on M02-P06: fixed benchmark and review, no truncation, deterministic review',()=>{
 const benchPath='benchmark-results/gen.json',reviewPath='benchmark-results/gen-review.json';
 const b=json(benchPath),r=json(reviewPath),manifest=json('benchmark/manifest.json').gen;
 assert.equal(b.format,'astags-legacy-benchmark');assert.equal(b.version,'1');assert.equal(b.book,'gen');assert.equal(b.section,1);
 assert.deepEqual(b.engine,ENGINE_VERSION);assert.equal(b.profile.version,'0.18');assert.equal(b.references.version,'0.9');
 assert.equal(b.profile.sha256,hash(read('profiles/drafts/genesis.json')));
 assert.equal(b.references.sha256,hash(read('profiles/drafts/genesis-references.json')));
 assert.equal(b.roleMapHash,hash(read('benchmark/genesis-roles.json')));
 assert.equal(b.cohortHash,manifest.cohortHash);assert.equal(b.recordCohortHash,manifest.recordCohortHash);
 assert.deepEqual(b.inputs,manifest.hashes);for(const [p,h] of Object.entries(b.inputs))assert.equal(hash(read(p)),h);
 assert.deepEqual(b.scope.pairStatus,{paired:248,'no-source-match':6,'ambiguous-source':5});
 assert.deepEqual(b.scope.projectionStatus,{aligned:218,'not-subsequence':30});
 assert.deepEqual(b.characterRoles.totals,{characters:6317,legacy:5273,current:5364,both:4550,agree:3857,disagree:693,legacyOnly:723,currentOnly:814,neither:230});
 assert.deepEqual(b.completeGroups,{paired:248,legacyNoUnknown:108,currentUniqueComplete:198});
 // P06c is an additive provisional syntax ledger; all earlier structural metrics stay frozen.
 assert.equal(b.recoveryCoverage.primaryCharacters,6067);assert.equal(b.recoveryCoverage.provisionalCharacters,100);assert.equal(b.recoveryCoverage.combinedCharacters,6167);
 assert.equal(b.recoveryCoverage.records.length,37);
 const recovery=b.recoveryCoverage.records.filter(x=>x.provisionalCharacters>0);assert.equal(recovery.length,1);
 assert.deepEqual(recovery[0],{id:30,chapter:'1',verse:'6',page:'76',association:'explicit',eligibleCharacters:172,primaryCharacters:20,provisionalCharacters:100,combinedCharacters:120,provisionalCompleteUnits:5,provisionalPartialUnits:1,provisionalUnsupportedUnits:1,failureReasons:{PARSE_FRAMING_GUARD:1,PARSE_FRAMING_DAMAGE:2,PARSE_FRAMING_CANDIDATE:6,PARSE_FRAMING_LOCAL_UNSUPPORTED:1}});
 assert.equal(b.corpus.records,37);assert.equal(b.corpus.characters,8365);assert.equal(b.corpus.currentRecognized,6067);assert.equal(b.corpus.sourcePreserved,true);assert.equal(b.corpus.fragments.incomplete??0,0);
 assert.equal(r.reviewStatus,'draft-not-independent-scholarly-review');assert.equal(r.benchmarkSha256,hash(read(benchPath)));assert.equal(r.reviewCasesSha256,hash(read('benchmark/genesis-review-cases.json')));
 assert.deepEqual(r.caseSummary,{'draft-expectation':{cases:30,characters:115,legacyMatching:6,currentMatching:109},unresolved:{cases:4,characters:12},granularity:{cases:1,characters:3,legacyMatching:3,currentMatching:3}});
 assert.deepEqual(r.queueSummary,{spans:991,characters:2460,anchoredCharacters:130,unanchoredCharacters:2330});
 const before=read(reviewPath);const again=spawnSync(process.execPath,['benchmark/review.mjs'],{cwd:root,encoding:'utf8'});
 assert.equal(again.status,0,again.error?.message??again.stderr);assert.deepEqual(read(reviewPath),before);
 console.log('M01 structural metrics retained on M02-P06: 5364/6317 (84.91%), legacy 5273/6317 (83.47%); 693 disagreements.');
 console.log('Not a scholarly or public-release approval: independent review, redistribution rights/license and clean dependency installation remain separate gates.');
});
