import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { idKey, makeSpan, sourceText, lookupReferenceCandidates } from '../dist/core/index.js';
const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const alpha = read('./fixtures/alpha.json'), beta = read('./fixtures/beta.json');
const document = { id: { edition: alpha.profile.edition, kind: 'source', localId: 's1' }, role: 'apparatus', text: 'α\u0313 𝔐\r\n', provenance: { origin: 'synthetic', rights: 'synthetic' }, formatting: { status: 'not-provided' } };
test('UTF-16 spans preserve combining marks, supplementary characters and CRLF', () => {
  const pieces = [[0,2],[2,3],[3,5],[5,7]].map(([start,end]) => sourceText(document,makeSpan(document,start,end)));
  assert.deepEqual(pieces,['α\u0313',' ','𝔐','\r\n']);
  assert.equal(pieces.join(''),document.text);
});
test('invalid boundaries and cross-document spans are rejected', () => {
  for (const [a,b] of [[4,5],[-1,0],[0,8],[2,1],[0.5,2],[NaN,2]]) assert.throws(()=>makeSpan(document,a,b),RangeError);
  assert.throws(()=>sourceText({...document,id:{...document.id,localId:'other'}},makeSpan(document,0,2)),RangeError);
});
test('edition-qualified keys distinguish editions, kinds and delimiters', () => {
  assert.notEqual(idKey(document.id),idKey({...document.id,edition:beta.profile.edition}));
  assert.notEqual(idKey(document.id),idKey({...document.id,kind:'witness'}));
  assert.notEqual(idKey({...document.id,kind:'a:b',localId:'c'}),idKey({...document.id,kind:'a',localId:'b:c'}));
  assert.equal(idKey(document.id),idKey(JSON.parse(JSON.stringify(document.id))));
});
test('same candidate lookup accepts profile-specific meaning for A; no implicit defaults', () => {
  assert.equal(lookupReferenceCandidates(alpha.profile,alpha.dataset,'A')[0].witness.kind,'manuscript');
  assert.equal(lookupReferenceCandidates(beta.profile,beta.dataset,'A')[0].witness.kind,'group');
  assert.deepEqual(lookupReferenceCandidates(alpha.profile,alpha.dataset,'a'),[]);
  assert.throws(()=>lookupReferenceCandidates(alpha.profile,beta.dataset,'A'));
  assert.throws(()=>lookupReferenceCandidates(alpha.profile,{...alpha.dataset,version:'other'},'A'));
});
test('draft Genesis assertions remain draft and fixture sets are separate', () => {
  const p=read('../profiles/drafts/genesis.json'), d=read('../profiles/drafts/genesis-references.json');
  assert.equal(p.status,'draft');
  assert.ok(d.assertions.every(a=>a.status==='draft' && ['unknown','edition-wide'].includes(a.scope.kind)));
  assert.equal(lookupReferenceCandidates(p,d,'Ios')[0].status,'draft');
  const dev=read('./fixtures/development.json'), held=read('./fixtures/held-out.json');
  assert.equal(dev.length,16); assert.equal(held.length,4);
  assert.equal(new Set([...dev,...held].map(f=>f.id)).size,20);
  assert.ok([...dev,...held].every(f=>f.status==='synthetic-candidate'));
});
