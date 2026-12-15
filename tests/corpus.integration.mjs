// Requires the original private test inputs. Not included in the distributable repository.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {build71Profile,build70Profile,build54Profile,build56Profile,build57Profile,build58Profile,build59Profile,build60Profile} from './fixtures/build54-profile.mjs';
import {ingestUtf8, indexDocument, selectPassage, tokenize, reconstructSource, sourceText, runWorkbench, parseSyntax, excerptDocument, runSemanticWorkbench, diagnosticExport, loadSyntaxProfile, loadReferenceDataset, loadEditionEvidence, createEvidenceRegistry, bindEditionEvidence, createInterchange, bindStructuralRoles, inspectReconstruction, reconstructionEditViews, reconstructionScopeObservations, compareReconstructionScope} from '../dist/core/index.js';
import {collectAnnotations,partition} from '../web/annotations.js';
const genesis=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis.json',import.meta.url)));
// Isaiah's layout can be tested independently of semantics; never run it as a Genesis edition.
const isaiah={...genesis,id:'isaiah-preservation-test-only',edition:{id:'isaiah-preservation-test-only',version:'1'},documentLayout:{format:'accordance-plain-v1',work:'Isaiah',mainPrefix:'Is.',apparatusVolume:'XIV'}};
const hashes={
 'apparatus/gen.txt':'4e8c793b8a0db6c663ff3a202dacc3e81da0c6fb5d66e5bda74a5c70990ecd13',
 'apparatus/isa.txt':'c6605753293a74b89e1f91a8f88b35eab9526f053633d51d243dc117c196c59d',
 'maintext/gen.txt':'36248c3e9452433319af5f6abc6a8fd45a6f877db9ee14c53a9b88910583faba',
 'maintext/isa.txt':'5184799c4881c354e897276f70115f93c897d35a3b0e27c6d096cd24d2ab5aab'
};
function load(path,profile,role){const bytes=readFileSync(new URL(`../test-input/${path}`,import.meta.url));assert.equal(createHash('sha256').update(bytes).digest('hex'),hashes[path],`Unexpected corpus revision: ${path}`);const r=ingestUtf8(bytes,{id:{edition:profile.edition,kind:'source',localId:path},role,provenance:{origin:`private archive: ${path}`,rights:'restricted'},formatting:{status:'not-provided'}});assert.equal(r.status,'complete');assert.deepEqual(Buffer.from(r.original.bytes),bytes);return {bytes,doc:r.source};}
function coverage(index){let end=0;for(const r of index.records){assert.equal(r.span.start,end);end=r.span.end;}assert.equal(end,index.source.text.length);assert.equal(index.records.map(r=>sourceText(index.source,r.span)).join(''),index.source.text);}
for(const [book,p,verseCount,passageCount] of [['gen',genesis,1530,58],['isa',isaiah,1290,225]])test(`${book}: exact bytes and record coverage for both original documents`,()=>{for(const [role,path,count] of [['main-text',`maintext/${book}.txt`,verseCount],['apparatus',`apparatus/${book}.txt`,passageCount]]){const {bytes,doc}=load(path,p,role);const ts=tokenize(doc,p);assert.notEqual(ts.status,'failed');assert.deepEqual(Buffer.from(reconstructSource(doc,ts.tokens),'utf8'),bytes);const i=indexDocument(doc,p);coverage(i);assert.equal(i.records.filter(r=>r.kind==='passage').length,count);assert.equal(i.diagnostics.length,0);}});
test('Genesis original: section/page metadata, passage selection and end-to-end syntax preservation',()=>{
 const m=indexDocument(load('maintext/gen.txt',genesis,'main-text').doc,genesis),a=indexDocument(load('apparatus/gen.txt',genesis,'apparatus').doc,genesis);
 assert.equal(a.records.filter(r=>r.kind==='page').length,8);assert.equal(a.records.filter(r=>r.kind==='kopfleiste').length,8);assert.equal(a.records.filter(r=>r.kind==='section-divider').length,8);assert.equal(a.records.filter(r=>r.kind==='continuation').length,6);
 const second=a.records.find(r=>r.section===2&&r.page==='82'&&r.verse==='30');assert.equal(second.chapter,'1'); // App II may return to an earlier chapter on the page.
 const counts={selected:0,matched:0,unmatched:0,ambiguous:0,incomplete:0};
 for(const [i,r] of a.records.entries()){if(!r.chapter||r.throughVerse)continue;const s=selectPassage(m,a,i);counts.selected++;assert.equal(sourceText(m.source,s.mainText.parentSpan),s.mainText.text);assert.equal(sourceText(a.source,s.apparatus.parentSpan),s.apparatus.text);const result=runWorkbench(s.mainText,s.apparatus,genesis);const out=result.apparatus;assert.equal(reconstructSource(out.source,out.tokens),out.source.text);assert.equal(out.fragments.map(f=>sourceText(out.source,f.span)).join(''),out.source.text);for(const f of out.fragments)if(Object.hasOwn(counts,f.status))counts[f.status]++;
 if(r.chapter==='1'&&r.verse==='2'&&r.section===1){assert.ok(out.fragments.some(f=>f.status==='matched'&&sourceText(out.source,f.span).trim()==='τῆς] του 125'));}}
 assert.equal(counts.selected,62);assert.ok(counts.matched>0);assert.ok(counts.unmatched>0);assert.equal(counts.incomplete,0);console.log('Genesis syntax baseline (not semantic accuracy):',counts);
});
test('real inline bar regression and double-bar retention in original Genesis',()=>{
 const {doc}=load('apparatus/gen.txt',genesis,'apparatus');for(const needle of ['βιβ|βλος','730(||)','79(|)']){const i=doc.text.indexOf(needle);assert.ok(i>=0,needle);const excerpt=excerptDocument(doc,{source:doc.id,start:i,end:i+needle.length},'bar evidence');const result=parseSyntax(excerpt,genesis);assert.ok(result.fragments.every(f=>f.status!=='boundary'));assert.equal(result.fragments.map(f=>sourceText(excerpt,f.span)).join(''),needle);}
});

test('Genesis 1:1 apparatus I: exact source, aligned lemma, separate citation and unresolved arrow in diagnostic export',()=>{
 const refs=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url)));
 const m=indexDocument(load('maintext/gen.txt',genesis,'main-text').doc,genesis),a=indexDocument(load('apparatus/gen.txt',genesis,'apparatus').doc,genesis);
 const i=a.records.findIndex(r=>r.kind==='passage'&&r.chapter==='1'&&r.verse==='1'&&r.section===1),s=selectPassage(m,a,i);
 const passage={edition:genesis.edition,work:'Genesis',chapter:'1',verse:'1'};const r=runSemanticWorkbench(s.mainText,s.apparatus,genesis,[refs],passage,undefined,1);
 assert.equal(r.syntax.apparatus.fragments[0].status,'matched');assert.equal(r.semantics.status,'partial');assert.equal(r.syntax.mainTokens.diagnostics.length,0);
 const [e]=r.semantics.entries;assert.equal(e.lemma.target.state,'resolved');assert.equal(e.lemma.target.selected.value.segments[0].start,11);assert.equal(e.lemma.target.selected.value.segments[0].end,19);
 const [first,second]=e.readings;assert.equal(first.attestations[0].witness.candidates[0].value.id.localId,'664');assert.equal(first.attestations[0].witness.state,'unresolved');assert.equal(second.attestations.length,0);assert.deepEqual(second.citations[0].ranges.map(x=>x.value),['I','27']);assert.equal(second.contextualNotes[0].meaning.state,'ambiguous');
 const exported=JSON.parse(diagnosticExport(r,genesis,[refs],{mode:'documents',passage,section:1,page:s.record.page,kopfleiste:{span:s.record.kopfleiste,text:sourceText(a.source,s.record.kopfleiste)}}));
 assert.equal(exported.run.syntax.apparatus.source.parentSpan.start,1474);const span=exported.sourceCoordinates.find(x=>x.excerpt.source.localId===s.mainText.id.localId&&x.excerpt.start===11&&x.excerpt.end===19);assert.equal(span.original.start,20);assert.equal(span.original.end,28);
});

test('Genesis original 1:30: linked witness expressions remain separate from individual positive attestations',()=>{
 const refs=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url)));
 const m=indexDocument(load('maintext/gen.txt',genesis,'main-text').doc,genesis),a=indexDocument(load('apparatus/gen.txt',genesis,'apparatus').doc,genesis);
 const index=a.records.findIndex(r=>r.kind==='passage'&&r.section===1&&r.chapter==='1'&&r.verse==='30');assert.ok(index>=0);
 const s=selectPassage(m,a,index),r=runSemanticWorkbench(s.mainText,s.apparatus,genesis,[refs],{edition:genesis.edition,work:'Genesis',chapter:'1',verse:'30'},undefined,1);
 const e=r.semantics.entries.find(e=>e.lemma&&sourceText(s.apparatus,e.lemma.span)==='ἑαυτῷ');assert.ok(e);assert.equal(e.syntax,'matched');assert.equal(e.readings.length,2);
 const [first,second]=e.readings;assert.deepEqual(first.attestations.map(a=>sourceText(s.apparatus,a.span)),['M','106','319']);assert.deepEqual(first.linkedAttestations.map(a=>sourceText(s.apparatus,a.span)),['72-82','346*-527']);assert.ok(first.linkedAttestations.every(a=>a.relation.state==='unresolved'));assert.equal(second.operation.selected.value,'addition');assert.equal(reconstructSource(s.apparatus,r.syntax.apparatus.tokens),s.apparatus.text);
});

test('Genesis original: occurrence, inclusive range, standalone omission and implicit reading are distinct structures',()=>{
 const refs=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url)));
 const m=indexDocument(load('maintext/gen.txt',genesis,'main-text').doc,genesis),a=indexDocument(load('apparatus/gen.txt',genesis,'apparatus').doc,genesis);
 function get(verse,starts){for(const [i,record] of a.records.entries()){if(record.section!==1||record.chapter!=='1'||record.verse!==verse||record.throughVerse)continue;const s=selectPassage(m,a,i),r=runSemanticWorkbench(s.mainText,s.apparatus,genesis,[refs],{edition:genesis.edition,work:'Genesis',chapter:'1',verse},undefined,1);const e=r.semantics.entries.find(e=>sourceText(s.apparatus,e.span).trimStart().startsWith(starts));if(!e)continue;assert.equal(e.syntax,'matched');assert.equal(reconstructSource(s.apparatus,r.syntax.apparatus.tokens),s.apparatus.text);return {s,e};}assert.fail(`No matched original fragment: ${verse} ${starts}`);}

 const om=get('4','om τὸ φῶς');assert.equal(om.e.readings[0].operation.selected.value,'omission');assert.equal(om.e.lemma.target.state,'resolved');assert.equal(sourceText(om.s.mainText,om.e.lemma.target.selected.value.segments[0]),'τὸ φῶς');assert.equal(om.e.readings[0].textSpans.length,0);
 const ordinal=get('9','εἰς 2o]');assert.equal(ordinal.e.lemma.target.state,'resolved');assert.equal(ordinal.e.lemma.target.selected.value.segments[0].start,162);
 const range=get('24','γῆ — ζῶσαν]');assert.equal(range.e.lemma.target.state,'resolved');assert.equal(sourceText(range.s.mainText,range.e.lemma.target.selected.value.segments[0]),range.s.mainText.text.slice(32,46));
 const implicit=get('2','αορατος ην η γη Hipp');assert.equal(implicit.e.lemma.notation,'implicit');assert.equal(implicit.e.lemma.target.state,'unresolved');assert.equal(implicit.e.readings[0].operation.state,'unresolved');assert.equal(implicit.e.readings[0].citations.length,1);
 const uncertain=get('25','om καί 1o');assert.equal(uncertain.e.lemma.target.state,'unresolved');assert.match(uncertain.e.lemma.target.reason,/case\/accent/);
});

test('Genesis original: arc omissions, abbreviated/boundary lemmas, prepend and agreement/citation syntax',()=>{
 const refs=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url)));
 const m=indexDocument(load('maintext/gen.txt',genesis,'main-text').doc,genesis),a=indexDocument(load('apparatus/gen.txt',genesis,'apparatus').doc,genesis);
 function get(verse,starts){for(const [i,record] of a.records.entries()){if(record.section!==1||record.chapter!=='1'||record.verse!==verse||record.throughVerse)continue;const s=selectPassage(m,a,i),r=runSemanticWorkbench(s.mainText,s.apparatus,genesis,[refs],{edition:genesis.edition,work:'Genesis',chapter:'1',verse},undefined,1);const e=r.semantics.entries.find(e=>sourceText(s.apparatus,e.span).trimStart().startsWith(starts));if(!e)continue;assert.equal(e.syntax,'matched');assert.equal(reconstructSource(s.apparatus,r.syntax.apparatus.tokens),s.apparatus.text);return {s,e,rd:e.readings[0]};}assert.fail(`No matched original fragment: ${verse} ${starts}`);}
 const arc=get('8','καί 3o ◠4o');assert.equal(arc.rd.operation.selected.value,'omission');assert.equal(arc.rd.omissionCause.selected.value,'homoioteleuton');assert.equal(arc.e.lemma.target.state,'unresolved');assert.deepEqual(arc.rd.attestations.map(x=>sourceText(arc.s.apparatus,x.span)),['707','664']);
 const cross=get('7','στερέωμα ◠ (8)');assert.equal(cross.e.lemma.target.state,'unresolved');assert.equal(cross.rd.omissionCause.selected.value,'homoioteleuton');
 const bound=get('3','om καί 2o — fin');assert.equal(bound.rd.operation.selected.value,'omission');assert.equal(bound.e.lemma.target.state,'unresolved');
 const abbrev=get('9','om τὸ ὕδ. τὸ ὑποκ. 2o');assert.equal(abbrev.e.lemma.target.state,'resolved');assert.equal(sourceText(abbrev.s.mainText,abbrev.e.lemma.target.selected.value.segments[0]),'τὸ ὕδωρ τὸ ὑποκάτω');
 const prepend=get('24','γένος 1o] pr το Procop 105');assert.equal(prepend.rd.placement.selected.value,'before');assert.equal(prepend.rd.citations[0].ranges[0].value,'105');assert.equal(prepend.rd.citations[0].ranges[0].unit,'other');
 const agree=get('12','om ἐπὶ τῆς γῆς LaC Syh = 𝔐');assert.deepEqual(agree.rd.attestations.map(x=>sourceText(agree.s.apparatus,x.span)),['LaC','Syh']);assert.equal(sourceText(agree.s.apparatus,agree.rd.agreements[0].targets[0]),'𝔐');assert.equal(agree.rd.agreements[0].scope.state,'unresolved');
});

test('Genesis original: compound sigla, version identifiers, correction and citation continuation/work notation',()=>{
 const refs=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url)));
 const m=indexDocument(load('maintext/gen.txt',genesis,'main-text').doc,genesis),a=indexDocument(load('apparatus/gen.txt',genesis,'apparatus').doc,genesis);
 function get(verse,starts){for(const [i,record] of a.records.entries()){if(record.section!==1||record.chapter!=='1'||record.verse!==verse||record.throughVerse)continue;const s=selectPassage(m,a,i),r=runSemanticWorkbench(s.mainText,s.apparatus,genesis,[refs],{edition:genesis.edition,work:'Genesis',chapter:'1',verse},undefined,1);const e=r.semantics.entries.find(e=>sourceText(s.apparatus,e.span).trimStart().startsWith(starts));if(!e)continue;assert.equal(reconstructSource(s.apparatus,r.syntax.apparatus.tokens),s.apparatus.text);return {s,e,r};}assert.fail(`No original fragment: ${verse} ${starts}`);}
 const group=get('25','γένος 1o] + αυτων 15´-707');assert.equal(group.e.syntax,'matched');assert.equal(group.e.readings[0].linkedAttestations[0].parts[0].witness.candidates[0].value.kind,'group');assert.equal(sourceText(group.s.apparatus,group.e.readings[0].linkedAttestations[0].span),'15´-707');assert.equal(group.e.readings[0].linkedAttestations[0].relation.state,'unresolved');
 const composite=get('25','om τῆς γῆς 1o C´’');assert.equal(composite.e.syntax,'matched');assert.equal(sourceText(composite.s.apparatus,composite.e.readings[0].linkedAttestations[0].span),'C´’-16');
 const locators=get('14','om τοῦ 2o  — νυκτός');assert.equal(locators.e.syntax,'matched');assert.deepEqual(locators.e.readings[0].citations[0].ranges.map(x=>x.value),['VIII','1.383','2.67']);assert.deepEqual(locators.e.readings[0].attestations.map(x=>sourceText(locators.s.apparatus,x.span)),['59','Syh']);
 const work=get('28','om πάντων 1o');assert.equal(work.e.syntax,'matched');assert.deepEqual(work.e.readings[0].citations.map(c=>sourceText(work.s.apparatus,c.workNotation[0])),['Noe','Serm','Gen']);assert.ok(work.e.readings[0].citations.every(c=>c.work.state==='unresolved'));assert.ok(work.e.readings[0].attestations.some(x=>sourceText(work.s.apparatus,x.span)==='BoK'));
 const corrector=get('28','πάντων τῶν 1o]');assert.equal(corrector.e.syntax,'matched');assert.equal(sourceText(corrector.s.apparatus,corrector.e.readings[0].attestations[0].qualifications[0].span),'✱(c pr m)');assert.equal(corrector.e.readings[0].attestations[0].qualifications[0].meaning.state,'unresolved');
});

test('Genesis original: counter-attestations, lemma-side evidence, suffix notation and transpositions',()=>{
 const refs=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url)));
 const m=indexDocument(load('maintext/gen.txt',genesis,'main-text').doc,genesis),a=indexDocument(load('apparatus/gen.txt',genesis,'apparatus').doc,genesis);
 function get(verse,starts){for(const [i,record] of a.records.entries()){if(record.section!==1||record.chapter!=='1'||record.verse!==verse||record.throughVerse)continue;const s=selectPassage(m,a,i),r=runSemanticWorkbench(s.mainText,s.apparatus,genesis,[refs],{edition:genesis.edition,work:'Genesis',chapter:'1',verse},undefined,1);const e=r.semantics.entries.find(e=>sourceText(s.apparatus,e.span).trimStart().startsWith(starts));if(!e)continue;assert.equal(e.syntax,'matched');assert.equal(reconstructSource(s.apparatus,r.syntax.apparatus.tokens),s.apparatus.text);return {s,e,rd:e.readings[0]};}assert.fail(`No matched original fragment: ${verse} ${starts}`);}
 const group=get('25','om αὐτῶν 122 508 La');assert.deepEqual(group.rd.attestations.map(x=>sourceText(group.s.apparatus,x.span)),['122','508','La','Bo']);assert.deepEqual(group.rd.citations,[]);const counter=group.rd.counterEvidence[0];assert.equal(sourceText(group.s.apparatus,counter.preceding),'La');assert.equal(counter.meaning.selected.value,'lemma-support');assert.equal(counter.relation.state,'unresolved');assert.equal(counter.citations[0].author.candidates[0].value.id.localId,'Hes');assert.equal(counter.citations[0].ranges[0].value,'3');
 const arc=get('2','καί 2o◠3o 414');assert.deepEqual(arc.rd.counterEvidence[0].locatorNotation.map(x=>sourceText(arc.s.apparatus,x)),['LIX','3']);assert.deepEqual(arc.rd.attestations.map(x=>sourceText(arc.s.apparatus,x.span)),['414']);assert.equal(arc.rd.omissionCause.selected.value,'homoioteleuton');
 const lemma=get('2','τοῦ ὕδατος La]');assert.equal(sourceText(lemma.s.apparatus,lemma.e.lemma.span),'τοῦ ὕδατος');assert.equal(sourceText(lemma.s.apparatus,lemma.e.lemmaEvidence.attestations[0].span),'La');assert.deepEqual(lemma.rd.attestations.map(x=>sourceText(lemma.s.apparatus,x.span)),['La','Bo']);
 const suffix=get('12','ἐξήνεγκεν] -ηγαγεν');assert.equal(suffix.rd.variantNotation.expansion.state,'unresolved');assert.equal(sourceText(suffix.s.apparatus,suffix.rd.textSpans[0]),'-ηγαγεν');
 const tr=get('4','tr φωτός et σκότους');assert.equal(tr.rd.operation.selected.value,'transposition');assert.deepEqual(tr.rd.transpositionOperands.map(x=>sourceText(tr.s.apparatus,x)),['φωτός','σκότους']);assert.equal(tr.e.lemma.target.state,'resolved');assert.deepEqual(tr.e.lemma.target.selected.value.segments.map(s=>sourceText(tr.s.mainText,s)),['φωτὸς','σκότους']);assert.deepEqual(tr.rd.target,tr.e.lemma.target);
 const cod=get('26','fin] + και εγενετο');assert.equal(cod.rd.attestations.find(x=>sourceText(cod.s.apparatus,x.span)==='Latcod 111').witness.candidates[0].value.id.localId,'508');
});

test('Genesis original: nested suffix alternatives, repeated works, cross-references, elision and version-local exclusions',()=>{
 const refs=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url)));
 const m=indexDocument(load('maintext/gen.txt',genesis,'main-text').doc,genesis),a=indexDocument(load('apparatus/gen.txt',genesis,'apparatus').doc,genesis);
 function get(verse,starts){for(const [i,record] of a.records.entries()){if(record.section!==1||record.chapter!=='1'||record.verse!==verse||record.throughVerse)continue;const s=selectPassage(m,a,i),r=runSemanticWorkbench(s.mainText,s.apparatus,genesis,[refs],{edition:genesis.edition,work:'Genesis',chapter:'1',verse},undefined,1);const e=r.semantics.entries.find(e=>sourceText(s.apparatus,e.span).trimStart().startsWith(starts));if(!e)continue;assert.equal(e.syntax,'matched');assert.equal(reconstructSource(s.apparatus,r.syntax.apparatus.tokens),s.apparatus.text);return {s,e,rd:e.readings[0],raw:x=>sourceText(s.apparatus,x.span??x)};}assert.fail(`No matched original fragment: ${verse} ${starts}`);}
 const n=get('14','γῆς] + και αρχειν');assert.equal(n.rd.operation.selected.value,'addition');assert.deepEqual(n.rd.subreadings.map(x=>n.raw(x.textSpans[0])),['-χην','-χετωσαν']);assert.deepEqual(n.rd.subreadings.map(x=>x.attestations.map(n.raw)),[['392'],['D']]);assert.deepEqual(n.rd.textSpans.map(n.raw),['και αρχειν','της ημερας και της νυκτος']);assert.ok(n.rd.subreadings.every(x=>x.nestedScope.state==='unresolved'));assert.equal(n.rd.contextualNotes[0].reference.state,'unresolved');assert.equal(n.raw(n.rd.contextualNotes[0].targetNotation),'18');assert.ok(n.rd.citations.some(x=>x.author.candidates.some(a=>a.value.id.localId==='PsMar')));
 const repeat=get('21','γένος] + αυτων 646');const c=repeat.rd.counterEvidence[0].citations.find(x=>x.author.candidates.some(a=>a.value.id.localId==='Aug'));assert.deepEqual(c.ranges.map(x=>x.value),['I','24']);assert.deepEqual(c.workContinuations.map(x=>x.ranges.map(v=>v.value)),[['III','1','12']]);assert.equal(repeat.raw(c.workContinuations[0].workNotation[0]),'Gen ad litt');assert.equal(repeat.rd.citations.length,0);
 const cf=get('9','συνήχθη]');assert.equal(cf.raw(cf.rd.contextualNotes[0].targetNotation),'supra');assert.equal(cf.rd.contextualNotes[0].reference.state,'unresolved');
 const excl=get('12','om αὐτοῦ La Aeth-P');assert.deepEqual(excl.rd.attestations.map(excl.raw),['La']);assert.equal(excl.raw(excl.rd.versionExclusions[0].member),'P');assert.equal(excl.rd.versionExclusions[0].memberIdentity.state,'unresolved');
 const elided=get('12','καὶ καθ᾿ ὁμοιότητα');assert.equal(elided.raw(elided.e.lemma),'καὶ καθ᾿ ὁμοιότητα');assert.equal(elided.e.lemma.target.state,'resolved');assert.deepEqual(elided.e.lemma.target.selected.value.segments.map(x=>sourceText(elided.s.mainText,x)),['καὶ καθ᾿ ὁμοιότητα']);assert.equal(elided.rd.operation.selected.value,'omission');
});
test('Genesis original: papyrus 912¹ plain-text alias has evidence-linked physical identity candidate',()=>{
 const refs=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url)));
 const m=indexDocument(load('maintext/gen.txt',genesis,'main-text').doc,genesis),a=indexDocument(load('apparatus/gen.txt',genesis,'apparatus').doc,genesis);
 const index=a.records.findIndex(r=>r.section===1&&r.chapter==='1'&&r.verse==='5'&&sourceText(a.source,r.content).includes('9121'));assert.ok(index>=0);
 const s=selectPassage(m,a,index),run=runSemanticWorkbench(s.mainText,s.apparatus,genesis,[refs],{edition:genesis.edition,work:'Genesis',chapter:'1',verse:'5'},undefined,1);
 const w=run.semantics.entries.flatMap(e=>e.readings).flatMap(r=>r.attestations).find(w=>sourceText(s.apparatus,w.span)==='9121');assert.ok(w);assert.equal(w.witness.state,'unresolved');assert.equal(w.witness.candidates[0].value.id.localId,'912');assert.equal(w.availability.state,'unresolved');assert.equal(reconstructSource(s.apparatus,run.syntax.apparatus.tokens),s.apparatus.text);
});

test('Genesis original: all selectable regular apparatus records export valid interchange with exact source and ledger',async()=>{
 const {createInterchange,validateInterchange}=await import('../dist/core/index.js');
 const refs=[JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url)))];
 const m=indexDocument(load('maintext/gen.txt',genesis,'main-text').doc,genesis),a=indexDocument(load('apparatus/gen.txt',genesis,'apparatus').doc,genesis);let count=0;
 for(const [i,record] of a.records.entries()){if(record.section!==1||!record.chapter||record.throughVerse)continue;const s=selectPassage(m,a,i),passage={edition:genesis.edition,work:'Genesis',chapter:record.chapter,verse:record.verse};const context={mode:'documents',association:record.association,passage,section:1,page:record.page,...(record.kopfleiste?{kopfleiste:{span:record.kopfleiste,text:sourceText(a.source,record.kopfleiste)}}:{})};const run=runSemanticWorkbench(s.mainText,s.apparatus,genesis,refs,record.association==='explicit'?passage:undefined,undefined,1,undefined,record.association==='explicit'?context.kopfleiste:undefined);const result=createInterchange(run,genesis,refs,context);assert.equal(result.status,'valid',`${record.chapter}:${record.verse} ${JSON.stringify(result.issues)}`);const repeated=runSemanticWorkbench(s.mainText,s.apparatus,genesis,refs,record.association==='explicit'?passage:undefined,undefined,1,undefined,record.association==='explicit'?context.kopfleiste:undefined);const second=createInterchange(repeated,genesis,refs,context);assert.equal(second.status,'valid');assert.equal(second.json,result.json,'Interchange must be byte-identical across independent runs');const doc=JSON.parse(result.json);assert.equal(validateInterchange(doc).status,'valid');assert.deepEqual(doc.entries,run.semantics.entries);assert.equal(doc.sources[0].text,s.mainText.text);assert.equal(doc.fragments.map(f=>sourceText(doc.sources[1],f.span)).join(''),s.apparatus.text);count++;}
 assert.equal(count,37);
});

test('P06 private corpus: remainder and compound-qualification recovery preserve all source and no inferred remainder membership',()=>{
 const refs=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url)));
 const m=indexDocument(load('maintext/gen.txt',genesis,'main-text').doc,genesis),a=indexDocument(load('apparatus/gen.txt',genesis,'apparatus').doc,genesis);
 let remainder=0,compound=0,opaque=0;
 for(const [i,record] of a.records.entries()){
  if(record.section!==1||!['passage','continuation'].includes(record.kind)||!record.chapter||!record.verse||record.throughVerse)continue;
  let s;try{s=selectPassage(m,a,i);}catch{continue;}
  const at={edition:genesis.edition,work:'Genesis',chapter:record.chapter,verse:record.verse},explicit=record.association==='explicit';
  const header=explicit&&record.kopfleiste?{span:record.kopfleiste,text:sourceText(a.source,record.kopfleiste)}:undefined;
  const r=runSemanticWorkbench(s.mainText,s.apparatus,genesis,[refs],explicit?at:undefined,undefined,1,explicit?'complete-passage':undefined,header);
  assert.equal(reconstructSource(s.apparatus,r.syntax.apparatus.tokens),s.apparatus.text);
  for(const t of r.semantics.kopfleiste?.terms??[]){if(t.raw==='(-i)'){opaque++;assert.equal(t.notation,'opaque');assert.equal(sourceText(a.source,t.span),t.raw);assert.equal(t.membership,undefined);assert.notEqual(r.semantics.kopfleiste.universe.state,'resolved');}}
  for(const e of r.semantics.entries)for(const rd of e.readings){for(const x of rd.remainders??[]){remainder++;assert.equal(sourceText(s.apparatus,x.span),'rell');assert.equal(x.witnessSet.state,'unresolved');assert.deepEqual(x.witnessSet.candidates,[]);assert.ok(!rd.attestations.length);}for(const w of rd.attestations)for(const q of w.qualifications){if(['txt (c pr m)','* (c pr m)'].includes(sourceText(s.apparatus,q.span))){compound++;assert.equal(q.meaning.state,'unresolved');}}}
 }
 assert.equal(remainder,1);assert.ok(compound>=2);assert.ok(opaque>0);
});
test('P06b real remainder cases: complex explicit group and cross-page orphan remain unresolved, preserving the prior explicit anchor',()=>{
 const refs=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url)));
 const m=indexDocument(load('maintext/gen.txt',genesis,'main-text').doc,genesis),a=indexDocument(load('apparatus/gen.txt',genesis,'apparatus').doc,genesis);
 const cases=a.records.map((r,i)=>({r,i})).filter(({r})=>r.section===1&&['passage','continuation'].includes(r.kind)&&sourceText(a.source,r.content).includes('rell'));
 assert.equal(cases.length,2);
 for(const {r,i} of cases){const s=selectPassage(m,a,i),explicit=r.association==='explicit',at={edition:genesis.edition,work:'Genesis',chapter:r.chapter,verse:r.verse};
  const out=runSemanticWorkbench(s.mainText,s.apparatus,genesis,[refs],explicit?at:undefined,undefined,1,explicit?'complete-passage':undefined,explicit&&r.kopfleiste?{span:r.kopfleiste,text:sourceText(a.source,r.kopfleiste)}:undefined);
  assert.equal(reconstructSource(s.apparatus,out.syntax.apparatus.tokens),s.apparatus.text);const raw=out.syntax.apparatus.fragments.find(f=>sourceText(s.apparatus,f.span).includes('rell'));assert.ok(raw);
  const remainders=out.semantics.entries.flatMap(e=>e.readings.flatMap(x=>x.remainders??[]));
  if(explicit){assert.equal(r.verse,'22');assert.equal(r.page,'79');assert.equal(raw.status,'matched');assert.equal(remainders.length,1);assert.equal(remainders[0].witnessSet.state,'unresolved');assert.equal(remainders[0].scope,undefined);}
  else{assert.equal(r.verse,'29');assert.equal(r.page,'82');assert.equal(r.continuationAnchor.page,'81');assert.equal(r.continuationAnchor.crossesPage,true);assert.ok(sourceText(a.source,r.continuationAnchor.span).trimEnd().endsWith('739'));assert.equal(raw.status,'unmatched');assert.deepEqual(remainders,[]);assert.equal(out.semantics.kopfleiste,undefined);assert.equal(out.semantics.completeMainTextPassage,undefined);}
 }
});

test('Genesis original 1:6: fault-tolerant candidate framing isolates both damaged units, preserving established semantics and all source spans',()=>{
 const refs=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url)));
 const m=indexDocument(load('maintext/gen.txt',genesis,'main-text').doc,genesis),a=indexDocument(load('apparatus/gen.txt',genesis,'apparatus').doc,genesis);
 const i=a.records.findIndex(r=>r.kind==='passage'&&r.section===1&&r.chapter==='1'&&r.verse==='6');const s=selectPassage(m,a,i),r=runSemanticWorkbench(s.mainText,s.apparatus,genesis,[refs]);
 const f=r.syntax.apparatus.fragments.at(-1),parts=f.framingRecovery;assert.equal(f.status,'unmatched');assert.ok(parts);assert.equal(parts.filter(p=>p.status==='matched').length,5);assert.equal(parts.filter(p=>p.status==='unmatched').length,2);assert.equal(parts.filter(p=>p.status==='unmatched'&&p.recovery?.some(x=>x.role==='head'&&x.candidates.length===1)).length,1);
 assert.equal(parts.map(p=>sourceText(s.apparatus,p.span)).join(''),sourceText(s.apparatus,f.span));assert.deepEqual(r.syntax.apparatus.diagnostics.filter(d=>d.code==='PARSE_FRAMING_DAMAGE').map(d=>sourceText(s.apparatus,d.span)),[')', '[']);
 assert.equal(r.semantics.entries.length,1);assert.equal(r.semantics.entries[0].lemma.target.state,'resolved');assert.equal(reconstructSource(s.apparatus,r.syntax.apparatus.tokens),s.apparatus.text);
});

test('P06d: real Genesis foreign readings retain written text and unresolved equivalence; previous framing remains provisional',()=>{
 const refs=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url)));
 const m=indexDocument(load('maintext/gen.txt',genesis,'main-text').doc,genesis),a=indexDocument(load('apparatus/gen.txt',genesis,'apparatus').doc,genesis);
 const found=new Set();let repeats=0;
 for(const [i,record] of a.records.entries()){
  if(record.section!==1||!record.chapter||record.throughVerse)continue;
  const s=selectPassage(m,a,i),r=runSemanticWorkbench(s.mainText,s.apparatus,genesis,[refs],{edition:genesis.edition,work:'Genesis',chapter:record.chapter,verse:record.verse},undefined,1);
  for(const entry of r.semantics.entries){
   for(const reading of entry.readings){const written=reading.textSpans.map(span=>sourceText(s.apparatus,span)).join(' ');if(!/^(aquae|maris|nostram|omnia|quod|terrae|tunc|et pecoribus terrae)$/.test(written))continue;found.add(written);assert.equal(reading.variantNotation.expansion.state,'unresolved');if(!reading.operatorSpans?.length&&reading.operation.state==='resolved')assert.equal(reading.operation.selected.value,'addition');}
   if(/\b1o 2o\b/.test(sourceText(s.apparatus,entry.lemma.span))){repeats++;assert.equal(entry.lemma.target.state,'unresolved');}
  }
  assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),s.apparatus.text);
 }
 assert.ok(found.size>=5,`Recognized foreign forms: ${[...found].join(', ')}`);assert.ok(repeats>=1);
});

test('P06e: actual destination transpositions, reading-local omissions and punctuation notation retain distinct unresolved targets',()=>{
 const refs=[JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url)))];
 const m=indexDocument(load('maintext/gen.txt',genesis,'main-text').doc,genesis),a=indexDocument(load('apparatus/gen.txt',genesis,'apparatus').doc,genesis);
 const found=new Set();
 for(const [i,record] of a.records.entries()){
  if(record.section!==1||record.chapter!=='1'||!['21','22','25','28'].includes(record.verse)||record.throughVerse)continue;
  const s=selectPassage(m,a,i),r=runSemanticWorkbench(s.mainText,s.apparatus,genesis,refs,{edition:genesis.edition,work:'Genesis',chapter:record.chapter,verse:record.verse},undefined,1,'complete-passage');
  for(const entry of r.semantics.entries)for(const reading of entry.readings){
   if(reading.operation.state!=='resolved')continue;const written=sourceText(s.apparatus,reading.operation.selected.evidence[0].span);
   if(written.startsWith('tr post ')){found.add('tr post');assert.equal(reading.operation.selected.value,'transposition');assert.equal(reading.target.state,'unresolved');assert.deepEqual(reading.textSpans,[]);assert.ok(reading.operation.selected.evidence.slice(1).every(x=>x.kind==='source'));}
   if(record.verse==='22'&&written==='om ὕδατα'){found.add('local omission');assert.equal(reading.target.state,'unresolved');assert.equal(reading.operation.selected.value,'omission');assert.deepEqual(reading.textSpans,[]);}
   if(written==='bis scr'){found.add('bis scr');assert.equal(reading.target.state,'unresolved');assert.equal(entry.lemma.target.state,'unresolved');}
  }
  assert.equal(reconstructSource(s.apparatus,r.syntax.apparatus.tokens),s.apparatus.text);
 }
 assert.deepEqual([...found].sort(),['bis scr','local omission','tr post']);
});

test('P06f: real critical-sign and conjectural evidence remain scoped; Philo source qualifiers are bibliographic',()=>{
 const refs=[JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url)))];
 const m=indexDocument(load('maintext/gen.txt',genesis,'main-text').doc,genesis),a=indexDocument(load('apparatus/gen.txt',genesis,'apparatus').doc,genesis);
 let signs=0,conjectures=0,philo=0;
 for(const [i,record] of a.records.entries()){
  if(record.section!==1||!record.chapter||record.throughVerse||!['7','11','12','30','1'].includes(record.verse))continue;
  const s=selectPassage(m,a,i),r=runSemanticWorkbench(s.mainText,s.apparatus,genesis,refs,{edition:genesis.edition,work:'Genesis',chapter:record.chapter,verse:record.verse},undefined,1,'complete-passage');
  for(const entry of r.semantics.entries)for(const reading of entry.readings){
   for(const note of reading.contextualNotes){
    const type=note.meaning.candidates[0]?.value;
    if(type==='hexaplaric-asterisk'){
      signs++;assert.equal(note.meaning.state,'unresolved');assert.ok(sourceText(s.apparatus,note.span).includes('※'));
      const overlap=x=>x.span.start<note.span.end&&note.span.start<x.span.end;
      assert.ok(!reading.attestations.some(overlap));assert.ok(!(reading.linkedAttestations??[]).some(overlap));
      if(record.verse==='7')assert.equal(entry.lemma.target.state,'unresolved');
    }
    if(type==='conjectural-edition-evidence'){conjectures++;assert.equal(note.meaning.state,'unresolved');assert.deepEqual(reading.attestations,[]);}
   }
   for(const citation of reading.citations)for(const q of citation.qualifications??[]){if(sourceText(s.apparatus,q.span).includes('UFL')){philo++;assert.equal(q.meaning.state,'unresolved');assert.equal(citation.author.candidates[0].value.id.localId,'Phil');}}
  }
  assert.equal(reconstructSource(s.apparatus,r.syntax.apparatus.tokens),s.apparatus.text);
 }
 assert.equal(signs,3);assert.equal(conjectures,1);assert.equal(philo,2); // Build 55 recognizes the second, source-local Philo alternative.
});

// Exercise the real runtime evidence path over the same selectable App I records
// as the frozen benchmark. The old profile-only benchmark remains a separate gate.
test('Genesis bound qualification definitions preserve syntax and resolved corpus observations, with replayable exports',()=>{
 const dir=new URL('../reference-data/sources/genesis/',import.meta.url),read=n=>readFileSync(new URL(n,dir),'utf8');
 const manifest=read('manifest.json'),decl=JSON.parse(manifest),files=Object.fromEntries([...decl.sourceDocuments,...decl.evidenceFiles].map(d=>[d.file,read(d.file)]));
 const profile=loadSyntaxProfile(JSON.stringify(build56Profile(genesis))).profile,refs=[loadReferenceDataset(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url),'utf8'),profile.edition,profile.references)];
 const registry=createEvidenceRegistry(loadEditionEvidence({manifest,files},decl.edition.id));
 const bindings=bindEditionEvidence(profile,refs,registry);
 const baseline=build54Profile(profile),baselineBindings=bindEditionEvidence(baseline,refs,registry);
 const previous=structuredClone(profile);previous.evidenceBindings.entries=previous.evidenceBindings.entries.filter(e=>!e.context&&!e.target.qualifiedParts);
 const previousBindings=bindEditionEvidence(previous,refs,registry);
 const omitComposition=v=>JSON.parse(JSON.stringify(v,(key,value)=>(key==='compoundDefinition'&&value.definition.qualifiedParts||key==='referenceUse'&&value.definition.context)?undefined:value));
 assert.equal(bindings.entries.filter(b=>b.qualificationDefinition).length,13);
 const m=indexDocument(load('maintext/gen.txt',profile,'main-text').doc,profile),a=indexDocument(load('apparatus/gen.txt',profile,'apparatus').doc,profile);
 let selected=0,changed=0,withheld=0,actualUses=0,manuscriptUses=0,citationUses=0,authorUses=0,workUses=0,operationUses=0,compoundUses=0,qualifiedUses=0,contextUses=0;const operationRules={},compoundRules={};
 function observations(v,path='',out={resolved:[],qualification:[],manuscripts:[],citations:[],operations:[],compounds:[]}){
  if(!v||typeof v!=='object')return out;
  if(Array.isArray(v)){v.forEach((x,i)=>observations(x,`${path}[${i}]`,out));return out;}
  if(v.state==='resolved')out.resolved.push([path,v.selected.value]);
  if(v.referenceUse?.kind==='manuscript-definition')out.manuscripts.push([path,v]);
  if(v.operation&&Array.isArray(v.textSpans))out.operations.push([path,v.operation,v.target,v.placement,v.omissionCause,v.operationDefinition]);
  if(v.span&&(v.parts&&v.relation||v.version&&v.member&&v.memberIdentity))out.compounds.push([path,v.relation??v.meaning,v.witnessSet,v.memberIdentity,v.compoundDefinition]);
  if(v.author&&Array.isArray(v.ranges))out.citations.push([path,v]);
  if(path.includes('.qualifications[')&&v.span&&v.meaning)out.qualification.push([path,v.meaning,v.referenceUse]);
  for(const [k,x] of Object.entries(v))if(!['evidence','candidates','selected'].includes(k))observations(x,`${path}.${k}`,out);
  return out;
 }
 for(const [i,r] of a.records.entries()){
  if(r.section!==1||!['passage','continuation'].includes(r.kind)||!r.chapter||!r.verse||r.throughVerse)continue;
  let s;try{s=selectPassage(m,a,i);}catch{continue;}
  const passage={edition:profile.edition,work:a.work,chapter:r.chapter,verse:r.verse},header=r.kopfleiste?{span:r.kopfleiste,text:sourceText(a.source,r.kopfleiste)}:undefined;
  const explicit=r.association==='explicit',scope=explicit?'complete-passage':undefined,at=explicit?passage:undefined;
  const base=runSemanticWorkbench(s.mainText,s.apparatus,profile,refs,at,undefined,1,scope,explicit?header:undefined);
  const active=runSemanticWorkbench(s.mainText,s.apparatus,profile,refs,at,undefined,1,scope,explicit?header:undefined,undefined,bindings);
  const oldBuild=runSemanticWorkbench(s.mainText,s.apparatus,baseline,refs,at,undefined,1,scope,explicit?header:undefined,undefined,baselineBindings);
  const changedEntry=e=>i===158&&e.span.start+s.apparatus.parentSpan.start===18961&&e.span.end+s.apparatus.parentSpan.start===19018;
  assert.deepEqual(active.semantics.entries.filter(e=>!changedEntry(e)),oldBuild.semantics.entries.filter(e=>!changedEntry(e)),`Build 55 changed unrelated entries in ${i}`);
  if(i===158){const e=active.semantics.entries.find(changedEntry),before=oldBuild.semantics.entries.find(changedEntry);assert.ok(e&&before);assert.deepEqual(e.lemma,before.lemma);assert.equal(before.readings.length,0);assert.equal(e.readings.length,1);const rd=e.readings[0];assert.equal(rd.operation.state,'unresolved');assert.equal(rd.variantNotation.expansion.state,'unresolved');assert.deepEqual(rd.attestations,[]);assert.equal(rd.contextualNotes[0].meaning.state,'unresolved');assert.equal(rd.citations[0].referenceUses.length,2);}
  assert.equal(active.semantics.qualificationEvidence,'bound');assert.deepEqual(active.syntax,base.syntax);
  assert.deepEqual(active.semantics.kopfleiste,base.semantics.kopfleiste);
  const old=observations(base.semantics.entries),next=observations(active.semantics.entries);assert.deepEqual(next.resolved,old.resolved,`record ${i}`);
  assert.equal(active.semantics.manuscriptEvidence,'bound');assert.equal(base.semantics.manuscriptEvidence,'profile-only');assert.equal(old.manuscripts.length,0);
  assert.equal(active.semantics.citationEvidence,'bound');assert.equal(base.semantics.citationEvidence,'profile-only');
  assert.equal(active.semantics.operationEvidence,'bound');assert.equal(base.semantics.operationEvidence,'profile-only');
  assert.equal(active.semantics.compoundEvidence,'bound');assert.equal(base.semantics.compoundEvidence,'profile-only');
  const prior=runSemanticWorkbench(s.mainText,s.apparatus,previous,refs,at,undefined,1,scope,explicit?header:undefined,undefined,previousBindings);
  assert.deepEqual(omitComposition(active.semantics.entries),prior.semantics.entries,`Specification composition changed previous bound semantics at record ${i}`);
  assert.ok(old.compounds.every(x=>x[4]===undefined));
  for(const [path,,,,use] of next.compounds){if(!use)continue;if(use.definition.qualifiedParts)qualifiedUses++;else compoundUses++;if(!use.definition.qualifiedParts)compoundRules[use.definition.meaning]=(compoundRules[use.definition.meaning]??0)+1;const location=bindings.entries.find(b=>b.compoundProvenance===use)?.records[0];assert.ok(location,path);assert.equal(use.definition.description,location.record.meaning);assert.equal(use.evidenceSha256,createHash('sha256').update(JSON.stringify([location.record,location.paragraphs])).digest('hex'));}
  assert.deepEqual(next.operations.map(x=>x.slice(0,5)),old.operations.map(x=>x.slice(0,5)),`Operation interpretation changed at record ${i}`);
  assert.ok(old.operations.every(x=>x[5]===undefined));
  for(const [path,operation,,,,definition] of next.operations){
    if(!definition)continue;operationUses++;const use=definition.referenceUse;operationRules[use.definition.rule]=(operationRules[use.definition.rule]??0)+1;
    assert.equal(operation.state,'resolved');assert.equal(operation.selected.value,use.definition.meaning);assert.equal(sourceText(s.apparatus,definition.span),use.definition.notation);
    const location=bindings.entries.find(b=>b.operationProvenance===use)?.records[0];assert.ok(location,path);assert.equal(use.definition.description,location.record.meaning??location.record.definition);assert.equal(use.evidenceSha256,createHash('sha256').update(JSON.stringify([location.record,location.paragraphs])).digest('hex'));
  }
  assert.deepEqual(next.citations.map(([path,{referenceUses,...c}])=>[path,c]),old.citations,`Citation semantics changed at record ${i}`);
  for(const [path,c] of next.citations)for(const use of c.referenceUses??[]){
   citationUses++;if(use.kind==='author-definition')authorUses++;else if(use.kind==='work-definition')workUses++;else assert.fail(path);
   const location=bindings.entries.find(b=>b.citationProvenance===use)?.records[0];assert.ok(location,path);assert.equal(use.status,'draft');assert.equal(use.definition.description,location.record.description);assert.equal(use.evidenceSha256,createHash('sha256').update(JSON.stringify([location.record,location.paragraphs])).digest('hex'));
  }

  for(const [path,w] of next.manuscripts){
   manuscriptUses++;const use=w.referenceUse;assert.equal(w.manuscriptClassification.state,'unresolved');assert.equal(w.manuscriptClassification.candidates[0].value,use.definition.manuscriptKind);
   const location=bindings.entries.find(b=>b.manuscriptProvenance===use)?.records[0];assert.ok(location,path);
   assert.equal(use.evidenceSha256,createHash('sha256').update(JSON.stringify([location.record,location.paragraphs])).digest('hex'));
  }
  assert.deepEqual(next.qualification.map(x=>x[0]),old.qualification.map(x=>x[0]));
  for(const [j,[path,meaning,use]] of next.qualification.entries()){
   const differs=JSON.stringify(meaning)!==JSON.stringify(old.qualification[j][1]);
   assert.equal(old.qualification[j][2],undefined,'Profile-only interpretation must not claim actual use');
   if(differs){changed++;assert.ok(use,`missing actual use at ${path}`);}
   if(!use)continue;
   if(use.definition.context){contextUses++;assert.equal(differs,false);assert.equal(sourceText(s.apparatus,{...next.qualification[j][1].candidates[0].evidence[0].span}),use.definition.context.notation);continue;}
   actualUses++;assert.ok(!path.includes('.citations['),'Witness definitions must not change citation qualifications');
   assert.equal(meaning.state,'unresolved');if(!meaning.candidates.length)withheld++;
   assert.equal(use.outcome,meaning.candidates.length?'candidate-retained':'candidate-withheld');
   const location=bindings.entries.filter(b=>b.qualificationDefinition).flatMap(b=>b.records).find(x=>x.ref.file===use.catalogFile&&x.ref.recordId===use.recordId);assert.ok(location);
   assert.equal(use.originalFile,location.document.declaration.original);assert.deepEqual(use.paragraphIds,location.record.source.paragraphIds);assert.deepEqual(use.printedPages,location.record.source.printedPages);
   assert.equal(use.evidenceSha256,createHash('sha256').update(JSON.stringify([location.record,location.paragraphs])).digest('hex'));
   if(meaning.candidates.length)assert.match(meaning.candidates[0].evidence[0].description,/specifications.json#/);
  }
  const context={mode:'documents',association:r.association,passage,section:1,...(header?{kopfleiste:header}:{})};
  const exported=createInterchange(active,profile,refs,context,bindings);
  assert.equal(exported.status,'valid',JSON.stringify(exported.issues));
  const repeated=runSemanticWorkbench(s.mainText,s.apparatus,profile,refs,at,undefined,1,scope,explicit?header:undefined,undefined,bindings);
  const replay=createInterchange(repeated,profile,refs,context,bindings);
  assert.equal(replay.status,'valid',JSON.stringify(replay.issues));assert.equal(replay.json,exported.json,`Bound export replay differs for record ${i}`);
  selected++;
 }
 assert.equal(contextUses,1);assert.equal(qualifiedUses,3);console.log(`New specification composition: ${contextUses} contextual, ${qualifiedUses} qualified links`);assert.equal(compoundUses,32);assert.deepEqual(compoundRules,{conjunction:30,'version-exclusion':2});console.log(`Bound compound corpus: ${compoundUses} uses ${JSON.stringify(compoundRules)}`);assert.equal(operationUses,194);assert.deepEqual(operationRules,{'arc-sign':25,addition:52,prepend:6,'omission-word':77,'transposition-sign':5,omission:22,'bare-transposition':3,'destination-transposition':2,'reading-local-omission':2});console.log(`Bound operation corpus: ${operationUses} uses ${JSON.stringify(operationRules)}`);assert.equal(selected,37);assert.equal(changed,39);assert.equal(actualUses,39);assert.equal(withheld,8);assert.equal(manuscriptUses,50);assert.equal(citationUses,47);assert.equal(authorUses,40);assert.equal(workUses,7);console.log(`Bound citation corpus: ${citationUses} uses (${authorUses} author, ${workUses} work)`);console.log(`Bound manuscript corpus: ${manuscriptUses} draft classifications`);console.log(`Bound qualification corpus: ${selected} records, ${changed} changed qualification observations, ${withheld} withheld candidate(s)`);
 const totalUses=actualUses+contextUses+manuscriptUses+citationUses+operationUses+compoundUses+qualifiedUses;assert.equal(totalUses,366);console.log(`Combined bound corpus: ${totalUses} uses, ${selected} independently replayed records`);
});

// Build 57 must add source definitions only, not change existing interpretation.
test('Genesis version and author evidence expansion preserves every Build 56 semantic entry and all prior actual uses',()=>{
 const dir=new URL('../reference-data/sources/genesis/',import.meta.url),read=n=>readFileSync(new URL(n,dir),'utf8');
 const manifest=read('manifest.json'),decl=JSON.parse(manifest),files=Object.fromEntries([...decl.sourceDocuments,...decl.evidenceFiles].map(d=>[d.file,read(d.file)]));
 const current=loadSyntaxProfile(JSON.stringify(build57Profile(genesis))).profile,previous=loadSyntaxProfile(JSON.stringify(build56Profile(genesis))).profile;
 const refs=[loadReferenceDataset(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url),'utf8'),current.edition,current.references)];
 const registry=createEvidenceRegistry(loadEditionEvidence({manifest,files},decl.edition.id)),bindings=bindEditionEvidence(current,refs,registry),oldBindings=bindEditionEvidence(previous,refs,registry);
 const key=u=>JSON.stringify([u.kind,u.catalogFile,u.recordId,u.localId??u.authorId,u.workId??null]);
 const oldKeys=new Set(oldBindings.entries.flatMap(b=>b.citationProvenance?[key(b.citationProvenance)]:[]));
 const additional=u=>u.kind==='version-definition'||(['author-definition','work-definition'].includes(u.kind)&&!oldKeys.has(key(u)));
 const counts={},records=new Set();let selected=0;
 function newUses(v,out=[]){if(!v||typeof v!=='object')return out;if(typeof v.evidenceSha256==='string'){if(additional(v))out.push(v);return out;}for(const x of Object.values(v))newUses(x,out);return out;}
 function strip(v){return JSON.parse(JSON.stringify(v,(k,x)=>{if(k==='versionDefinition')return undefined;if(k==='referenceUses'){const keep=x.filter(u=>!additional(u));return keep.length?keep:undefined;}return x;}));}
 const m=indexDocument(load('maintext/gen.txt',current,'main-text').doc,current),a=indexDocument(load('apparatus/gen.txt',current,'apparatus').doc,current);
 for(const [i,r] of a.records.entries()){
  if(r.section!==1||!['passage','continuation'].includes(r.kind)||!r.chapter||!r.verse||r.throughVerse)continue;
  let s;try{s=selectPassage(m,a,i);}catch{continue;}
  const passage={edition:current.edition,work:a.work,chapter:r.chapter,verse:r.verse},header=r.kopfleiste?{span:r.kopfleiste,text:sourceText(a.source,r.kopfleiste)}:undefined;
  const explicit=r.association==='explicit',scope=explicit?'complete-passage':undefined,at=explicit?passage:undefined;
  const run=(p,b)=>runSemanticWorkbench(s.mainText,s.apparatus,p,refs,at,undefined,1,scope,explicit?header:undefined,undefined,b);
  const prior=run(previous,oldBindings),next=run(current,bindings);
  const normalizeTokens=(v,p)=>JSON.parse(JSON.stringify(v,(k,x)=>{if(x?.kind==='token'&&typeof x.localId==='string'){const parts=JSON.parse(x.localId);assert.equal(parts[1],p.id);assert.equal(parts[2],p.version);parts[2]=previous.version;return {...x,localId:JSON.stringify(parts)};}return x;}));
  assert.deepEqual(normalizeTokens(next.syntax.apparatus.fragments,current),normalizeTokens(prior.syntax.apparatus.fragments,previous));assert.deepEqual(next.semantics.kopfleiste,prior.semantics.kopfleiste);assert.deepEqual(next.diagnostics,prior.diagnostics);
  assert.deepEqual(strip(next.semantics.entries),prior.semantics.entries,`Build 57 changed prior semantic interpretation at record ${i}`);
  for(const use of newUses(next.semantics.entries)){
    counts[use.kind]=(counts[use.kind]??0)+1;records.add(use.recordId);
    const b=bindings.entries.find(b=>b.versionProvenance===use||b.citationProvenance===use);assert.ok(b);const location=b.records[0];
    assert.equal(use.status,'draft');assert.equal(use.outcome,'candidate-retained');assert.equal(use.definition.description,location.record.definition??location.record.description);assert.equal(use.evidenceSha256,createHash('sha256').update(JSON.stringify([location.record,location.paragraphs])).digest('hex'));
  }
  const context={mode:'documents',association:r.association,passage,section:1,...(header?{kopfleiste:header}:{})};const exported=createInterchange(next,current,refs,context,bindings);assert.equal(exported.status,'valid',JSON.stringify(exported.issues));assert.deepEqual(exported.document.entries,next.semantics.entries);selected++;
 }
 assert.equal(selected,37);assert.deepEqual(counts,{'author-definition':67,'work-definition':13,'version-definition':114});assert.equal(records.size,32);
});

// Build 58 must add source definitions only, not change existing interpretation.
test('Genesis editorial and named-work evidence expansion preserves every Build 57 semantic entry and all prior actual uses',()=>{
 const dir=new URL('../reference-data/sources/genesis/',import.meta.url),read=n=>readFileSync(new URL(n,dir),'utf8');
 const manifest=read('manifest.json'),decl=JSON.parse(manifest),files=Object.fromEntries([...decl.sourceDocuments,...decl.evidenceFiles].map(d=>[d.file,read(d.file)]));
 const current=loadSyntaxProfile(JSON.stringify(build58Profile(genesis))).profile,previous=loadSyntaxProfile(JSON.stringify(build57Profile(genesis))).profile;
 const refs=[loadReferenceDataset(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url),'utf8'),current.edition,current.references)];
 const registry=createEvidenceRegistry(loadEditionEvidence({manifest,files},decl.edition.id)),bindings=bindEditionEvidence(current,refs,registry),oldBindings=bindEditionEvidence(previous,refs,registry);
 const additional=u=>u.kind==='editorial-definition'||u.kind==='named-work-definition';
 const counts={},records=new Set();let selected=0;
 function newUses(v,out=[]){if(!v||typeof v!=='object')return out;if(typeof v.evidenceSha256==='string'){if(additional(v))out.push(v);return out;}for(const x of Object.values(v))newUses(x,out);return out;}
 function strip(v){return JSON.parse(JSON.stringify(v,(k,x)=>{if(k==='editorialDefinitions')return undefined;if(k==='referenceUses'){const keep=x.filter(u=>!additional(u));return keep.length?keep:undefined;}return x;}));}
 const m=indexDocument(load('maintext/gen.txt',current,'main-text').doc,current),a=indexDocument(load('apparatus/gen.txt',current,'apparatus').doc,current);
 for(const [i,r] of a.records.entries()){
  if(r.section!==1||!['passage','continuation'].includes(r.kind)||!r.chapter||!r.verse||r.throughVerse)continue;
  let s;try{s=selectPassage(m,a,i);}catch{continue;}
  const passage={edition:current.edition,work:a.work,chapter:r.chapter,verse:r.verse},header=r.kopfleiste?{span:r.kopfleiste,text:sourceText(a.source,r.kopfleiste)}:undefined;
  const explicit=r.association==='explicit',scope=explicit?'complete-passage':undefined,at=explicit?passage:undefined;
  const run=(p,b)=>runSemanticWorkbench(s.mainText,s.apparatus,p,refs,at,undefined,1,scope,explicit?header:undefined,undefined,b);
  const prior=run(previous,oldBindings),next=run(current,bindings);
  const normalizeTokens=(v,p)=>JSON.parse(JSON.stringify(v,(k,x)=>{if(x?.kind==='token'&&typeof x.localId==='string'){const parts=JSON.parse(x.localId);assert.equal(parts[1],p.id);assert.equal(parts[2],p.version);parts[2]=previous.version;return {...x,localId:JSON.stringify(parts)};}return x;}));
  assert.deepEqual(normalizeTokens(next.syntax.apparatus.fragments,current),normalizeTokens(prior.syntax.apparatus.fragments,previous));assert.deepEqual(next.semantics.kopfleiste,prior.semantics.kopfleiste);assert.deepEqual(next.diagnostics,prior.diagnostics);
  assert.deepEqual(strip(next.semantics.entries),prior.semantics.entries,`Build 58 changed prior semantic interpretation at record ${i}`);
  for(const use of newUses(next.semantics.entries)){
    counts[use.kind]=(counts[use.kind]??0)+1;records.add(use.recordId);
    const b=bindings.entries.find(b=>b.editorialProvenance===use||b.citationProvenance===use);assert.ok(b);const location=b.records[0];
    assert.equal(use.status,'draft');assert.equal(use.outcome,'candidate-retained');assert.equal(use.definition.description,location.record.definition??location.record.description);assert.equal(use.evidenceSha256,createHash('sha256').update(JSON.stringify([location.record,location.paragraphs])).digest('hex'));
  }
  const context={mode:'documents',association:r.association,passage,section:1,...(header?{kopfleiste:header}:{})};const exported=createInterchange(next,current,refs,context,bindings);assert.equal(exported.status,'valid',JSON.stringify(exported.issues));assert.deepEqual(exported.document.entries,next.semantics.entries);selected++;
 }
 assert.equal(selected,37);assert.deepEqual(counts,{'editorial-definition':25,'named-work-definition':16});assert.equal(records.size,20);
});

// Build 59: fixed source cohort, one explicitly recognized reading, no loss of any prior scoped evidence.
test('Genesis recursive alternatives preserve the entire Build 58 corpus apart from the pinned completion',()=>{
 const dir=new URL('../reference-data/sources/genesis/',import.meta.url),read=n=>readFileSync(new URL(n,dir),'utf8');
 const manifest=read('manifest.json'),decl=JSON.parse(manifest),files=Object.fromEntries([...decl.sourceDocuments,...decl.evidenceFiles].map(d=>[d.file,read(d.file)]));
 const current=loadSyntaxProfile(JSON.stringify(build59Profile(genesis))).profile,previous=loadSyntaxProfile(JSON.stringify(build58Profile(genesis))).profile;
 const refs=[loadReferenceDataset(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url),'utf8'),current.edition,current.references)];
 const registry=createEvidenceRegistry(loadEditionEvidence({manifest,files},decl.edition.id)),bindings=bindEditionEvidence(current,refs,registry),oldBindings=bindEditionEvidence(previous,refs,registry);
 const m=indexDocument(load('maintext/gen.txt',current,'main-text').doc,current),a=indexDocument(load('apparatus/gen.txt',current,'apparatus').doc,current);
 const normalizeTokens=(v,p)=>JSON.parse(JSON.stringify(v,(k,x)=>{if(x?.kind==='token'&&typeof x.localId==='string'){const parts=JSON.parse(x.localId);assert.equal(parts[1],p.id);assert.equal(parts[2],p.version);parts[2]=previous.version;return {...x,localId:JSON.stringify(parts)};}return x;}));
 let selected=0,changed=0;
 for(const [i,r] of a.records.entries()){
  if(r.section!==1||!['passage','continuation'].includes(r.kind)||!r.chapter||!r.verse||r.throughVerse)continue;
  let s;try{s=selectPassage(m,a,i);}catch{continue;}
  const passage={edition:current.edition,work:a.work,chapter:r.chapter,verse:r.verse},header=r.kopfleiste?{span:r.kopfleiste,text:sourceText(a.source,r.kopfleiste)}:undefined;
  const explicit=r.association==='explicit',scope=explicit?'complete-passage':undefined,at=explicit?passage:undefined;
  const run=(p,b)=>runSemanticWorkbench(s.mainText,s.apparatus,p,refs,at,undefined,1,scope,explicit?header:undefined,undefined,b);
  const prior=run(previous,oldBindings),next=run(current,bindings),base=s.apparatus.parentSpan.start;
  assert.equal(reconstructSource(s.apparatus,next.syntax.apparatus.tokens),s.apparatus.text);
  assert.ok(next.syntax.apparatus.fragments.every(f=>f.status!=='incomplete'));
  assert.deepEqual(next.semantics.kopfleiste,prior.semantics.kopfleiste);
  const affected=e=>i===118&&e.span.start+base===12247&&e.span.end+base===12656;
  assert.deepEqual(normalizeTokens(next.syntax.apparatus.fragments.filter(f=>!affected(f)),current),normalizeTokens(prior.syntax.apparatus.fragments.filter(f=>!affected(f)),previous));
  assert.deepEqual(next.semantics.entries.filter(e=>!affected(e)),prior.semantics.entries.filter(e=>!affected(e)));
  if(i===118){
   const old=prior.semantics.entries.find(affected),now=next.semantics.entries.find(affected);assert.ok(old&&now);changed++;
   assert.equal(old.syntax,'partial');assert.equal(now.syntax,'matched');assert.equal(old.readings.length,3);assert.equal(now.readings.length,4);assert.deepEqual(old.lemma,now.lemma);
   const [first,...rest]=now.readings.slice(0,3);assert.equal(first.target.state,'resolved');assert.equal(first.target.selected.value.kind,'insertion');assert.equal(first.target.selected.value.anchor.start,90);
   const {target,...firstWithoutNewAnchor}=first;assert.deepEqual([firstWithoutNewAnchor,...rest],old.readings);
   const last=now.readings[3],raw=x=>sourceText(s.apparatus,x.span??x);assert.equal(last.span.start+base,12365);assert.equal(last.span.end+base,12655);
   assert.equal(last.operation.selected.value,'addition');assert.equal(last.subreadings.length,5);
   assert.ok(last.subreadings.every(x=>x.nestedScope.state==='unresolved'&&x.target.state==='unresolved'));
   const [child]=last.subreadings;assert.equal(child.contextualNotes.length,1);assert.equal(child.contextualNotes[0].meaning.state,'unresolved');assert.equal(child.attestations.length,1);assert.deepEqual(child.attestations[0].qualifications,[]);
   assert.ok(last.attestations.every(w=>last.subreadings.every(c=>w.span.end<=c.span.start||w.span.start>=c.span.end)));
   assert.ok(last.subreadings.every(c=>c.attestations.every(w=>w.span.start>=c.span.start&&w.span.end<=c.span.end)));
   assert.equal(last.subreadings.filter(x=>x.operation.state==='resolved'&&x.operation.selected.value==='omission').length,2);
   assert.ok(raw(child.contextualNotes[0]).startsWith('(-'));
  }
  const context={mode:'documents',association:r.association,passage,section:1,...(header?{kopfleiste:header}:{})};const exported=createInterchange(next,current,refs,context,bindings);assert.equal(exported.status,'valid',JSON.stringify(exported.issues));assert.deepEqual(exported.document.entries,next.semantics.entries);selected++;
 }
 assert.equal(selected,37);assert.equal(changed,1);
});

// Build 60: one completed citation-rich reading, with all earlier semantic scopes retained.
test('Genesis complex citation chains preserve the complete Build 59 cohort and keep counter locators local',()=>{
 const dir=new URL('../reference-data/sources/genesis/',import.meta.url),read=n=>readFileSync(new URL(n,dir),'utf8');
 const manifest=read('manifest.json'),decl=JSON.parse(manifest),files=Object.fromEntries([...decl.sourceDocuments,...decl.evidenceFiles].map(d=>[d.file,read(d.file)]));
 const current=loadSyntaxProfile(JSON.stringify(build60Profile(genesis))).profile,previous=loadSyntaxProfile(JSON.stringify(build59Profile(genesis))).profile;
 const refs=[loadReferenceDataset(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url),'utf8'),current.edition,current.references)];
 const registry=createEvidenceRegistry(loadEditionEvidence({manifest,files},decl.edition.id)),bindings=bindEditionEvidence(current,refs,registry),oldBindings=bindEditionEvidence(previous,refs,registry);
 const m=indexDocument(load('maintext/gen.txt',current,'main-text').doc,current),a=indexDocument(load('apparatus/gen.txt',current,'apparatus').doc,current);
 const normalizeTokens=(v,p)=>JSON.parse(JSON.stringify(v,(k,x)=>{if(x?.kind==='token'&&typeof x.localId==='string'){const parts=JSON.parse(x.localId);assert.equal(parts[1],p.id);assert.equal(parts[2],p.version);parts[2]=previous.version;return {...x,localId:JSON.stringify(parts)};}return x;}));
 let selected=0,changed=0;
 for(const [i,r] of a.records.entries()){
  if(r.section!==1||!['passage','continuation'].includes(r.kind)||!r.chapter||!r.verse||r.throughVerse)continue;
  let s;try{s=selectPassage(m,a,i);}catch{continue;}
  const passage={edition:current.edition,work:a.work,chapter:r.chapter,verse:r.verse},header=r.kopfleiste?{span:r.kopfleiste,text:sourceText(a.source,r.kopfleiste)}:undefined;
  const explicit=r.association==='explicit',scope=explicit?'complete-passage':undefined,at=explicit?passage:undefined;
  const run=(p,b)=>runSemanticWorkbench(s.mainText,s.apparatus,p,refs,at,undefined,1,scope,explicit?header:undefined,undefined,b);
  const prior=run(previous,oldBindings),next=run(current,bindings),base=s.apparatus.parentSpan.start;
  assert.equal(reconstructSource(s.apparatus,next.syntax.apparatus.tokens),s.apparatus.text);
  assert.ok(next.syntax.apparatus.fragments.every(f=>f.status!=='incomplete'));
  assert.deepEqual(next.semantics.kopfleiste,prior.semantics.kopfleiste);
  const affected=e=>i===122&&e.span.start+base===13592&&e.span.end+base===13864;
  assert.deepEqual(normalizeTokens(next.syntax.apparatus.fragments.filter(f=>!affected(f)),current),normalizeTokens(prior.syntax.apparatus.fragments.filter(f=>!affected(f)),previous));
  assert.deepEqual(next.semantics.entries.filter(e=>!affected(e)),prior.semantics.entries.filter(e=>!affected(e)));
  if(i===122){
   const old=prior.semantics.entries.find(affected),now=next.semantics.entries.find(affected);assert.ok(old&&now);changed++;
   assert.equal(old.syntax,'partial');assert.equal(now.syntax,'matched');assert.equal(old.readings.length,1);assert.equal(now.readings.length,2);assert.deepEqual(old.lemma,now.lemma);assert.deepEqual(old.readings[0],now.readings[0]);
   const rd=now.readings[1],raw=x=>sourceText(s.apparatus,x.span??x);assert.equal(rd.span.start+base,13614);assert.equal(rd.span.end+base,13863);assert.equal(rd.operation.selected.value,'transposition');assert.equal(rd.target.state,'unresolved');assert.deepEqual(rd.attestations.map(raw),['508','La']);assert.equal(rd.citations.length,11);
   const spaced=rd.citations.find(c=>raw(c).startsWith('Clem R ')),dial=rd.citations.find(c=>raw(c).startsWith('DialAZ '));assert.ok(spaced&&dial);assert.equal(spaced.author.state,'unresolved');assert.deepEqual(spaced.author.candidates,[]);assert.ok(dial.ranges.every(r=>r.unit==='other'));assert.equal(rd.counterEvidence.length,3);assert.ok(rd.counterEvidence.every(c=>c.relation.state==='unresolved'&&!c.attestations.length&&!c.citations.length));assert.deepEqual(rd.counterEvidence.map(c=>c.locatorNotation.length),[2,1,1]);assert.equal(raw(rd.counterEvidence[0].preceding),raw(dial));
   assert.ok(rd.citations.some(c=>c.referenceUses?.length));
  }
  const context={mode:'documents',association:r.association,passage,section:1,...(header?{kopfleiste:header}:{})};const exported=createInterchange(next,current,refs,context,bindings);assert.equal(exported.status,'valid',JSON.stringify(exported.issues));assert.deepEqual(exported.document.entries,next.semantics.entries);selected++;
 }
 assert.equal(selected,37);assert.equal(changed,1);
});

// Build 61: replay the same cohort against the frozen Build 60 profile. No prior interpretation may change.
test('Genesis discontinuous reading preserves Build 60 scopes and immutable source',()=>{
 const dir=new URL('../reference-data/sources/genesis/',import.meta.url),read=n=>readFileSync(new URL(n,dir),'utf8');
 const manifest=read('manifest.json'),decl=JSON.parse(manifest),files=Object.fromEntries([...decl.sourceDocuments,...decl.evidenceFiles].map(d=>[d.file,read(d.file)]));
 const current=loadSyntaxProfile(JSON.stringify(build70Profile(genesis))).profile,previous=loadSyntaxProfile(JSON.stringify(build60Profile(genesis))).profile;
 const refs=[loadReferenceDataset(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url),'utf8'),current.edition,current.references)];
 const registry=createEvidenceRegistry(loadEditionEvidence({manifest,files},decl.edition.id)),bindings=bindEditionEvidence(current,refs,registry),oldBindings=bindEditionEvidence(previous,refs,registry);
 const m=indexDocument(load('maintext/gen.txt',current,'main-text').doc,current),a=indexDocument(load('apparatus/gen.txt',current,'apparatus').doc,current);
 const normalizeTokens=(v,p)=>JSON.parse(JSON.stringify(v,(k,x)=>{if(x?.kind==='token'&&typeof x.localId==='string'){const parts=JSON.parse(x.localId);assert.equal(parts[1],p.id);assert.equal(parts[2],p.version);parts[2]=previous.version;return {...x,localId:JSON.stringify(parts)};}return x;}));
 let selected=0,changed=0;
 for(const [i,r] of a.records.entries()){
  if(r.section!==1||!['passage','continuation'].includes(r.kind)||!r.chapter||!r.verse||r.throughVerse)continue;
  let s;try{s=selectPassage(m,a,i);}catch{continue;}
  const passage={edition:current.edition,work:a.work,chapter:r.chapter,verse:r.verse},header=r.kopfleiste?{span:r.kopfleiste,text:sourceText(a.source,r.kopfleiste)}:undefined;
  const explicit=r.association==='explicit',scope=explicit?'complete-passage':undefined,at=explicit?passage:undefined;
  const run=(p,b)=>runSemanticWorkbench(s.mainText,s.apparatus,p,refs,at,undefined,1,scope,explicit?header:undefined,undefined,b);
  const prior=run(previous,oldBindings),next=run(current,bindings),base=s.apparatus.parentSpan.start;
  assert.equal(reconstructSource(s.apparatus,next.syntax.apparatus.tokens),s.apparatus.text);
  assert.ok(next.syntax.apparatus.fragments.every(f=>f.status!=='incomplete'));
  assert.deepEqual(next.semantics.kopfleiste,prior.semantics.kopfleiste);
  const affected=e=>i===80&&e.span.start+base===8780&&e.span.end+base===8861;
  assert.deepEqual(normalizeTokens(next.syntax.apparatus.fragments.filter(f=>!affected(f)),current),normalizeTokens(prior.syntax.apparatus.fragments.filter(f=>!affected(f)),previous));
  assert.deepEqual(next.semantics.entries.filter(e=>!affected(e)),prior.semantics.entries.filter(e=>!affected(e)));
  if(i===80){
   assert.equal(prior.syntax.apparatus.fragments.find(affected).status,'unmatched');assert.equal(next.syntax.apparatus.fragments.find(affected).status,'matched');
   assert.equal(prior.semantics.entries.find(affected),undefined);const e=next.semantics.entries.find(affected);assert.ok(e);changed++;
   assert.equal(e.lemma.target.state,'unresolved');assert.equal(e.readings.length,1);const rd=e.readings[0],raw=x=>sourceText(s.apparatus,x.span??x);
   assert.equal(rd.operation.state,'unresolved');assert.equal(rd.variantNotation.expansion.state,'unresolved');assert.deepEqual(rd.attestations.map(raw),['La']);assert.deepEqual(rd.citations,[]);assert.equal(rd.counterEvidence.length,1);
   const [c]=rd.counterEvidence;assert.equal(raw(c.preceding),'La');assert.deepEqual(c.attestations.map(raw),['cod 111']);assert.deepEqual(c.citations.map(raw),['Aug passim','Ruf Gen I 17']);assert.equal(c.relation.state,'unresolved');
  }
  const context={mode:'documents',association:r.association,passage,section:1,...(header?{kopfleiste:header}:{})};const exported=createInterchange(next,current,refs,context,bindings);assert.equal(exported.status,'valid',JSON.stringify(exported.issues));assert.deepEqual(exported.document.entries,next.semantics.entries);selected++;
 }
 assert.equal(selected,37);assert.equal(changed,1);
});


test('M04-P02: all nine original Apparatus I arrows remain individually inspectable and contextually tagged',t=>{
 const p=loadSyntaxProfile(JSON.stringify(genesis)).profile;
 const refs=[JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url)))];
 const structural=bindStructuralRoles(JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-structural-roles.json',import.meta.url))),p);
 const m=indexDocument(load('maintext/gen.txt',p,'main-text').doc,p),a=indexDocument(load('apparatus/gen.txt',p,'apparatus').doc,p);
 let selected=0,signs=0,arrows=0,lexicalArrows=0;
 for(const [id,r] of a.records.entries()){
  if(r.section!==1||!['passage','continuation'].includes(r.kind)||!r.chapter||!r.verse||r.throughVerse)continue;
  let s;try{s=selectPassage(m,a,id);}catch{continue;}
  const passage=r.association==='explicit'?{edition:p.edition,work:a.work,chapter:r.chapter,verse:r.verse}:undefined;
  const run=runSemanticWorkbench(s.mainText,s.apparatus,p,refs,passage,undefined,1,r.association==='explicit'?'complete-passage':undefined);
  const baseline=collectAnnotations(run,p.semantics,structural),next=collectAnnotations(run,p.semantics,structural,p);
  assert.deepEqual(next.apparatus.filter(x=>!x.lexicalOnly),baseline.apparatus);
  assert.deepEqual(next.mainText,baseline.mainText);
  const pieces=partition(s.apparatus,next.apparatus);assert.equal(pieces.map(x=>x.text).join(''),s.apparatus.text);
  signs+=next.apparatus.filter(x=>x.lexicalOnly).length;selected++;
  for(const token of run.syntax.apparatus.tokens.filter(x=>x.raw==='↓')){
   const sign=next.apparatus.find(x=>x.span.start===token.span.start&&x.span.end===token.span.end&&['lexical','note'].includes(x.role));
   assert.ok(sign,`Missing individual arrow: ${r.chapter}:${r.verse}`);arrows++;
   if(sign.lexicalOnly){lexicalArrows++;assert.equal(r.chapter,'1');assert.equal(r.verse,'31');assert.equal(sign.entry,null);assert.ok(sign.details.some(d=>d.text.includes('U+2193')));}
  }
 }
 assert.equal(selected,37);assert.equal(arrows,9);assert.equal(lexicalArrows,0);
 t.diagnostic(`${signs} lexical-only sign tokens; ${arrows} individual arrows (${lexicalArrows} lexical only). Presentation counts, not structural coverage.`);
});

test('Build 71: compound readings add four affected entries without changing unrelated syntax or semantic scopes',()=>{
 const dir=new URL('../reference-data/sources/genesis/',import.meta.url),read=n=>readFileSync(new URL(n,dir),'utf8');
 const manifest=read('manifest.json'),decl=JSON.parse(manifest),files=Object.fromEntries([...decl.sourceDocuments,...decl.evidenceFiles].map(d=>[d.file,read(d.file)]));
 const current=loadSyntaxProfile(JSON.stringify(build71Profile(genesis))).profile,previous=loadSyntaxProfile(JSON.stringify(build70Profile(genesis))).profile;
 const refs=[loadReferenceDataset(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url),'utf8'),current.edition,current.references)];
 const registry=createEvidenceRegistry(loadEditionEvidence({manifest,files},decl.edition.id)),bindings=bindEditionEvidence(current,refs,registry),oldBindings=bindEditionEvidence(previous,refs,registry);
 const m=indexDocument(load('maintext/gen.txt',current,'main-text').doc,current),a=indexDocument(load('apparatus/gen.txt',current,'apparatus').doc,current);
 const normalizeTokens=(v,p)=>JSON.parse(JSON.stringify(v,(k,x)=>{if(x?.kind==='token'&&typeof x.localId==='string'){const parts=JSON.parse(x.localId);assert.equal(parts[1],p.id);assert.equal(parts[2],p.version);parts[2]=previous.version;return {...x,localId:JSON.stringify(parts)};}return x;}));
 const changes=new Map([[57,[6315,6498,1,3]],[107,[11522,11551,0,1]],[152,[17903,17996,0,1]],[156,[18715,18796,0,1]]]);
 let selected=0,changed=0;
 for(const [i,r] of a.records.entries()){
  if(r.section!==1||!['passage','continuation'].includes(r.kind)||!r.chapter||!r.verse||r.throughVerse)continue;
  let s;try{s=selectPassage(m,a,i);}catch{continue;}
  const passage={edition:current.edition,work:a.work,chapter:r.chapter,verse:r.verse},header=r.kopfleiste?{span:r.kopfleiste,text:sourceText(a.source,r.kopfleiste)}:undefined;
  const explicit=r.association==='explicit',scope=explicit?'complete-passage':undefined,at=explicit?passage:undefined;
  const run=(p,b)=>runSemanticWorkbench(s.mainText,s.apparatus,p,refs,at,undefined,1,scope,explicit?header:undefined,undefined,b);
  const prior=run(previous,oldBindings),next=run(current,bindings),base=s.apparatus.parentSpan.start,change=changes.get(i);
  const affected=e=>change&&e.span.start+base===change[0]&&e.span.end+base===change[1];
  assert.equal(reconstructSource(s.apparatus,next.syntax.apparatus.tokens),s.apparatus.text);
  assert.ok(next.syntax.apparatus.fragments.every(f=>f.status!=='incomplete'));
  assert.deepEqual(next.semantics.kopfleiste,prior.semantics.kopfleiste);
  assert.deepEqual(normalizeTokens(next.syntax.apparatus.fragments.filter(f=>!affected(f)),current),normalizeTokens(prior.syntax.apparatus.fragments.filter(f=>!affected(f)),previous));
  assert.deepEqual(next.semantics.entries.filter(e=>!affected(e)),prior.semantics.entries.filter(e=>!affected(e)));
  if(change){
   const old=prior.semantics.entries.find(affected),now=next.semantics.entries.find(affected);assert.ok(now);changed++;
   assert.notEqual(prior.syntax.apparatus.fragments.find(affected).status,'matched');assert.equal(next.syntax.apparatus.fragments.find(affected).status,'matched');
   assert.equal(now.readings.length,change[3]);
   if(old){assert.deepEqual(old.lemma,now.lemma);for(const rd of old.readings){assert.deepEqual(now.readings.find(x=>x.span.start===rd.span.start&&x.span.end===rd.span.end),rd);}}
  }
  const context={mode:'documents',association:r.association,passage,section:1,...(header?{kopfleiste:header}:{})};const exported=createInterchange(next,current,refs,context,bindings);assert.equal(exported.status,'valid',JSON.stringify(exported.issues));assert.deepEqual(exported.document.entries,next.semantics.entries);selected++;
 }
 assert.equal(selected,37);assert.equal(changed,4);
});

// M04-P05: source-linked views are a separate hypothesis inspection path.
test('Genesis 1:6: all retained delimiter hypotheses have exact edit views and scope accounting',()=>{
 const m=indexDocument(load('maintext/gen.txt',genesis,'main-text').doc,genesis),a=indexDocument(load('apparatus/gen.txt',genesis,'apparatus').doc,genesis);
 const i=a.records.findIndex(r=>r.kind==='passage'&&r.section===1&&r.chapter==='1'&&r.verse==='6'),s=selectPassage(m,a,i),before=parseSyntax(s.apparatus,genesis);
 const review=inspectReconstruction(s.apparatus,genesis);assert.equal(review.status,'truncated');assert.equal(review.candidates.length,54);assert.ok(review.candidates.every(c=>c.match==='partial'));
 const scopes=review.candidates.map(c=>({candidateId:c.id,observations:reconstructionScopeObservations(c)}));
 for(const [i,c] of review.candidates.entries()){
  const views=reconstructionEditViews(s.apparatus,c);let at=0,virtual='';for(const v of views){assert.equal(sourceText(s.apparatus,v.local),v.edit.original);assert.equal(sourceText(c.parse.source,v.virtual),v.edit.proposed);assert.equal(sourceText(a.source,v.edit.originalSpan),v.edit.original);virtual+=s.apparatus.text.slice(at,v.local.start)+v.edit.proposed;at=v.local.end;}
  assert.equal(virtual+s.apparatus.text.slice(at),c.parse.source.text);
  for(const span of new Map([...scopes[i].observations.values()].map(o=>[o.token.span.start,o.token.span])).values()){const comparison=compareReconstructionScope(scopes,span);const ids=[...comparison.alternatives.flatMap(x=>x.candidateIds),...comparison.abstentions];assert.equal(ids.length,54);assert.equal(new Set(ids).size,54);assert.ok(comparison.alternatives.some(x=>x.candidateIds.includes(c.id)));}
 }
 assert.deepEqual(parseSyntax(s.apparatus,genesis),before);assert.equal(sourceText(a.source,s.apparatus.parentSpan),s.apparatus.text);
});
