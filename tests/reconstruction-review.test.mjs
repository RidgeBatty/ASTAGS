import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,excerptDocument,makeSpan,parseSyntax,inspectReconstruction,reconstructionEditViews,reconstructionScopeObservations,compareReconstructionScope,mapReconstructionSpan,sourceText} from '../dist/core/index.js';
const profile=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis.json',import.meta.url)));
const doc=(text,p=profile)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:'synthetic-review'},role:'apparatus',provenance:{origin:'synthetic',rights:'synthetic'},formatting:{status:'not-provided'}}).source;

test('review edit views map insertion, deletion and replacement to the exact original and virtual source',()=>{
 for(const [text,op] of [['α] β 125 (γ 664','insert'],['α] β 125 )','delete'],['α] β 125 (γ 664]','substitute']]){
  const full=doc('prefix\n'+text),excerpt=excerptDocument(full,makeSpan(full,7,full.text.length),'review'),before=structuredClone(excerpt);
  const candidate=inspectReconstruction(excerpt,profile).candidates.find(c=>c.edits.some(e=>e.operation===op));assert.ok(candidate);
  const views=reconstructionEditViews(excerpt,candidate);assert.equal(views.length,candidate.edits.length);
  for(const {edit,local,virtual} of views){assert.equal(sourceText(excerpt,local),edit.original);assert.equal(sourceText(candidate.parse.source,virtual),edit.proposed);assert.equal(local.start+7,edit.originalSpan.start);assert.equal(local.end+7,edit.originalSpan.end);assert.deepEqual(mapReconstructionSpan(candidate,virtual),[]);}
  assert.deepEqual(excerpt,before);
  const broken=structuredClone(candidate);broken.edits[0].originalSpan.source.localId='other';assert.throws(()=>reconstructionEditViews(excerpt,broken),/another source/);
  const invalid=structuredClone(candidate);invalid.parse.source.text+='x';assert.throws(()=>reconstructionEditViews(excerpt,invalid),/mismatch/);
 }
});
test('compare all exact observed token scopes, including competing scopes and abstentions',()=>{
 const p=JSON.parse(readFileSync(new URL('./fixtures/alpha.json',import.meta.url))).profile;
 p.lexicalRules.push(...[['open','{'],['close','}'],['boundary','!']].map(([id,value])=>({id,tokenKind:'punctuation',match:{kind:'literal',value}})));
 const t=ruleId=>({kind:'token',ruleId,tokenKind:p.lexicalRules.find(r=>r.id===ruleId).tokenKind}),r=name=>({kind:'rule',name});
 const [o,c,n,w]=['open','close','integer','space'].map(t);
 p.grammar={start:'entry',rules:[{name:'entry',alternatives:[[r('nested'),w,r('outer')],[r('nested')]]},{name:'nested',alternatives:[[o,r('witness'),c],[o,r('witness'),w,r('witness'),c]]},{name:'outer',alternatives:[[r('witness')]]},{name:'witness',alternatives:[[n]]}],framing:{boundaryRuleId:'boundary',guardPairs:[{openRuleId:'open',closeRuleId:'close'}],paddingRuleIds:['space']}};
 const source=doc('{12 34',p),before=parseSyntax(source,p),review=inspectReconstruction(source,p);assert.equal(review.candidates.length,2);
 const scopes=review.candidates.map(c=>({candidateId:c.id,observations:reconstructionScopeObservations(c)}));
 const comparison=compareReconstructionScope(scopes,makeSpan(source,4,6));assert.equal(comparison.alternatives.length,2);assert.deepEqual(comparison.abstentions,[]);assert.ok(comparison.alternatives.every(a=>a.candidateIds.length===1));
 const withAbstention=compareReconstructionScope([...scopes,{candidateId:'partial',observations:new Map()}],makeSpan(source,4,6));assert.deepEqual(withAbstention.abstentions,['partial']);assert.deepEqual(withAbstention.alternatives,comparison.alternatives);
 assert.equal(compareReconstructionScope(scopes,makeSpan(source,4,5)).abstentions.length,2);
 assert.equal(compareReconstructionScope(scopes,{...makeSpan(source,4,6),source:{...source.id,localId:'foreign'}}).abstentions.length,2);
 assert.deepEqual(parseSyntax(source,p),before);
});
