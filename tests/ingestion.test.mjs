import test from 'node:test';
import assert from 'node:assert/strict';
import { ingestUtf8, ingestText } from '../dist/core/index.js';
const metadata = { id: { edition: { id: 'synthetic', version: '1' }, kind: 'source', localId: 'revision-1' }, role: 'apparatus', provenance: { origin: 'synthetic', rights: 'synthetic', locator: 'test' }, formatting: { status: 'not-provided' } };
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
test('UTF-8 ingestion preserves BOM, CRLF, NUL, Greek marks and supplementary code points and snapshots bytes', () => {
  const text = '\ufeffα\u0313\u0301\r\n𝔐\u0000\u00a0';
  const bytes = encoder.encode(text);
  const result = ingestUtf8(bytes, metadata);
  assert.equal(result.status, 'complete');
  assert.equal(result.source.text, text);
  assert.deepEqual(result.source.provenance, metadata.provenance);
  assert.deepEqual(result.original.bytes, encoder.encode(result.source.text));
  bytes.fill(0);
  assert.deepEqual(result.original.bytes, encoder.encode(text));
  assert.equal(result.source.formatting.status, 'not-provided');
});
test('malformed UTF-8 rejected with first sequence offset and retained original bytes', () => {
  for (const bad of [[0x80], [0xc0, 0x80], [0xc1, 0xbf], [0xc2], [0xc2, 0x20], [0xe0, 0x80, 0x80], [0xed, 0xa0, 0xb5], [0xf0, 0x80, 0x80, 0x80], [0xf4, 0x90, 0x80, 0x80], [0xf5, 0x80, 0x80, 0x80], [0xff], [0xe2, 0x82], [0xf0, 0x90, 0x80]]) {
    const bytes = Uint8Array.from([0x61, 0x62, ...bad]);
    const result = ingestUtf8(bytes, metadata);
    assert.equal(result.status, 'failed', String(bad));
    assert.equal(result.source, undefined);
    assert.equal(result.diagnostics[0].code, 'INGEST_INVALID_UTF8');
    assert.equal(result.diagnostics[0].byteOffset, 2);
    assert.deepEqual(result.original.bytes, bytes);
    assert.deepEqual(result.metadata, metadata);
    assert.notEqual(result.metadata, metadata);
  }
});
test('UTF-8 decoder agrees with native fatal decoder for generated valid and invalid samples', () => {
  let seed = 0x483a921b;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  const verify = bytes => {
    const result = ingestUtf8(bytes, metadata);
    let expected;
    try { expected = decoder.decode(bytes); } catch { assert.equal(result.status, 'failed'); return; }
    assert.equal(result.status, 'complete');
    assert.equal(result.source.text, expected);
    assert.deepEqual(encoder.encode(result.source.text), bytes);
  };
  for (const cp of [0, 0x7f, 0x80, 0x7ff, 0x800, 0xd7ff, 0xe000, 0xffff, 0x10000, 0x10ffff]) verify(encoder.encode(String.fromCodePoint(cp)));
  for (let i = 0; i < 2048; i++) {
    verify(Uint8Array.from({ length: next() % 17 }, () => next() >>> 24));
    const cp = next() % 0x110000;
    if (cp < 0xd800 || cp > 0xdfff) verify(encoder.encode(String.fromCodePoint(cp)));
  }
  verify(new Uint8Array());
});
test('pasted text is not assigned fabricated bytes; unpaired surrogates rejected', () => {
  const result = ingestText('α\r\n\ufeff𝔐', metadata);
  assert.equal(result.status, 'complete');
  assert.deepEqual(result.original, { kind: 'text', text: 'α\r\n\ufeff𝔐' });
  for (const text of ['a\ud800', 'a\udc00', 'a\ud800x']) {
    const bad = ingestText(text, metadata);
    assert.equal(bad.status, 'failed');
    assert.equal(bad.diagnostics[0].utf16Offset, 1);
    assert.equal(bad.original.text, text);
  }
});
test('provided formatting and absence of formatting are distinct; offsets validated without altering source', () => {
  const runs = [{ start: 0, end: 1, kind: 'italic' }, { start: 1, end: 3, kind: 'superscript' }];
  const result = ingestText('A𝔐', { ...metadata, formatting: { status: 'provided', runs } });
  assert.equal(result.status, 'complete');
  assert.deepEqual(result.source.formatting, { status: 'provided', runs });
  runs[0].end = 3;
  assert.equal(result.source.formatting.runs[0].end, 1);
  assert.deepEqual(ingestText('', { ...metadata, formatting: { status: 'provided', runs: [] } }).source.formatting, { status: 'provided', runs: [] });
  for (const [start, end] of [[1, 2], [2, 3], [0, 0], [0, 4], [-1, 1], [1, 0], [0.5, 1]]) {
    const bad = ingestText('A𝔐', { ...metadata, formatting: { status: 'provided', runs: [{ start, end, kind: 'italic' }] } });
    assert.equal(bad.status, 'failed');
    assert.equal(bad.diagnostics[0].code, 'INGEST_FORMAT_SPAN');
  }
});
