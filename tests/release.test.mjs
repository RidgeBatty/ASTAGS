import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ENGINE_VERSION} from '../dist/core/index.js';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('engine marker, technical UI provenance and notes identify the same engine checkpoint',()=>{
  const marker=JSON.parse(read('BUILD.json')),pkg=JSON.parse(read('package.json'));
  assert.ok(Number.isSafeInteger(marker.build)&&marker.build>0);
  assert.equal(marker.baseBuild,marker.build-1);
  assert.equal(typeof marker.summary,'string');assert.ok(marker.summary.trim());
  assert.equal(marker.releaseNotes,`docs/builds/${marker.build}.md`);
  assert.ok(read(marker.releaseNotes).startsWith(`# Build ${marker.build} — `));
  assert.equal(ENGINE_VERSION.version,`${pkg.version}+build.${marker.build}`);
  const labels=[...read('web/index.html').matchAll(/class="hint engine-version">Engine: Build (\d+) ·/g)];
  assert.equal(labels.length,1);assert.equal(Number(labels[0][1]),marker.build);
});
