import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,inspectOrdinalAlignment,readSemanticRules,validateSyntaxProfile,createInterchange,reconstructSource,sourceText} from '../dist/core/index.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url)));
const profile=read('../profiles/drafts/genesis.json'),refs=read('../profiles/drafts/genesis-references.json');
const at={edition:profile.edition,work:'Genesis',chapter:'1',verse:'1'};
const source=(text,role,p)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic ordinal counting',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function run(main,app,p=profile,complete=true,passage=at){const r=runSemanticWorkbench(source(main,'main-text',p),source(app,'apparatus',p),p,[refs],passage,undefined,1,complete?'complete-passage':undefined);assert.equal(reconstructSource(r.syntax.mainText,r.syntax.mainTokens.tokens),main);assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),app);return r;}
const policy=()=>{const p=structuredClone(profile);p.semantics.alignment.ordinalCounting={kind:'single-word-exact-absent',status:'reviewed',source:'Synthetic edition convention only',reviewer:'Synthetic reviewer'};return p;};
const target=r=>r.semantics.entries[0].lemma.target;
const inspect=r=>inspectOrdinalAlignment(r,readSemanticRules(profile.semantics,validateSyntaxProfile(profile).profile));
const raw=(r,t)=>t.selected.value.segments.map(s=>sourceText(r.syntax.mainText,s));
test('counterfactual evaluates complete original entry without altering ordinary semantic output',()=>{
 const r=run('καὶ α καὶ β καὶ','καί 2o◠3o 125'),before=structuredClone(r),h=inspect(r).hypotheses[0];assert.equal(target(r).state,'unresolved');assert.deepEqual(r,before);assert.equal(h.status,'unreviewed-hypothesis');assert.deepEqual(h.target.segments.map(x=>x.text),['καὶ','καὶ']);assert.deepEqual(h.dependentMarkers.map(x=>x.text),['2o','3o']);assert.equal(h.readingTargets[0].target.segments[0].text,'καὶ β');assert.deepEqual(inspect(r),inspect(r));
});
test('reviewed opt-in resolves an ordinal and its dependent range or homoioteleuton target; interchange replays',()=>{
 const p=policy();
 for(const [main,app,expected] of [['καὶ α καὶ β','καί 2o] γ 125',['καὶ']],['καὶ α καὶ β','om καί 2o — fin 125',['καὶ β']],['καὶ α καὶ β καὶ','καί 2o◠3o 125',['καὶ','καὶ']]]){
  const r=run(main,app,p);assert.equal(target(r).state,'resolved');assert.deepEqual(raw(r,target(r)),expected);assert.ok(target(r).selected.evidence.some(x=>x.description.includes('Synthetic reviewer')));assert.ok(!r.diagnostics.some(x=>x.code==='SEM_LEMMA_UNRESOLVED'));assert.equal(createInterchange(r,p,[refs],{mode:'api',passage:at,section:1}).status,'valid');
 }
});
test('reviewed policy does not bypass guard for exact occurrences, multiword queries, invalid or unavailable ordinals, excerpts, unknown lexical text or reversed arcs',()=>{
 const p=policy();for(const [main,app,complete,passage] of [['καί καὶ','καί 2o] γ 125'],['καὶ α καὶ α','καί α 2o] γ 125'],['καὶ α καὶ','καί 3o] γ 125'],['καὶ α καὶ','καί 2o] γ 125',false],['καὶ α καὶ','καί 2o] γ 125',true,{...at,work:'Other'}],['καὶ _ καὶ','καί 2o] γ 125'],['καὶ α καὶ','καί 2o◠1o 125']]){const r=run(main,app,p,complete,passage);assert.equal(target(r).state,'unresolved',app+' / '+main);}
 assert.equal(inspect(run('καὶ α καὶ','καί 2o] γ 125',profile,false)).hypotheses.length,0);
});
test('ordinal policy requires explicit review and a compatible configured comparison',()=>{
 for(const change of [{status:'draft'},{reviewer:''},{source:''},{kind:'any'}]){const p=policy();Object.assign(p.semantics.alignment.ordinalCounting,change);assert.equal(run('καὶ','καί 1o] γ 125',p).semantics.status,'failed');}
 const p=policy();p.semantics.alignment.comparison='exact';assert.equal(run('καὶ','καί 1o] γ 125',p).semantics.status,'failed');
});
