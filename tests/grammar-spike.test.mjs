import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { explore } from './experiments/grammar-spike.mjs';
const t = (tokenKind,literal) => ({kind:'token',tokenKind,...(literal===undefined?{}:{literal})});
const r = name => ({kind:'rule',name});
const token=(kind,raw)=>({kind,raw});
const nested={start:'item',rules:[{name:'item',alternatives:[[t('number')],[t('punct','('),r('item'),t('punct',')')]]}]};
test('profile-selected delimiters and nested grammar alternatives',()=>{
  for (const [profile,delim] of [['alpha',']'],['beta',':']]) {
    const {profile:p}=JSON.parse(readFileSync(new URL(`./fixtures/${profile}.json`,import.meta.url),'utf8'));
    const input=[token('word','α'),token('separator',delim),token('word','β'),token('whitespace',' '),token('number','12')];
    assert.equal(explore(p.grammar,input).state,'matched');
    assert.equal(explore(p.grammar,[...input.slice(0,1),token('separator','?'),...input.slice(2)]).state,'unmatched');
  }
  const input=[token('punct','('),token('punct','('),token('number','12'),token('punct',')'),token('punct',')')];
  assert.equal(explore(nested,input).state,'matched');
  assert.equal(explore(nested,input.slice(0,-1)).state,'unmatched');
});
test('ambiguity retained without choosing first match; repeat deterministic',()=>{
  const g={start:'entry',rules:[{name:'entry',alternatives:[[r('witness')],[r('page')]]},{name:'witness',alternatives:[[t('number')]]},{name:'page',alternatives:[[t('number')]]}]};
  const input=[token('number','27')]; const result=explore(g,input);
  assert.equal(result.state,'ambiguous'); assert.equal(result.candidates.length,2);
  assert.deepEqual(result,explore(g,input));
});
test('bounded search, non-consuming recursion and invalid references fail closed',()=>{
  const input=[token('number','12')];
  assert.equal(explore(nested,input,{maxSteps:1}).state,'incomplete');
  assert.equal(explore(nested,[token('punct','('),...input,token('punct',')')],{maxDepth:0}).state,'incomplete');
  const recursive={start:'a',rules:[{name:'a',alternatives:[[r('a')],[t('number')]]}]};
  assert.deepEqual(explore(recursive,input).candidates,[]); assert.equal(explore(recursive,input).reason,'non-consuming-recursion');
  assert.equal(explore({start:'a',rules:[{name:'a',alternatives:[[r('missing')]]}]},input).state,'invalid');
  assert.equal(explore({start:'a',rules:[{name:'a',alternatives:[]},{name:'a',alternatives:[]}]},input).state,'invalid');
});
