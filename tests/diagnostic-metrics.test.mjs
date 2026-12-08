import test from 'node:test';
import assert from 'node:assert/strict';
import {coverageRuns,structuralGaps,createEvidenceSearch,semanticObservations,createReviewRoutes,evidenceDisposition} from '../benchmark/diagnostic-metrics.mjs';

const source={edition:{id:'synthetic',version:'1'},kind:'source',localId:'test'};
const span=(start,end)=>({source,start,end});
const token=(start,end,raw)=>({span:span(start,end),raw});
const node=(rule,start,end)=>({rule,span:span(start,end),children:[{kind:'token',span:span(start,end)}]});

test('scalar coverage keeps UTF-16 boundaries, exclusions and provisional precedence',()=>{
 const text='α𐀀 ;β|γ]';
 assert.deepEqual(coverageRuns(text,span(0,text.length),new Map([[0,'lemma'],[1,'lemma']]),new Map([[1,'variant'],[5,'witness']])),[
  {start:0,end:3,state:'primary',role:'lemma',characters:2},
  {start:5,end:6,state:'provisional',role:'witness',characters:1},
  {start:7,end:8,state:'unknown',role:null,characters:1}
 ]);
});
test('fragment queue reports unmatched recovery, provisional alternatives and projection gaps separately',()=>{
 const text='αβ|γ-';
 const parse={source:{text},diagnostics:[{code:'PARSE_FRAMING_GUARD',span:span(0,2),message:'unconfirmed'}],fragments:[
  {status:'unmatched',span:span(0,2),candidates:[],recovery:[{role:'head',span:span(0,1),candidates:[node('lemma',0,1)]}],framingRecovery:[{status:'matched',span:span(0,2),candidates:[node('variant',0,2)]}]},
  {status:'boundary',span:span(2,3),candidates:[]},
  {status:'matched',span:span(3,5),candidates:[{rule:'unit',span:span(3,5),children:[{kind:'node',node:node('lemma',3,4)},{kind:'token',span:span(4,5)}]}]}
 ]};
 const r=structuralGaps(parse,{lemma:'lemma',variant:'variant'});
 assert.deepEqual(r.summary,{eligible:4,primary:2,provisional:1,unknown:1});
 assert.deepEqual(r.gaps.map(g=>g.classes),[['framing-and-source-review','grammar-and-recovery-review'],['role-projection-review']]);
 assert.equal(r.gaps[1].enclosingRules[0].rules[0].rule,'unit');
});
const cat='example.json';
const fakeRecords=[{id:'one',notation:'A',source:{documentId:'d',paragraphIds:['p1'],printedPages:[1]}},{id:'two',notation:'sed hab',source:{documentId:'d',paragraphIds:['p2'],printedPages:[1]}},{id:'three',notation:'A-B',source:{documentId:'d',paragraphIds:['p3'],printedPages:[2]}}];
const registry={collection:{manifest:{evidenceFiles:[{file:cat}]},files:{[cat]:{records:fakeRecords}}},getRecord({file,recordId}){const record=fakeRecords.find(x=>x.id===recordId);return file===cat&&record?{ref:{file,recordId},record}:undefined;},findByNotation(s){return fakeRecords.filter(r=>r.notation===s).map(r=>this.getRecord({file:cat,recordId:r.id}));}};
test('exact complete-token label leads do not match substrings, normalize glyphs or select semantics',()=>{
 const profile={evidenceBindings:{entries:[{target:{kind:'reference'},references:[{file:cat,recordId:'one'}],consume:'manuscript-definition'},{target:{kind:'note'},references:[{file:cat,recordId:'two'}]}]}};
 const dataset={assertions:[{siglum:'A',status:'draft',witness:{id:{localId:'a'},kind:'manuscript'},scope:{kind:'edition-wide'}}]};
 const search=createEvidenceSearch(registry,profile,dataset);
 const text='AA A A-B sed hab a',tokens=[token(0,2,'AA'),token(2,3,' '),token(3,4,'A'),token(4,5,' '),token(5,6,'A'),token(6,7,'-'),token(7,8,'B'),token(8,9,' '),token(9,12,'sed'),token(12,13,' '),token(13,16,'hab'),token(16,17,' '),token(17,18,'a')];
 const matches=search.find(text,tokens,span(0,18),[{start:6,end:7}]);
 assert.deepEqual(matches.map(m=>[m.notation,m.start,m.overlapsGap]),[['A',3,false],['A',5,false],['A-B',5,true],['sed hab',9,false]]);
 assert.deepEqual(matches.map(m=>m.records[0].bindingState),['consumption-configured','consumption-configured','unbound','support-only']);
 assert.equal(matches[2].operationalIdentityLookup,'no-exact-siglum-candidate');
 assert.equal(matches[0].operationalCandidates[0].status,'draft');
 assert.equal(evidenceDisposition(matches),'unbound-or-support-only-labels');
 assert.equal(evidenceDisposition([]),'no-exact-catalog-label');
});
test('semantic queue counts model paths, ambiguity and actual use without descending into candidate data',()=>{
 const unknown={state:'unresolved',reason:'scope unknown',candidates:[{value:{state:'unresolved',candidates:[]}}]};
 const r=semanticObservations({entries:[{span:span(0,4),lemma:{span:span(0,1),target:unknown},readings:[{span:span(1,4),target:{state:'resolved',selected:{value:1}},citations:[{span:span(1,4),ranges:[{span:span(3,4),unit:'other',value:'1'}],referenceUses:[{recordId:'one',kind:'author-definition',evidenceSha256:'hash'}]}]}],unsupported:[span(2,3)]}],kopfleiste:{universe:unknown}},span(9,10));
 assert.deepEqual(r.counts,{'unsupported:unprojected':1,'target:unresolved':1,'target:resolved':1,'citation-locator:other':1,'universe:unresolved':1});
 assert.equal(r.scopeCounts['entries.lemma.target:unresolved'],1);
 assert.equal(r.rows.length,4);assert.equal(r.uses.length,1);
 assert.deepEqual(r.rows.at(-1).span,span(9,10));
});
test('review routes validate catalogue addresses and preserve optional topic cues',()=>{
 const config={version:'1',routes:[{id:'counter',labels:['sed hab'],references:[[cat,'two']],review:'Check scope'},{id:'header',header:true,references:[[cat,'one']],review:'Check availability'}]};
 const route=createReviewRoutes(config,registry);
 assert.deepEqual(route({matches:[{notation:'sed hab'}]}),['counter']);assert.deepEqual(route({header:true}),['header']);assert.deepEqual(route({matches:[{notation:'sed'}]}),[]);
 assert.throws(()=>createReviewRoutes({...config,routes:[{...config.routes[0],references:[[cat,'missing']]}]},registry),/Unknown diagnostic review record/);
});
