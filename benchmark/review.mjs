import {readFileSync,writeFileSync} from 'node:fs';
import {reviewBenchmark,sha256} from './review-metrics.mjs';
import {ENGINE_VERSION} from '../dist/core/index.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url));
const json=p=>JSON.parse(read(p));
// Always invoked after the fresh benchmark by npm run review:benchmark.
const benchmark=json('benchmark-results/gen.json'), manifest=json('benchmark/manifest.json').gen;
for(const [field,file] of [['profile','profiles/drafts/genesis.json'],['references','profiles/drafts/genesis-references.json']])if(benchmark[field].sha256!==sha256(read(file)))throw Error('Stale benchmark profile or references; run npm run review:benchmark');
if(benchmark.cohortHash!==manifest.cohortHash||benchmark.recordCohortHash!==manifest.recordCohortHash||Object.entries(manifest.hashes).some(([p,h])=>benchmark.inputs[p]!==h||sha256(read(p))!==h)||benchmark.roleMapHash!==sha256(read('benchmark/genesis-roles.json')))throw Error('Stale benchmark inputs or role mapping');
if(benchmark.engine.id!==ENGINE_VERSION.id||benchmark.engine.version!==ENGINE_VERSION.version)throw Error('Stale benchmark engine; run npm run review:benchmark');
const source=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(read('test-input/apparatus/gen.txt'));
for(const row of benchmark.rows)if(row.pairStatus==='paired'&&source.slice(row.span.start,row.span.end)!==row.source)throw Error(`Benchmark row source mismatch: ${row.id}`);
const review={...reviewBenchmark(benchmark,json('benchmark/genesis-review-cases.json')),benchmarkSha256:sha256(read('benchmark-results/gen.json')),reviewCasesSha256:sha256(read('benchmark/genesis-review-cases.json'))};
writeFileSync(new URL('../benchmark-results/gen-review.json',import.meta.url),JSON.stringify(review,null,2)+'\n');
console.log('ASTAGS parity review — draft, not independent scholarly validation');
console.log(`Agreed: ${review.totals.agreement}; conflicts: ${review.totals.conflict}; legacy-only: ${review.totals['legacy-only']}; current-only: ${review.totals['current-only']}; neither: ${review.totals.neither}`);
for(const [k,v] of Object.entries(review.caseSummary))console.log(`${k}: ${v.cases} cases, ${v.characters} characters${k==='unresolved'?'':`; current ${v.currentMatching}, legacy ${v.legacyMatching} match draft roles`}`);
console.log(`Queue: ${review.queue.length} source spans. Report: benchmark-results/gen-review.json`);
