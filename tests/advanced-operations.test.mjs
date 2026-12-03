import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,reconstructSource,createInterchange,validateInterchange,sourceText} from '../dist/core/index.js';
import {targetObservation} from '../benchmark/semantic-metrics.mjs';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const profile=read('../profiles/drafts/genesis.json'),refs=read('../profiles/drafts/genesis-references.json');
const at={edition:profile.edition,work:'Genesis',chapter:'1',verse:'1'};
const src=(text,role,p)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic P03 regression',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function run(main,app,p=profile,scope,passage=at){const r=runSemanticWorkbench(src(main,'main-text',p),src(app,'apparatus',p),p,[refs],passage,undefined,1,scope);assert.equal(reconstructSource(r.syntax.mainText,r.syntax.mainTokens.tokens),main);assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),app);return r;}
const entry=r=>r.semantics.entries[0];
const target=r=>entry(r).lemma.target;
const reading=r=>entry(r).readings[0];
const spans=t=>targetObservation(t).spans;
const resolved=t=>assert.equal(t.state,'resolved');
const unresolved=t=>assert.equal(t.state,'unresolved');
const ctx={mode:'api',passage:at,section:1};
test('homoioteleuton anchors and deletion are independently exported, preserving punctuation and surviving repeat',()=>{
 const r=run('α β, α','α 1o◠2o 125');resolved(target(r));assert.deepEqual(spans(target(r)),[[[0,1],[5,6]]]);assert.deepEqual(spans(reading(r).target),[[0,3]]);assert.equal(sourceText(r.syntax.mainText,reading(r).target.selected.value.segments[0]),'α β');assert.equal(reading(r).omissionCause.selected.value,'homoioteleuton');assert.deepEqual(reading(r).textSpans,[]);
 assert.ok(!r.diagnostics.some(x=>x.code==='SEM_LEMMA_UNRESOLVED'));
 const exp=createInterchange(r,profile,[refs],ctx);assert.equal(exp.status,'valid');assert.deepEqual(exp.document.entries[0].readings[0].target,reading(r).target);assert.equal(validateInterchange(exp.document).status,'valid');
 const bad=structuredClone(exp.document);bad.entries[0].readings[0].target.selected.value.segments[0].end=100;assert.equal(validateInterchange(bad).status,'invalid');
 for(const a of ['α 2o◠1o 125','α 1o◠1o 125','α 0o◠2o 125','α 1o◠3o 125','α 1o◠(2)1o 125','α ◠ (2) 125']){const q=run('α β α',a,profile,'complete-passage');unresolved(target(q));assert.equal(reading(q).target,undefined,a);}
 unresolved(target(run('καὶ καί καί','καί 1o◠2o 125')));
});
test('explicit transposition aligns two independent nonoverlapping operands and retains intervening text',()=>{
 const r=run('α β γ δ ε','tr α β et δ ε 125');resolved(target(r));assert.deepEqual(spans(target(r)),[[[0,3],[6,9]]]);assert.deepEqual(reading(r).target,target(r));assert.deepEqual(reading(r).textSpans,[]);assert.equal(reading(r).operation.selected.value,'transposition');
 assert.equal(createInterchange(r,profile,[refs],ctx).status,'valid');
 for(const a of ['tr α et α 125','tr α β et β γ 125','tr α et ζ 125'])unresolved(target(run('α β γ',a)));
 unresolved(target(run('α β α γ','tr α et γ 125')));
 // No new support for destination or slash syntax: they cannot invent a resolved swap.
 for(const a of ['α] tr post γ 125','α / β] tr 125'])assert.ok(!run('α β γ',a).semantics.entries.some(e=>e.readings.some(r=>r.target?.state==='resolved'&&r.operation.state==='resolved'&&r.operation.selected.value==='transposition')));
});
test('complete indexed passage scope is required for boundary operations and does not change manual excerpt behavior',()=>{
 const r=run('¶ α β.\n','init] pr γ 125',profile,'complete-passage');resolved(target(r));assert.deepEqual(spans(target(r)),[{anchor:2}]);assert.deepEqual(reading(r).target,target(r));assert.equal(createInterchange(r,profile,[refs],ctx).status,'valid');assert.deepEqual(r.semantics.completeMainTextPassage,at);assert.equal(createInterchange(r,profile,[refs],{mode:'api'}).status,'invalid');assert.equal(createInterchange(r,profile,[refs],{...ctx,passage:{...at,verse:'2'}}).status,'invalid');
 const q=run('α β.','fin] + γ 125',profile,'complete-passage');assert.deepEqual(spans(target(q)),[{anchor:3}]);
 for(const [main,app,p,scope,passage] of [['α β','fin] + γ 125',profile,undefined,at],['α β','fin] + γ 125',profile,'complete-passage',{...at,work:'Other'}],['α β _','fin] + γ 125',profile,'complete-passage',at],['α β','fin] pr γ 125',profile,'complete-passage',at]])unresolved(target(run(main,app,p,scope,passage)));
 const om=run('α β γ.','om β — fin 125',profile,'complete-passage');assert.deepEqual(spans(target(om)),[[2,5]]);assert.deepEqual(reading(om).target,target(om));
 const pr=run('α β','β] pr γ 125');assert.deepEqual(spans(target(pr)),[[2,3]]);assert.deepEqual(spans(reading(pr).target),[{anchor:2}]);
 assert.equal(reading(run('α β','β] + γ 125')).target,undefined);
});
test('advanced operations are opt-in, with profile-owned literals, validated mappings and no feedback to P02 anchors',()=>{
 const old=structuredClone(profile);delete old.semantics.advancedOperations;
 unresolved(target(run('α β α','α 1o◠2o 125',old)));unresolved(target(run('α β','tr α et β 125',old)));
 const p=structuredClone(profile);p.status='synthetic';p.grammar.rules.find(r=>r.name==='passage-boundary').alternatives[0][0].literals=['start','end'];p.semantics.advancedOperations.boundaryStartLiteral='start';p.semantics.advancedOperations.boundaryEndLiteral='end';
 assert.deepEqual(spans(target(run('α β','end] + γ 125',p,'complete-passage'))),[{anchor:3}]);
 for(const change of [{arcVerseRule:'missing'},{arcDeletion:'guess'},{transposition:'reverse-verse'},{edgeRuleIds:['greek']},{edgeRuleIds:['period','period']},{boundaryStartLiteral:'fin'},{source:''}]){const bad=structuredClone(profile);Object.assign(bad.semantics.advancedOperations,change);assert.equal(run('α','α] β 125',bad).semantics.status,'failed');}
 // The P02 context pass runs first; newly resolved operations must not serve as its anchors.
 const r=run('α β α γ δ','tr β et γ 125 | α] ε 125 | δ] ζ 125');assert.equal(r.semantics.entries[1].lemma.target.state,'ambiguous');
});
