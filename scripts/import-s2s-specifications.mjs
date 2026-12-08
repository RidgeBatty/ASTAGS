// Offline source conversion only. This is the S2S export format, not a
// critical-apparatus parser or a general-purpose CSV parser.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const columns = ['ID', 'Specification', 'SpecOrder', 'SpecShort', 'Excludes1', 'Excludes2', 'Superscript', 'Parenthesis', 'Complement1', 'Complement2', 'SpcShtMnem', 'Explanation'];
const referenceFields = ['Excludes1', 'Excludes2', 'Complement1', 'Complement2'];

export function convertSpecifications(text) {
  const lines = text.replace(/^\uFEFF/u, '').split(/\r?\n/u);
  if (lines.at(-1) === '') lines.pop();
  if (lines.shift() !== columns.map(key => `"${key}"`).join(';')) throw Error('Unexpected S2S specification header');
  const rows = lines.map((line, i) => {
    const bad = () => Error(`Unexpected S2S export format at line ${i + 2}`);
    const values = [];
    // Quoted HTML entities contain semicolons. Do not split on semicolons
    // inside the first eleven fields. The final Explanation column in this
    // exporter contains literal, sometimes unescaped, double quotes.
    let rest = line;
    for (let j = 0; j < columns.length - 1; j++) {
      const field = /^(?:"([^"]*)"|([^;"\r\n]*));/u.exec(rest);
      if (!field) throw bad();
      const raw = field[1] ?? field[2];
      values.push(raw === 'null' ? null : raw);
      rest = rest.slice(field[0].length);
    }
    if (!rest.startsWith('"') || !rest.endsWith('"') || rest.length < 2) throw bad();
    values.push(rest.slice(1, -1));
    return Object.fromEntries(columns.map((key, j) => [key, values[j]]));
  });
  if (!rows.length) throw Error('Empty S2S specification export');
  const ids = new Set();
  for (const row of rows) {
    if (!/^[1-9]\d*$/u.test(row.ID ?? '') || ids.has(row.ID) || !row.Specification) throw Error(`Missing or duplicate specification identity: ${row.ID}`);
    ids.add(row.ID);
  }
  for (const row of rows) for (const key of referenceFields) {
    if (row[key] !== null && row[key] !== '0' && !ids.has(row[key])) throw Error(`Unknown specification reference ${row[key]} in ${row.ID}.${key}`);
  }
  return rows;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [input, output, ...extra] = process.argv.slice(2);
  if (!input || !output || extra.length) throw Error('Usage: node scripts/import-s2s-specifications.mjs INPUT.csv OUTPUT.json (output must not exist)');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(input));
  const rows = convertSpecifications(text);
  writeFileSync(output, JSON.stringify(rows, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  console.log(`Converted ${rows.length} S2S specification records; no operational mappings activated.`);
}
