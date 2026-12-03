import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {ingestText,runSemanticWorkbench,parseSyntax,validateSyntaxProfile,reconstructSource,sourceText,diagnosticExport} from '../dist/core/index.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const p=read('../profiles/drafts/genesis.json'),refs=read('../profiles/drafts/genesis-references.json');
const doc=(text,role,profile=p)=>ingestText(text,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic test',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
const run=text=>runSemanticWorkbench(doc('λόγος','main-text'),doc(text,'apparatus'),p,[refs]);
function reading(text){const r=run(text);assert.equal(r.syntax.status,'complete');assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),text);return [r,r.semantics.entries[0].readings[0]];}
const raw=(r,x)=>sourceText(r.syntax.apparatus.source,x.span);
const kind=a=>a.witness.candidates[0].value.kind;
test('registry projection is synchronized, deterministic and edition-specific',()=>{
 const result=spawnSync(process.execPath,['scripts/sync-genesis-lexicon.mjs','--check'],{cwd:new URL('../',import.meta.url),encoding:'utf8'});assert.equal(result.status,0,result.stderr);
 const a=reading('λόγος] β A M Bo LaC 125')[1].attestations;assert.deepEqual(a.map(kind),['manuscript','manuscript','version','version','manuscript']);assert.ok(a.every(x=>x.witness.state==='unresolved'&&x.availability.state==='unresolved'));
 for(const t of ['λόγος] β XYZ','λόγος] β laC','λόγος] β AXYZ'])assert.equal(run(t).syntax.apparatus.fragments[0].status,'unmatched');
 const unknown=reading('λόγος] β 999999')[1].attestations[0];assert.equal(unknown.witness.state,'unresolved');assert.equal(unknown.witness.candidates.length,0);
});
test('profile terminal sets are validated and match whole raw tokens, not substrings',()=>{
 const q=structuredClone(p);const symbol={kind:'token',tokenKind:'word',ruleId:'latin',literals:['Q','ZZ']};q.grammar={start:'start',rules:[{name:'start',alternatives:[[symbol]]}]};delete q.semantics;delete q.references;
 const parse=t=>parseSyntax(doc(t,'apparatus',q),q);
 assert.equal(parse('ZZ').status,'complete');for(const t of ['Z','ZZZ','zz','A'])assert.equal(parse(t).status,'partial');
 for(const bad of [{...symbol,literals:[]},{...symbol,literals:['Q','Q']},{...symbol,literals:['']},{...symbol,literal:'Q'},{...symbol,literals:[5]}]){q.grammar.rules[0].alternatives=[[bad]];assert.equal(validateSyntaxProfile(q).status,'failed');}
});
test('named groups and exact numeric composite groups are not expanded',()=>{
 const [r,a]=reading('λόγος] β d s 344´mg 664txt 75(vid)');assert.deepEqual(a.attestations.map(x=>raw(r,x)),['d','s','344´mg','664txt','75(vid)']);assert.deepEqual(a.attestations.map(kind),['group','group','group','manuscript','manuscript']);assert.deepEqual(a.attestations.flatMap(x=>x.qualifications.map(q=>q.meaning.candidates[0].value)),['marginal-reading','text-reading','uncertain-reading']);assert.ok(a.attestations.every(x=>!x.expansion));assert.equal(run('λόγος] β 999´').syntax.status,'partial');
});
test('linked sigla retain each part without asserting independent positive membership or exclusions',()=>{
 const [r,a]=reading('λόγος] β C-25 72-82 125');assert.deepEqual(a.attestations.map(x=>raw(r,x)),['125']);assert.deepEqual(a.linkedAttestations.map(x=>raw(r,x)),['C-25','72-82']);assert.deepEqual(a.linkedAttestations.map(x=>x.parts.map(y=>raw(r,y))),[['C','25'],['72','82']]);assert.ok(a.linkedAttestations.every(x=>x.relation.state==='unresolved'&&x.parts.every(y=>y.exclusions.length===0)));assert.equal(r.semantics.status,'partial');assert.ok(r.diagnostics.some(x=>x.code==='SEM_WITNESS_LINK_UNRESOLVED'));const json=JSON.parse(diagnosticExport(r,p,[refs],{mode:'api',locator:'synthetic'}));assert.equal(json.run.semantics.entries[0].readings[0].linkedAttestations.length,2);
 for(const t of ['λόγος] β C-','λόγος] β C--25','λόγος] β 72–82'])assert.equal(run(t).syntax.status,'partial');
});
test('mixed attestations and citations keep citation numbers distinct, without guessing locator units',()=>{
 const [r,a]=reading('λόγος] β 664 Hipp I 2.51 Tht IV 465 LaC');assert.deepEqual(a.attestations.map(x=>raw(r,x)),['664','LaC']);assert.deepEqual(a.citations.map(x=>raw(r,x)),['Hipp I 2.51','Tht IV 465']);assert.deepEqual(a.citations[0].ranges.map(x=>[x.value,x.unit]),[['I','other'],['2.51','other']]);assert.deepEqual(a.citations[1].ranges.map(x=>[x.value,x.unit]),[['IV','volume'],['465','page']]);assert.equal(run('λόγος] β Hipp I 27 72').syntax.status,'partial');assert.equal(run('λόγος] β 664**').syntax.status,'partial');
});
