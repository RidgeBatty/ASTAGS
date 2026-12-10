import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {cleanBenchmarks} from '../scripts/clean-benchmarks.mjs';
import {reviewRepository} from '../scripts/review-repository.mjs';
const cwd=fileURLToPath(new URL('../',import.meta.url));
test('cleanup is opt-in and allowlisted, preserves history, unknown files, fixtures and links',async t=>{
  const root=mkdtempSync(join(tmpdir(),'astags-clean-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const dir=join(root,'benchmark-results');mkdirSync(dir);mkdirSync(join(root,'tests'));mkdirSync(join(root,'benchmark'));
  for(const name of ['benchmark-results/gen.json','benchmark-results/gen-diagnostics.md','benchmark-results/semantic-p01.json','benchmark-results/my-research.json','tests/fixture.test.mjs','benchmark/semantic-baseline.json'])writeFileSync(join(root,name),'123');
  let linked=false;try{symlinkSync(join(root,'tests/fixture.test.mjs'),join(dir,'gen-review.json'));linked=true;}catch(e){if(!['EPERM','EACCES','ENOSYS','ENOTSUP','EINVAL'].includes(e.code))throw e;}
  const opts={log:()=>{}};
  assert.deepEqual(await cleanBenchmarks(root,opts),{count:2,bytes:6});assert.ok(existsSync(join(dir,'gen.json')));
  assert.deepEqual(await cleanBenchmarks(root,{...opts,apply:true}),{count:2,bytes:6});
  assert.equal(existsSync(join(dir,'gen.json')),false);assert.ok(existsSync(join(dir,'semantic-p01.json')));
  assert.deepEqual(await cleanBenchmarks(root,{...opts,apply:true,includeHistorical:true}),{count:1,bytes:3});
  for(const name of ['benchmark-results/my-research.json','tests/fixture.test.mjs','benchmark/semantic-baseline.json',...(linked?['benchmark-results/gen-review.json']:[])])assert.equal(readFileSync(join(root,name),'utf8'),'123');
  assert.deepEqual(await cleanBenchmarks(root,{...opts,apply:true}),{count:0,bytes:0});
});
test('journal quota is bounded and backup validates, never overwrites or truncates',async t=>{
  const root=mkdtempSync(join(tmpdir(),'astags-backup-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const journal=join(root,'notes.jsonl'),backup=join(root,'saved.jsonl');
  await assert.rejects(reviewRepository(journal,{maxBytes:1}).save({requestId:'test'},'hash'),/storage limit/);assert.equal(readFileSync(journal,'utf8'),'');
  const repo=reviewRepository(journal,{maxBytes:4096});await repo.save({requestId:'test',note:'<script> & Greek: λόγος'},'hash');const before=readFileSync(journal);
  const env={...process.env,ASTAGS_REVIEW_FILE:journal};const run=target=>execFileSync(process.execPath,['scripts/backup-reviews.mjs',target],{cwd,env,stdio:'pipe'});
  run(backup);assert.deepEqual(readFileSync(backup),before);assert.throws(()=>run(backup));assert.deepEqual(readFileSync(backup),before);
  writeFileSync(journal,'{"incomplete":');assert.throws(()=>run(join(root,'bad.jsonl')));assert.equal(existsSync(join(root,'bad.jsonl')),false);
});


test('corrupt UTF-8 in otherwise valid JSON cannot be silently replaced by append, export or backup',async t=>{
  const root=mkdtempSync(join(tmpdir(),'astags-utf8-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const journal=join(root,'notes.jsonl'),backup=join(root,'saved.jsonl');
  await reviewRepository(journal).save({requestId:'old',note:'REPLACE_ME'},'hash');
  const valid=readFileSync(journal),at=valid.indexOf('REPLACE_ME');assert.ok(at>=0);valid[at]=0xff;writeFileSync(journal,valid);
  await assert.rejects(reviewRepository(journal).save({requestId:'new'},'hash2'),/UTF-8|encoded data/i);
  const env={...process.env,ASTAGS_REVIEW_FILE:journal};
  assert.throws(()=>execFileSync(process.execPath,['scripts/export-reviews.mjs','--jsonl'],{cwd,env,stdio:'pipe'}));
  assert.throws(()=>execFileSync(process.execPath,['scripts/backup-reviews.mjs',backup],{cwd,env,stdio:'pipe'}));
  assert.equal(existsSync(backup),false);assert.deepEqual(readFileSync(journal),valid);
});
