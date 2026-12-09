import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,parseSyntax,inspectReconstruction,mapReconstructionSpan,makeSpan,sourceText,excerptDocument,RECONSTRUCTION_LIMITS,reconstructSource} from '../dist/core/index.js';
import {reconstructionObservations} from '../benchmark/reconstruction-metrics.mjs';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url)));
const profile=read('../profiles/drafts/genesis.json'),roles=read('../benchmark/genesis-roles.json');
const doc=(text,p=profile,formatting={status:'not-provided'},role='apparatus')=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:'synthetic-reconstruction'},role,provenance:{origin:'synthetic',rights:'synthetic'},formatting}).source;
const review=(text,p=profile,limits)=>inspectReconstruction(doc(text,p),p,limits);

test('virtual insertion has a zero-width original anchor; strict syntax and original typography remain intact',()=>{
 const text='α] β 125 (γ 664',full=doc('prefix\n'+text,profile,{status:'provided',runs:[{start:7,end:8,kind:'italic'}]});
 const s=excerptDocument(full,makeSpan(full,7,full.text.length),'example'),before=structuredClone(s),strict=parseSyntax(s,profile);
 const r=inspectReconstruction(s,profile);assert.equal(r.status,'searched');assert.equal(r.candidates.length,1);
 const c=r.candidates[0],e=c.edits[0];assert.equal(c.match,'complete');assert.equal(c.status,'proposed');assert.equal(c.reviewStatus,'unreviewed');
 assert.equal(e.operation,'insert');assert.equal(e.original,'');assert.equal(e.proposed,')');assert.deepEqual(e.originalSpan,makeSpan(full,full.text.length,full.text.length));
 assert.equal(c.parse.source.text,text+')');assert.notDeepEqual(c.parse.source.id,s.id);assert.equal(c.parse.source.parentSpan,undefined);assert.deepEqual(c.parse.source.formatting,s.formatting);
 assert.equal(reconstructSource(c.parse.source,c.parse.tokens),text+')');
 assert.deepEqual(mapReconstructionSpan(c,makeSpan(c.parse.source,text.length,text.length+1)),[]);
 assert.deepEqual(mapReconstructionSpan(c,makeSpan(c.parse.source,0,text.length+1)),[makeSpan(full,7,full.text.length)]);
 assert.deepEqual(s,before);assert.deepEqual(parseSyntax(s,profile),strict);assert.equal(strict.fragments[0].status,'unmatched');assert.deepEqual(inspectReconstruction(s,profile),r);
 const metric=reconstructionObservations(r,strict,roles);assert.ok(metric.coverage.unknownUnion>0);assert.ok(metric.candidates[0].coverage.runs.every(x=>x.end<=full.text.length));
});
test('deletion and substitution leave observed characters in the source ledger, not the candidate coverage',()=>{
 const d=review('α] β 125 )').candidates[0];assert.equal(d.edits[0].operation,'delete');assert.equal(d.edits[0].original,')');assert.equal(d.edits[0].proposed,'');assert.equal(d.parse.source.text,'α] β 125 ');
 const r=review('α] β 125 (γ 664]');assert.equal(r.status,'searched');const c=r.candidates.find(c=>c.edits.some(e=>e.operation==='substitute'));assert.ok(c);assert.equal(c.match,'complete');assert.equal(c.edits[0].original,']');assert.equal(c.edits[0].proposed,')');
 const s=c.edits[0].originalSpan;assert.ok(c.segments.every(x=>x.original.end<=s.start||x.original.start>=s.end));assert.equal(r.candidates.filter(x=>x.parse.source.text===c.parse.source.text).length,2); // different edit ledgers retained
 assert.ok(review('α] β 125 (γ 664]',profile,{maxEdits:1}).candidates.some(c=>c.edits[0].operation==='substitute'));
});
test('alternative grammar uses its own guard signs and retains competing insertion positions',()=>{
 const p=read('./fixtures/alpha.json').profile;
 p.lexicalRules.push(...[['open','{'],['close','}'],['boundary','!']].map(([id,value])=>({id,tokenKind:'punctuation',match:{kind:'literal',value}})));
 const t=(ruleId)=>({kind:'token',ruleId,tokenKind:p.lexicalRules.find(r=>r.id===ruleId).tokenKind});
 const [o,c,n,w]=['open','close','integer','space'].map(t);
 p.grammar={start:'entry',rules:[{name:'entry',alternatives:[[o,n,c,w,n],[o,n,w,n,c]]}],framing:{boundaryRuleId:'boundary',guardPairs:[{openRuleId:'open',closeRuleId:'close'}],paddingRuleIds:['space']}};
 const r=review('{12 34',p);assert.equal(r.status,'searched');assert.deepEqual(r.candidates.filter(c=>c.match==='complete').map(c=>c.parse.source.text),['{12} 34','{12 34}']);assert.ok(r.candidates.every(c=>c.edits[0].proposed==='}'));
});
test('ordinary failures are not reconstruction triggers; limits fail closed without selecting a hypothesis',()=>{
 for(const t of ['α] β 125','α] β 125 (γ 664)','Arab','α|β'])assert.equal(review(t).status,'not-applicable');
 assert.equal(inspectReconstruction(doc('α]',profile,{status:'not-provided'},'main-text'),profile).status,'not-applicable');
 assert.equal(review('α] β 125 (γ 664',profile,{maxTrials:1}).status,'truncated');
 assert.equal(review('α] β 125 (γ 664',profile,{maxSteps:1}).status,'blocked');
 assert.equal(review('α] β 125 (γ 664',profile,{maxCharacters:1}).status,'blocked');
 assert.throws(()=>review('α',profile,{maxTrials:RECONSTRUCTION_LIMITS.maxTrials+1}),RangeError);
 const partial=review('α] β 125 (γ 664 | δ] ε 72');assert.ok(partial.candidates.some(c=>c.match==='partial'));assert.ok(partial.candidates.some(c=>c.match==='complete'));assert.ok(partial.candidates.every(c=>c.edits.length<=2));
});
