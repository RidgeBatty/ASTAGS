import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,sourceText,reconstructSource,createInterchange} from '../dist/core/index.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url)));
const profile=read('../profiles/drafts/genesis.json'),refs=read('../profiles/drafts/genesis-references.json');
const src=(text,role,p)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic P02 regression',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function run(main,app,p=profile){const r=runSemanticWorkbench(src(main,'main-text',p),src(app,'apparatus',p),p,[refs]);assert.equal(reconstructSource(r.syntax.mainText,r.syntax.mainTokens.tokens),main);assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),app);return r;}
const target=(r,i=0)=>r.semantics.entries[i].lemma.target;
const raw=(r,c)=>sourceText(r.syntax.mainText,c.value.segments[0]);
test('marked expansion preserves the apparatus abbreviation and main-text span, including combining marks and commas',()=>{
 const r=run('άβγ, δε','άβ. δε] ζ 125');const t=target(r);assert.equal(t.state,'resolved');assert.equal(raw(r,t.selected),'άβγ, δε');assert.equal(sourceText(r.syntax.apparatus.source,r.semantics.entries[0].lemma.span),'άβ. δε');assert.ok(t.selected.evidence.some(e=>e.description.includes('strict word-prefix')));assert.equal(createInterchange(r,profile,[refs],{mode:'api'}).status,'valid');
 assert.equal(target(run('ἀβγ','ἁβ.] ζ 125')).state,'unresolved');
 assert.equal(target(run('α̅','α.] ζ 125')).state,'unresolved');
 assert.equal(target(run('αβγ ¶ δε','αβ. δε] ζ 125')).state,'unresolved');
});
test('contextual policy is explicitly selected; disabling ordering does not authorize an implicit operation',()=>{
 const p=structuredClone(profile);delete p.semantics.contextualAlignment;
 assert.equal(target(run('αβγ','αβ.] ζ 125',p)).state,'unresolved');
 const main='α β γ δ',app='α] ε 125 | γ β 125 | γ δ] ζ 125';
 assert.equal(target(run(main,app,p),1).state,'unresolved');
 const alternate=structuredClone(profile);alternate.status='synthetic';alternate.semantics.contextualAlignment.orderedStarts=false;
 const r=run(main,app,alternate);assert.equal(target(r,1).state,'unresolved');assert.equal(target(r,1).candidates.length,1);assert.equal(r.semantics.entries[1].readings[0].operation.state,'unresolved');
 for(const change of [{abbreviationMarkerRuleId:'space'},{abbreviationMarkerRuleId:'unknown'},{orderedStarts:'yes'},{implicitComparison:'guess'},{source:''}]){const bad=structuredClone(profile);Object.assign(bad.semantics.contextualAlignment,change);const r=run('α','α] β 125',bad);assert.equal(r.semantics.status,'failed');assert.ok(r.diagnostics.some(d=>d.code==='SEM_CONFIG'));}
});
test('context is a non-cascading second pass with original evidence and no stale warnings on resolved entries',()=>{
 const r=run('α β γ α δ','γ] ε 125 | α] ζ 125 | δ] η 125');const t=target(r,1);assert.equal(t.state,'resolved');assert.equal(t.selected.value.segments[0].start,6);assert.equal(t.candidates.length,2);assert.ok(t.selected.evidence.some(e=>e.description.includes('Previous independently')));assert.ok(t.selected.evidence.some(e=>e.description.includes('Following independently')));assert.ok(!r.diagnostics.some(d=>d.code==='SEM_LEMMA_UNRESOLVED'&&d.span.start===r.semantics.entries[1].lemma.span.start));
 const noCascade=run('α γ β α β δ','γ] ε 125 | α] ζ 125 | β] η 125 | δ] θ 125');assert.equal(target(noCascade,1).state,'resolved');assert.equal(target(noCascade,2).state,'ambiguous');
 const q=run('α β γ δ','α] ε 125 | γ β 125 | γ δ] ζ 125');assert.equal(target(q,1).state,'resolved');assert.equal(q.semantics.entries[1].readings[0].operation.selected.value,'transposition');assert.ok(!q.diagnostics.some(d=>d.code==='SEM_OPERATION_UNRESOLVED'&&d.span.start===q.semantics.entries[1].readings[0].span.start));assert.equal(createInterchange(q,profile,[refs],{mode:'api'}).status,'valid');assert.deepEqual(q,run('α β γ δ','α] ε 125 | γ β 125 | γ δ] ζ 125'));
});
test('implicit similarity never resolves and candidate overflow abstains without a truncated winner',()=>{
 const r=run('α λόγος β','α] ε 125 | λογον 125 | β] ζ 125');const t=target(r,1);assert.equal(t.state,'unresolved');assert.deepEqual(t.candidates.map(c=>raw(r,c)),['λόγος']);assert.match(t.candidates[0].evidence[1].description,/candidate only/);assert.equal(r.semantics.entries[1].readings[0].operation.state,'unresolved');
 const q=run('α '+('λόγος '.repeat(65))+'β','α] ε 125 | λογον 125 | β] ζ 125');assert.equal(target(q,1).state,'unresolved');assert.match(target(q,1).reason,/budget exceeded/);assert.deepEqual(target(q,1).candidates,[]);
});
