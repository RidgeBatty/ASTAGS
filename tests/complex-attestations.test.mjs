import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,reconstructSource,sourceText,diagnosticExport} from '../dist/core/index.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const profile=read('../profiles/drafts/genesis.json'),refs=read('../profiles/drafts/genesis-references.json');
const source=(text,role,p)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic test',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function run(text,p=profile,datasets=[refs]){const r=runSemanticWorkbench(source('λόγος','main-text',p),source(text,'apparatus',p),p,datasets);assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),text);return r;}
function matched(text,p=profile,datasets=[refs]){const r=run(text,p,datasets);assert.equal(r.syntax.apparatus.fragments[0].status,'matched',text);return [r,r.semantics.entries[0].readings[0]];}
const raw=(r,x)=>sourceText(r.syntax.apparatus.source,x.span??x);
const kind=a=>a.witness.candidates[0].value.kind;
const unsupported=text=>assert.notEqual(run(text).syntax.apparatus.fragments[0].status,'matched',text);

test('exact multi-token group and version identifiers are registry-backed, not arbitrary suffix combinations',()=>{
 const [r,a]=matched('λόγος] β C´’ 15´ BoK BoL Sa1 Sa20 508Gr Armap');
 assert.deepEqual(a.attestations.map(x=>raw(r,x)),['C´’','15´','BoK','BoL','Sa1','Sa20','508Gr','Armap']);
 assert.deepEqual(a.attestations.map(kind),['group','group','version','version','version','version','manuscript','version']);
 assert.equal(a.attestations[6].witness.candidates[0].value.id.localId,'508');
 assert.ok(a.attestations.every(x=>x.witness.state==='unresolved'&&x.availability.state==='unresolved'&&!x.expansion));
 for(const a of ['C´’´','O´’','Sa21','BoZ','Sa1A','509Gr','15´’','999´'])unsupported('λόγος] β '+a);
 const [l,b]=matched('λόγος] β C´’-16 15´-707');assert.equal(b.attestations.length,0);assert.deepEqual(b.linkedAttestations.map(x=>raw(l,x)),['C´’-16','15´-707']);assert.equal(kind(b.linkedAttestations[0].parts[0]),'group');assert.ok(b.linkedAttestations.every(x=>x.relation.state==='unresolved'));
});
test('compound and guarded correction expressions preserve witness identity and qualifier spans',()=>{
 const [r,a]=matched('λόγος] β 46s* 125c1 664c2 75mg* 127 (vid) 508✱(c pr m)');
 assert.deepEqual(a.attestations.map(x=>x.witness.candidates[0].value.id.localId),['46','125','664','75','127','508']);
 assert.deepEqual(a.attestations.map(x=>raw(r,x.qualifications[0])),['s*','c1','c2','mg*',' (vid)','✱(c pr m)']);
 assert.deepEqual(a.attestations.slice(0,5).map(x=>x.qualifications[0].meaning.candidates[0].value),['original-hand-of-supplement','first-corrector','second-corrector','original-hand-marginal-reading','uncertain-reading']);
 assert.equal(a.attestations[5].qualifications[0].meaning.state,'unresolved'); // heavy star role not established
 for(const a of ['125c3','664**','75mg**','508✱(c pr)','125 (xyz)'])unsupported('λόγος] β '+a);
});
test('citation continuations retain ordered source spans and never promote their numeric locators to witnesses',()=>{
 const [r,a]=matched('λόγος] β 125 Eus VIII 1.383 2.67 Tht I 1992te IV 465 BoK');
 assert.deepEqual(a.attestations.map(x=>raw(r,x)),['125','BoK']);
 assert.deepEqual(a.citations.map(x=>raw(r,x)),['Eus VIII 1.383 2.67','Tht I 1992te IV 465']);
 assert.deepEqual(a.citations[0].ranges.map(x=>x.value),['VIII','1.383','2.67']);assert.ok(a.citations[0].ranges.every(x=>x.unit==='other'));
 assert.deepEqual(a.citations[1].ranges.map(x=>x.value),['I','1992','IV','465']);assert.deepEqual(a.citations[1].ranges.map(x=>x.unit),['volume','page','volume','page']);
 assert.equal(raw(r,a.citations[1].qualifications[0]),'te');assert.equal(a.citations[1].qualifications[0].meaning.candidates[0].value,'printed-text-reading');
 for(const c of a.citations)assert.ok(c.ranges.every((x,i)=>raw(r,x)===x.value&&(!i||c.ranges[i-1].span.end<=x.span.start)));
 for(const a of ['Hipp I 27 72','Procop 64 125','Eus VIII','Eus VIII 1.383 XYZ','Tht I 3x'])unsupported('λόγος] β '+a);
});
test('named work grammar associates titles with configured authors and retains unresolved work identity',()=>{
 const [r,a]=matched('λόγος] β BoK LatAmbr Noe 86 Quodv Serm III 2 Ruf Gen I 16');
 assert.deepEqual(a.attestations.map(x=>raw(r,x)),['BoK']);assert.deepEqual(a.citations.map(x=>raw(r,x)),['LatAmbr Noe 86','Quodv Serm III 2','Ruf Gen I 16']);
 assert.deepEqual(a.citations.map(x=>raw(r,x.workNotation[0])),['Noe','Serm','Gen']);
 assert.deepEqual(a.citations.map(x=>x.author.candidates[0].value.id.localId),['Ambr','Quodv','Ruf']);
 assert.ok(a.citations.every(x=>x.work.state==='unresolved'&&x.ranges.every(y=>y.unit==='other')));
 const json=JSON.parse(diagnosticExport(r,profile,[refs],{mode:'api'}));assert.deepEqual(json.run.semantics.entries[0].readings[0].citations,a.citations);
 for(const a of ['LatAmbr Gen 3','LatAug Noe 4','LatUnknown Serm 3','LatAug Serm','Ruf Gen III','Chr XYZ III 1'])unsupported('λόγος] β '+a);
});
test('source-specific recto/verso and following-page locator syntax stays distinct from witness qualifiers',()=>{
 const [r,a]=matched('λόγος] β DialTA 78v DialAZ 3 7 11ss Chr M 83ss 88 VII 213');
 assert.equal(a.attestations.length,0);assert.deepEqual(a.citations.map(x=>x.ranges.map(y=>y.value)),[['78v'],['3','7','11ss'],['83ss','88','VII','213']]);
 assert.equal(raw(r,a.citations[2].workNotation[0]),'M');unsupported('λόγος] β DialTA 78x');
});
test('new citation role mappings are profile-owned and validated independently',()=>{
 const p=structuredClone(profile);p.grammar.rules.find(r=>r.name==='work-title-ambr').alternatives[0][0].literal='Custom';
 const [r,a]=matched('λόγος] β LatAmbr Custom 86',p);assert.equal(raw(r,a.citations[0].workNotation[0]),'Custom');assert.notEqual(run('λόγος] β LatAmbr Noe 86',p).syntax.apparatus.fragments[0].status,'matched');
 for(const mutate of [p=>p.semantics.citation.additionalAuthorRules=['missing'],p=>p.semantics.citation.workRules=['citation-author'],p=>p.semantics.citation.qualificationRule='qualification',p=>p.semantics.citation.additionalLocatorRules=['dialogue-locator','dialogue-locator']]){const q=structuredClone(profile);mutate(q);assert.equal(run('λόγος] β 125',q).semantics.status,'failed');}
});
