import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convertSpecifications } from '../scripts/import-s2s-specifications.mjs';
const header = '"ID";"Specification";"SpecOrder";"SpecShort";"Excludes1";"Excludes2";"Superscript";"Parenthesis";"Complement1";"Complement2";"SpcShtMnem";"Explanation"';
const row1 = '1;"*";10;"*";"null";"0";"1";0;2;0;"null";"Original hand"';
const row2 = '2;"c&nbsp;pr&nbsp;m";20;"p";"null";"null";"1";0;1;0;"p";""Correxit prima manus"; use with other spec\'s."';
const input = (...rows) => '\uFEFF' + [header, ...rows, ''].join('\r\n');

test('S2S offline conversion preserves field contents, null/zero distinction and references', () => {
  const [a, b] = convertSpecifications(input(row1, row2));
  assert.equal(a.ID, '1');
  assert.equal(a.Excludes1, null);
  assert.equal(a.Excludes2, '0');
  assert.equal(a.Complement1, b.ID);
  assert.equal(b.Specification, 'c&nbsp;pr&nbsp;m');
  assert.equal(b.Explanation, '"Correxit prima manus"; use with other spec\'s.');
  assert.equal(Object.keys(b).length, 12);
});
test('S2S offline conversion rejects dangling references, duplicate IDs and invalid rows', () => {
  assert.throws(() => convertSpecifications(input(row1)), /Unknown specification reference/);
  assert.throws(() => convertSpecifications(input(row1, row1, row2)), /duplicate specification identity/);
  assert.throws(() => convertSpecifications(input(row1, row2.slice(0, -1))), /Unexpected S2S export format/);
  assert.throws(() => convertSpecifications('ID;Specification\n1;*'), /Unexpected S2S specification header/);
});
