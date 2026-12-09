import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,parseSyntax,inspectReconstruction,reconstructionScopeObservations,excerptDocument,makeSpan} from '../dist/core/index.js';
import {reconstructionObservations} from '../benchmark/reconstruction-metrics.mjs';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url)));
const profile=read('../profiles/drafts/genesis.json'),roles=read('../benchmark/genesis-roles.json');
const doc=(text,p=profile)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:'synthetic-consensus'},role:'apparatus',provenance:{origin:'synthetic',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function observations(source,p=profile,map=roles,limits){const r=inspectReconstruction(source,p,limits);return {r,...reconstructionObservations(r,parseSyntax(source,p),map)};}

test('same numeric role does not establish common grammatical scope',()=>{
 const p=read('./fixtures/alpha.json').profile;
 p.lexicalRules.push(...[['open','{'],['close','}'],['boundary','!']].map(([id,value])=>({id,tokenKind:'punctuation',match:{kind:'literal',value}})));
 const t=ruleId=>({kind:'token',ruleId,tokenKind:p.lexicalRules.find(r=>r.id===ruleId).tokenKind}),r=name=>({kind:'rule',name});
 const [o,c,n,w]=['open','close','integer','space'].map(t);
 p.grammar={start:'entry',rules:[{name:'entry',alternatives:[[r('nested'),w,r('outer')],[r('nested')]]},{name:'nested',alternatives:[[o,r('witness'),c],[o,r('witness'),w,r('witness'),c]]},{name:'outer',alternatives:[[r('witness')]]},{name:'witness',alternatives:[[n]]}],framing:{boundaryRuleId:'boundary',guardPairs:[{openRuleId:'open',closeRuleId:'close'}],paddingRuleIds:['space']}};
 const source=doc('{12 34',p),before=structuredClone(source),result=observations(source,p,{witness:'witness'});
 assert.equal(result.consensus.status,'restricted-search-only');assert.equal(result.consensus.candidateCount,2);
 const row=result.consensus.observations.find(x=>x.start===4);assert.equal(row.roleStatus,'shared');assert.equal(row.scopeStatus,'competing');assert.equal(row.scopes.length,2);
 assert.deepEqual(row.roles[0].commonEdits,[]);assert.equal(row.roles[0].dependency,'whole-supporting-candidate-ledgers');
 assert.ok(row.scopes.every(s=>s.candidateIds.length===1&&s.commonEdits.length===1));
 assert.ok(row.scopes.some(s=>s.scope.ancestry.some(a=>a.rule==='outer')));assert.ok(row.scopes.some(s=>s.scope.ancestry.some(a=>a.rule==='nested')));
 assert.deepEqual(source,before);assert.equal(parseSyntax(source,p).fragments[0].status,'unmatched');
});
test('partial candidates abstain; unsupported gaps and competing roles are explicit',()=>{
 const source=doc('α] β 125 (γ 664 | δ] ε 72'),m=observations(source);
 assert.ok(m.r.candidates.some(c=>c.match==='partial'));assert.ok(m.r.candidates.some(c=>c.match==='complete'));
 assert.ok(m.consensus.observations.some(o=>o.roleStatus==='partial-support'&&o.roleAbstentions.length));
 assert.ok(m.consensus.observations.some(o=>o.roleStatus==='competing'));
 assert.ok(m.consensus.observations.some(o=>o.roleStatus==='unsupported'));
 for(const row of m.consensus.observations)for(const [field,abstentions] of [['roles','roleAbstentions'],['scopes','scopeAbstentions']]){
  const ids=[...row[field].flatMap(a=>a.candidateIds),...row[abstentions]];assert.equal(new Set(ids).size,m.r.candidates.length);assert.equal(ids.length,m.r.candidates.length);
 }
 assert.deepEqual(observations(source).consensus,m.consensus);
});
test('single and truncated searches never imply consensus or authoritative correction',()=>{
 const source=doc('α] β 125 (γ 664'),one=observations(source),cut=observations(source,profile,roles,{maxTrials:1});
 assert.equal(one.consensus.candidateCount,1);assert.equal(one.consensus.counts.unknown.roleStatus.shared,0);assert.ok(one.consensus.counts.unknown.roleStatus['single-hypothesis']>0);
 assert.equal(cut.r.status,'truncated');assert.ok(['incomplete-search-only','no-hypotheses'].includes(cut.consensus.status));
 assert.equal(cut.consensus.counts.unknown.roleStatus.shared,0);
});
test('identical virtual text can have different edit dependencies; original scope spans stay exact',()=>{
 const source=doc('prefix\nα] β 125 (γ 664]'),excerpt=excerptDocument(source,makeSpan(source,7,source.text.length),'example');
 const m=observations(excerpt);assert.equal(m.consensus.candidateCount,2);assert.equal(m.consensus.distinctVirtualTexts,1);
 assert.ok(m.consensus.counts.unknown.scopeStatus.shared>0);
 for(const row of m.consensus.observations.filter(o=>o.scopeStatus==='shared')){
  assert.ok(row.start>=7&&row.end<=source.text.length);assert.deepEqual(row.scopes[0].commonEdits,[]);
  assert.deepEqual(row.scopes[0].scope.token.span.source,source.id);assert.ok(row.scopes[0].scope.ancestry.every(a=>a.originalSpans.every(s=>s.source.localId===source.id.localId)));
 }
 for(const c of m.r.candidates){const mapped=reconstructionScopeObservations(c);assert.ok(!mapped.has(source.text.length-1));}
});
