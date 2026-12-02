// P01's separate synthetic candidate set, now exercised end to end.
// These are engineering expectations, not independent scholarly gold.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,createInterchange,validateInterchange,sourceText,reconstructSource} from '../dist/core/index.js';
const json=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const profile=json('../profiles/drafts/genesis.json'),refs=[json('../profiles/drafts/genesis-references.json')];
const fixtures=json('./fixtures/held-out.json');
const make=(text,role,id)=>{
 const result=ingestText(text,{id:{edition:profile.edition,kind:'source',localId:`${id}-${role}`},role,provenance:{origin:`synthetic acceptance ${id}`,rights:'synthetic'},formatting:{status:'not-provided'}});
 assert.equal(result.status,'complete');return result.source;
};
const checks={
 H01:(r,e)=>{assert.equal(r.syntax.status,'complete');assert.equal(e.lemma.target.state,'ambiguous');assert.equal(e.lemma.target.candidates.length,2);assert.ok(!('selected' in e.lemma.target));assert.equal(e.readings[0].attestations[0].witness.state,'unresolved');},
 H02:(r,e)=>{assert.equal(r.syntax.status,'complete');assert.equal(e.lemma.target.state,'resolved');const rd=e.readings[0];assert.equal(rd.attestations.length,0);assert.equal(rd.citations.length,1);assert.deepEqual(rd.citations[0].ranges.map(x=>[x.unit,x.value]),[['volume','II'],['page','33']]);assert.equal(rd.citations[0].author.state,'unresolved');},
 H03:(r,e)=>{assert.equal(r.syntax.status,'complete');assert.deepEqual(e.readings.map(x=>x.operation.selected.value),['addition','omission']);assert.deepEqual(e.readings.map(x=>x.attestations.map(w=>sourceText(r.syntax.apparatus.source,w.span))),[['33'],['44']]);assert.equal(e.readings[1].textSpans.length,0);},
 H04:(r,e)=>{assert.equal(r.syntax.status,'partial');assert.equal(e.lemma.target.state,'resolved');assert.equal(e.readings.length,0);assert.ok(e.unsupported.length>0);assert.equal(r.syntax.apparatus.fragments[0].status,'unmatched');},
};
assert.deepEqual(fixtures.map(x=>x.id).sort(),Object.keys(checks).sort());
for(const f of fixtures)test(`M01 synthetic candidate ${f.id}: ${f.expectedFocus}`,()=>{
 const m=make(f.mainText,'main-text',f.id),a=make(f.apparatus,'apparatus',f.id);
 const run=()=>runSemanticWorkbench(m,a,profile,refs);
 const r=run();assert.equal(r.semantics.status,'partial');assert.equal(r.semantics.entries.length,1);
 assert.equal(reconstructSource(m,r.syntax.mainTokens.tokens),m.text);
 assert.equal(reconstructSource(a,r.syntax.apparatus.tokens),a.text);
 checks[f.id](r,r.semantics.entries[0]);
 const exportRun=x=>createInterchange(x,profile,refs,{mode:'manual'});
 const out=exportRun(r);assert.equal(out.status,'valid');assert.equal(exportRun(run()).json,out.json);
 const doc=JSON.parse(out.json);assert.equal(validateInterchange(doc).status,'valid');assert.deepEqual(doc.entries,r.semantics.entries);
 assert.equal(doc.fragments.map(f=>sourceText(doc.sources[1],f.span)).join(''),a.text);
});
