import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,reconstructSource,sourceText,createInterchange,validateInterchange} from '../dist/core/index.js';
import {collectAnnotations,partition} from '../web/annotations.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const profile=read('../profiles/drafts/genesis.json'),refs=[read('../profiles/drafts/genesis-references.json')];
const at={edition:profile.edition,work:'Genesis',chapter:'1',verse:'1'};
const src=(text,role,p)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic P06e regression',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function run(text,main='α β γ δ',p=profile){const r=runSemanticWorkbench(src(main,'main-text',p),src(text,'apparatus',p),p,refs,at,undefined,1,'complete-passage');assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),text);return r;}
const raw=(r,x)=>sourceText(r.syntax.apparatus.source,x.span??x);
function matched(text,main,p=profile){const r=run(text,main,p);assert.equal(r.syntax.apparatus.fragments[0].status,'matched',text);assert.notEqual(r.semantics.status,'failed');const e=createInterchange(r,p,refs,{mode:'api',passage:at,section:1});assert.equal(e.status,'valid',JSON.stringify(e.issues));assert.equal(validateInterchange(e.document).status,'valid');return [r,r.semantics.entries[0],r.semantics.entries[0].readings[0]];}
function local(r,a,kind,notation,operand){assert.equal(a.operation.state,'resolved');assert.equal(a.operation.selected.value,kind);assert.equal(a.target.state,'unresolved');assert.deepEqual(a.textSpans,[]);assert.equal(raw(r,a.operation.selected.evidence[0]),notation);assert.deepEqual(a.operation.selected.evidence.slice(1).map(e=>raw(r,e)),operand?[operand]:[]);}
test('destination transposition preserves operand evidence, never implies a swap or insertion',()=>{
 const [r,e,a]=matched('α] tr post γ 125','α β γ');assert.equal(e.lemma.target.state,'resolved');local(r,a,'transposition','tr post γ','γ');assert.deepEqual(a.transpositionOperands,undefined);
 const tags=collectAnnotations(r,profile.semantics).apparatus;const tag=tags.find(t=>t.role==='operator');assert.equal(raw(r,tag),'tr post γ');assert.equal(tag.details.find(d=>d.label==='Written operand (not aligned)').text,'γ');assert.equal(partition(r.syntax.apparatus.source,tags).map(x=>x.text).join(''),'α] tr post γ 125');
 const bad=run('α] tr post 125');assert.notEqual(bad.syntax.apparatus.fragments[0].status,'matched');
});
test('reading-local omission retains its operand and does not inherit even an aligned boundary range',()=>{
 const [r,e,a]=matched('α — fin] om β 125','α β γ');assert.equal(e.lemma.target.state,'resolved');local(r,a,'omission','om β','β');
 const [r2,,b]=matched('α — δ] om β — γ 125');local(r2,b,'omission','om β — γ','β — γ');
 const [r3,,c]=matched('α] β (om β 125) γ 664');assert.deepEqual(c.textSpans.map(s=>raw(r3,s)),['β','γ']);assert.deepEqual(c.attestations.map(s=>raw(r3,s)),['664']);local(r3,c.subreadings[0],'omission','om β','β');assert.deepEqual(c.subreadings[0].attestations.map(s=>raw(r3,s)),['125']);
});
test('slash, punctuation and editorial sign notation are not word alignments or reconstructed readings',()=>{
 const [r,e,a]=matched('α — β / γ — δ] tr 125');assert.equal(e.lemma.target.state,'unresolved');local(r,a,'transposition','tr');
 const [r2,e2,b]=matched('comma] bis scr 730(||)','α, β');assert.equal(e2.lemma.target.state,'unresolved');local(r2,b,'other','bis scr');assert.deepEqual(b.attestations[0].qualifications.map(q=>raw(r2,q)),['(||)']);
 const [r3,,c]=matched('α] sub ÷ 125(ind mend): cf infra');local(r3,c,'other','sub ÷');assert.equal(c.attestations[0].qualifications[0].meaning.state,'unresolved');assert.equal(c.contextualNotes[0].reference.state,'unresolved');
 const [r4,e4,d]=matched('om comma 31','α, β');assert.equal(e4.lemma.target.state,'unresolved');assert.equal(d.operation.selected.value,'omission');assert.equal(collectAnnotations(r4).mainText.length,0);
});
test('multiple sibling nested blocks and citation ranges retain local scope and source text',()=>{
 const [r,,a]=matched('α] β (γ 125) δ (om δ 72) ε 664');assert.deepEqual(a.textSpans.map(s=>raw(r,s)),['β','δ','ε']);assert.deepEqual(a.attestations.map(s=>raw(r,s)),['664']);assert.equal(a.subreadings.length,2);assert.deepEqual(a.subreadings.map(s=>s.attestations.map(x=>raw(r,x))),[['125'],['72']]);assert.ok(a.subreadings.every(s=>s.target.state==='unresolved'));
 const [r2,,b]=matched('α] tr post β Iust Dial LXII 3-5');assert.deepEqual(b.attestations,[]);assert.deepEqual(b.citations[0].ranges.map(x=>x.value),['LXII','3-5']);assert.deepEqual(b.citations[0].workNotation.map(s=>raw(r2,s)),['Dial']);assert.equal(b.citations[0].ranges[1].unit,'other');
});
test('local operations are configured and cannot authorize neighbouring implicit lemma inference',()=>{
 const r=run('β α 125 | γ] tr post δ 664','α β γ δ');assert.equal(r.semantics.entries[0].lemma.target.state,'unresolved');
 const p=structuredClone(profile);p.grammar.rules.find(r=>r.name==='destination-transposition').alternatives[0][2].literal='after';const [r2,,a]=matched('α] tr after β 125','α β',p);local(r2,a,'transposition','tr after β','β');
 for(const change of [{scope:'guess'},{operandRule:'missing'},{operandRule:'destination-transposition'},{placement:'after'}]){const bad=structuredClone(profile);Object.assign(bad.semantics.operations.find(o=>o.rule==='destination-transposition'),change);assert.equal(run('α] tr post β 125','α β',bad).semantics.status,'failed');}
 const [r3,e3,b]=matched('pr γ 125');assert.equal(e3.lemma.notation,'implicit');assert.equal(e3.lemma.target.state,'unresolved');assert.equal(b.operation.selected.value,'addition');assert.equal(b.target,undefined);assert.equal(collectAnnotations(r3).mainText.length,0);
});
