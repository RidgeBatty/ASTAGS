import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evaluateWitnessSetCases} from '../benchmark/witness-set-metrics.mjs';
import {resolveReferenceIdentity,expandWitness,runSemanticWorkbench,ingestText,makeSpan,excerptDocument,createInterchange,validateInterchange,validateReferenceDataset} from '../dist/core/index.js';
const json=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url))),profile=json('profiles/drafts/genesis.json'),refs=json('profiles/drafts/genesis-references.json');
test('witness-set engineering fixtures: all expected candidates, states, qualified exclusions, header availability and remainder',()=>{const r=evaluateWitnessSetCases(json('benchmark/witness-set-cases.json'),profile);assert.deepEqual(r.rows.filter(x=>JSON.stringify(x.expected)!==JSON.stringify(x.actual)),[]);assert.equal(r.counts.falseResolutions,0);assert.equal(r.counts.observationMatches,r.counts.observations);});
const src=(text,role)=>ingestText(text,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic test',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
const at=(chapter,verse)=>({edition:profile.edition,work:'Genesis',chapter,verse});
const c=passage=>({datasets:[refs],declarations:profile.references,profileStatus:profile.status,passage});
const app=src('α] β z-120c','apparatus'),span={source:app.id,start:5,end:6};
const group=(siglum,passage)=>expandWitness(resolveReferenceIdentity(siglum,span,'witness',c(passage)),span,c(passage),siglum);
const members=x=>x.candidates[0].value.members.map(m=>m.witness.id.localId);
test('Genesis draft interval memberships preserve 799 change and do not claim approved group membership',()=>{for(const [g,p,has] of [['t',at('36','7'),true],['t',at('36','8'),false],['oI',at('36','7'),false],['oI',at('36','8'),true]]){const r=group(g,p);assert.equal(r.state,'unresolved');assert.equal(members(r).includes('799'),has,g+JSON.stringify(p));}});
test('Genesis scoped qualified exclusion is only a candidate, and forged membership cannot be exported',()=>{const p=at('20','8'),r=runSemanticWorkbench(src('α','main-text'),app,profile,[refs],p),link=r.semantics.entries[0].readings[0].linkedAttestations[0],x=link.witnessSet;assert.equal(x.state,'unresolved');const m=x.candidates[0].value.members;assert.ok(m.some(v=>v.witness.id.localId==='120'&&v.qualification==='original-hand'));assert.ok(m.some(v=>v.witness.id.localId==='Ald'));assert.ok(!m.some(v=>v.witness.id.localId==='68'));const ctx={mode:'api',passage:p},e=createInterchange(r,profile,[refs],ctx);assert.equal(e.status,'valid',JSON.stringify(e.issues));const old=structuredClone(e.document);old.version='0.1';assert.equal(validateInterchange(old).status,'invalid');const bad=structuredClone(r);bad.semantics.entries[0].readings[0].linkedAttestations[0].witnessSet={state:'resolved',selected:x.candidates[0]};assert.equal(createInterchange(bad,profile,[refs],ctx).status,'invalid');});
test('0.1 interchange without P05 fields remains readable',()=>{const p=structuredClone(profile);delete p.semantics.witnessSets;const r=runSemanticWorkbench(src('α','main-text'),src('α] β 25','apparatus'),p,[refs]);const e=createInterchange(r,p,[refs],{mode:'api'});assert.equal(e.status,'valid');const old=structuredClone(e.document);old.version='0.1';assert.equal(validateInterchange(old).status,'valid');});

test('legacy interchange accepts the existing raw Kopfleiste context without new set fields',()=>{const p=structuredClone(profile);delete p.semantics.witnessSets;const parent=src('MSS: 25\nα] β 25','apparatus'),header={text:'MSS: 25',span:makeSpan(parent,0,7)},a=excerptDocument(parent,makeSpan(parent,8,parent.text.length),'test'),r=runSemanticWorkbench(src('α','main-text'),a,p,[refs]);const e=createInterchange(r,p,[refs],{mode:'api',kopfleiste:header});assert.equal(e.status,'valid',JSON.stringify(e.issues));const old=structuredClone(e.document);old.version='0.1';assert.equal(validateInterchange(old).status,'valid');});

test('parent group preserves a single competing nested interval as separate formulas, never a union',()=>{
 const p=structuredClone(profile),d=structuredClone(refs);p.status='synthetic';
 // Use the existing exact sigla, but construct entirely synthetic definitions.
 const wi=s=>d.assertions.find(a=>a.siglum===s).witness;
 d.assertions=d.assertions.filter(a=>['C','z','25','72','125'].includes(a.siglum)).map(a=>({...a,status:'synthetic',scope:{kind:'edition-wide'}}));
 const definition=(g,m,scope)=>({group:wi(g).id,members:m.map(siglum=>({siglum,witness:wi(siglum)})),scope,complete:true,source:'Synthetic nested alternatives',status:'synthetic'});
 const interval=verse=>({kind:'interval',from:at('1',verse),through:at('1',verse)});
 d.groups=[definition('C',['25'],interval('1')),definition('C',['72'],interval('2')),definition('z',['125','C'],{kind:'edition-wide'})];
 const ctx=passage=>({datasets:[d],declarations:p.references,profileStatus:p.status,passage});
 const expansion=passage=>expandWitness(resolveReferenceIdentity('z',span,'witness',ctx(passage)),span,ctx(passage),'z');
 const x=expansion(undefined);assert.equal(x.state,'ambiguous');assert.deepEqual(x.candidates.map(c=>c.value.members.map(m=>m.witness.id.localId)),[['125','25'],['125','72']]);assert.ok(x.candidates.every(c=>c.value.complete));
 for(const [verse,member] of [['1','25'],['2','72']]){const e=expansion(at('1',verse));assert.equal(e.state,'resolved');assert.deepEqual(e.selected.value.members.map(m=>m.witness.id.localId),['125',member]);}
 // Two ambiguous children may share a scoped definition: do not guess independent combinations.
 d.groups[2].members.push({siglum:'C',witness:wi('C')});const y=expansion(undefined);assert.equal(y.state,'unresolved');assert.deepEqual(y.candidates[0].value,{complete:false,members:[{witness:wi('125')}]});
});
