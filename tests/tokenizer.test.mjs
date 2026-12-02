import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ingestText, ingestUtf8, tokenize, reconstructSource, loadLexicalProfile, validateLexicalProfile, idKey, sourceText } from '../dist/core/index.js';
const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const genesis = read('../profiles/drafts/genesis.json');
const alpha = read('./fixtures/alpha.json').profile, beta = read('./fixtures/beta.json').profile;
const metadata = (profile, localId = 'revision-1', role = 'apparatus') => ({ id: { edition: profile.edition, kind: 'source', localId }, role, provenance: { origin: 'synthetic', rights: 'synthetic' }, formatting: { status: 'not-provided' } });
function source(text, profile = genesis, localId, role) {
  const result = ingestText(text, metadata(profile, localId, role));
  assert.equal(result.status, 'complete');
  return result.source;
}
function run(text, profile = genesis) {
  const doc = source(text, profile);
  const result = tokenize(doc, profile);
  assert.notEqual(result.status, 'failed');
  assert.equal(reconstructSource(doc, result.tokens), text);
  for (const token of result.tokens) {
    assert.equal(sourceText(doc, token.span), token.raw);
    assert.deepEqual(token.comparison[0].source, token.span);
  }
  return result;
}
const summary = result => result.tokens.map(t => [t.raw, t.kind]);
test('lexical classes are neutral: citation and witness numerals remain numbers; Greek/Latin words remain words', () => {
  assert.deepEqual(summary(run('λόγος] ῥῆμα 11; φωνή Ios I 19')), [['λόγος','word'],[']','separator'],[' ','whitespace'],['ῥῆμα','word'],[' ','whitespace'],['11','number'],[';','punctuation'],[' ','whitespace'],['φωνή','word'],[' ','whitespace'],['Ios','word'],[' ','whitespace'],['I','word'],[' ','whitespace'],['19','number']]);
  assert.deepEqual(summary(run('αA١٢3')), [['α','word'],['A','word'],['١٢3','number']]);
});
test('profile-selected delimiters and classes: no Genesis fallback in synthetic profiles', () => {
  assert.deepEqual(summary(run('α]β:A', alpha)), [['α','word'],[']','separator'],['β','word'],[':','unknown'],['A','unknown']]);
  assert.deepEqual(summary(run('α]β:A', beta)), [['α','word'],[']','unknown'],['β','word'],[':','separator'],['A','unknown']]);
  assert.equal(tokenize(source('α', alpha), beta).diagnostics[0].code, 'LEX_EDITION_MISMATCH');
});
test('longest match wins and profile order breaks ties; literal matching is exact raw spelling', () => {
  const literals = [{ id:'short', tokenKind:'short', match:{kind:'literal',value:'|'} }, { id:'long',tokenKind:'long',match:{kind:'literal',value:'||'} }, { id:'A',tokenKind:'letter-a',match:{kind:'literal',value:'A'} }, { id:'latin',tokenKind:'latin',match:{kind:'class',value:'latin'} }];
  const profile = { ...alpha, lexicalRules: literals };
  assert.deepEqual(summary(run('|||A',profile)), [['||','long'],['|','short'],['A','letter-a']]);
  assert.deepEqual(summary(run('AB',profile)), [['AB','latin']]);
  assert.deepEqual(summary(run('A',{...profile,lexicalRules:[...literals].reverse()})), [['A','latin']]);
  assert.deepEqual(summary(run('α\u0301',{...alpha,normalization:{unicode:'NFC'},lexicalRules:[{id:'composed',tokenKind:'literal',match:{kind:'literal',value:'ά'}}]})), [['α','unknown'],['\u0301','unknown']]);
});
test('Greek/Latin combining marks remain attached; normalization maps to raw token spans, never changes text', () => {
  const text = 'α\u0313\u0301 É e\u0301 \u0301';
  const result = run(text);
  assert.deepEqual(summary(result), [['α\u0313\u0301','word'],[' ','whitespace'],['É','word'],[' ','whitespace'],['e\u0301','word'],[' ','whitespace'],['\u0301','combining-mark']]);
  assert.deepEqual(result.tokens.map(t=>t.comparison[0].text), ['ἄ',' ','É',' ','é',' ','\u0301']);
  assert.equal(result.tokens[0].span.end, 3);
  assert.equal(run('ἄ', {...genesis,normalization:{unicode:'NFD'}}).tokens[0].comparison[0].text,'α\u0313\u0301');
  assert.equal(run('α\u0313\u0301',{...genesis,normalization:{unicode:'none'}}).tokens[0].comparison[0].text,'α\u0313\u0301');
});
test('whitespace, BOM, prime, dash, and punctuation variants preserved exactly', () => {
  const text = '\ufeff\t\r\n\u00a0-–—‒−´’\'′||*✱';
  const result = run(text);
  assert.equal(result.status,'complete');
  assert.deepEqual(result.tokens.map(t=>t.raw), ['\ufeff','\t\r\n\u00a0','-','–','—','‒','−','´','’',"'",'′','||','*','✱']);
  assert.deepEqual(result.tokens.map(t=>t.comparison[0].text), result.tokens.map(t=>t.raw));
});
test('unknown Unicode scalar values are retained and get source-linked warnings without semantic guesses', () => {
  const result = run('𝔐🙂※\u0000');
  assert.equal(result.status,'partial');
  assert.deepEqual(summary(result), [['𝔐','symbol'],['🙂','unknown'],['※','unknown'],['\u0000','unknown']]);
  assert.deepEqual(result.diagnostics.map(d=>[d.code,d.severity,d.span.start,d.span.end]), [['LEX_UNKNOWN','warning',2,4],['LEX_UNKNOWN','warning',4,5],['LEX_UNKNOWN','warning',5,6]]);
  assert.equal(result.tokens[1].ruleId,undefined);
});
test('all 16 development and 4 separate evaluation candidates reconstruct both input roles byte-for-byte', () => {
  for (const fixture of [...read('./fixtures/development.json'),...read('./fixtures/held-out.json')]) {
    for (const [role,text] of [['apparatus',fixture.apparatus],['main-text',fixture.mainText]]) {
      const bytes = new TextEncoder().encode(text);
      const ingested = ingestUtf8(bytes,metadata(genesis,`${fixture.id}:${role}`,role));
      assert.equal(ingested.status,'complete');
      const result = tokenize(ingested.source,genesis);
      assert.notEqual(result.status,'failed');
      assert.deepEqual(new TextEncoder().encode(reconstructSource(ingested.source,result.tokens)),bytes,`${fixture.id}:${role}`);
    }
  }
});
test('determinism, source revision/profile identity, and complete empty input', () => {
  const doc = source('α] 𝔐');
  const a = tokenize(doc,genesis), b = tokenize(doc,JSON.parse(JSON.stringify(genesis)));
  assert.deepEqual(a,b);
  assert.equal(new Set(a.tokens.map(t=>idKey(t.id))).size,a.tokens.length);
  assert.notEqual(idKey(a.tokens[0].id),idKey(tokenize(source(doc.text,genesis,'revision-2'),genesis).tokens[0].id));
  assert.notEqual(idKey(a.tokens[0].id),idKey(tokenize(doc,{...genesis,version:'other'}).tokens[0].id));
  assert.deepEqual(run('').tokens,[]);
  assert.equal(run('').status,'complete');
});
test('reconstruction rejects gaps, overlap, wrong source, tampered raw text, missing tail, and invalid surrogate boundaries', () => {
  const doc = source('α 𝔐'), tokens = tokenize(doc,genesis).tokens;
  for (const broken of [tokens.slice(1),[tokens[0],...tokens],tokens.slice(0,-1),[{...tokens[0],raw:'β'},...tokens.slice(1)], [tokens[0],tokens[1],{...tokens[2],span:{...tokens[2].span,end:3}}]]) assert.throws(()=>reconstructSource(doc,broken),RangeError);
  assert.throws(()=>reconstructSource(source(doc.text,genesis,'different'),tokens),RangeError);
  assert.equal(tokenize({...doc,text:'\ud800'},genesis).status,'failed');
});
test('lexical profile validation rejects malformed objects, empty/duplicate matchers, unknown classes and normalization', () => {
  const rule = alpha.lexicalRules[0];
  for (const profile of [null, {}, {...alpha,edition:{}}, {...alpha,status:'unknown'}, {...alpha,normalization:{unicode:'NFKC'}}, {...alpha,normalization:{unicode:'NFC',stripAccents:true}}, {...alpha,lexicalRules:[]}, {...alpha,lexicalRules:[rule,rule]}, {...alpha,lexicalRules:[rule,{...rule,id:'other'}]}, {...alpha,lexicalRules:[{...rule,tokenKind:'unknown'}]}, {...alpha,lexicalRules:[{...rule,match:{kind:'literal',value:''}}]}, {...alpha,lexicalRules:[{...rule,match:{kind:'literal',value:'\ud800'}}]}, {...alpha,lexicalRules:[{...rule,match:{kind:'class',value:'arbitrary'}}]}, {...alpha,lexicalRules:[{...rule,match:{kind:'regex',value:'.*'}}]}, {...alpha,lexicalRules:[{...rule,extra:1}]}]) {
    assert.equal(validateLexicalProfile(profile).status,'failed');
    const result=tokenize(source('α',alpha),profile);
    assert.equal(result.status,'failed'); assert.deepEqual(result.tokens,[]);
  }
});
test('strict lexical JSON loader rejects duplicate object keys (including escaped keys), not equal keys in distinct objects', () => {
  assert.equal(loadLexicalProfile('{').diagnostics[0].code,'LEX_PROFILE_JSON');
  assert.equal(loadLexicalProfile('{"id":1,"\\u0069d":2}').diagnostics[0].code,'LEX_PROFILE_DUPLICATE_KEY');
  assert.equal(loadLexicalProfile('{"items":[{"x":1,"x":2}]}').diagnostics[0].code,'LEX_PROFILE_DUPLICATE_KEY');
  assert.equal(loadLexicalProfile(JSON.stringify({...alpha,other:[{x:1},{x:2}],string:'{"x":1,"x":2}'})).status,'complete');
  const loaded=loadLexicalProfile(JSON.stringify(genesis));
  assert.equal(loaded.status,'complete');
  assert.deepEqual(summary(run('α] 11',loaded.profile)),summary(run('α] 11')));
});
