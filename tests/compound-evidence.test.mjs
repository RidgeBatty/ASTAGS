import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadSyntaxProfile,loadReferenceDataset,loadEditionEvidence,createEvidenceRegistry,bindEditionEvidence,ingestText,runSemanticWorkbench,createInterchange,validateInterchange,reconstructSource} from '../dist/core/index.js';
import {collectAnnotations,referenceSource} from '../web/annotations.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
// Synthetic source catalogue, using a contrasting separator to exercise the generic mechanism.
function fixture(separator='~',description='Synthetic manuscript-link sign',composition=false){
 const raw=read('../profiles/drafts/genesis.json'),edition='synthetic-compounds',sha='a'.repeat(64);
 raw.lexicalRules.find(x=>x.id==='hyphen-minus').match.value=separator;
 raw.evidenceBindings={version:'1',status:'draft',sourceEditionId:edition,entries:[{target:{kind:'compound',rule:'linked-witnesses',notation:separator,meaning:'conjunction'},references:[{file:'terms.json',recordId:'link',recordKind:null}],consume:'compound-definition'}]};
 if(composition){
  raw.evidenceBindings.entries.push({target:{kind:'compound',rule:'linked-witnesses',notation:separator,meaning:'conjunction',qualifiedParts:true},references:[{file:'terms.json',recordId:'link',recordKind:null}],consume:'compound-definition'});
  raw.evidenceBindings.entries.push({target:{kind:'qualification',notation:'c',meaning:'later-correction'},references:[{file:'terms.json',recordId:'correct',recordKind:null}],consume:'qualification-definition'});
  raw.semantics.qualificationMeanings.find(q=>q.notation==='*vid').meaning='synthetic-state';
  raw.evidenceBindings.entries.push({target:{kind:'qualification',notation:'*vid',meaning:'synthetic-state'},references:[{file:'terms.json',recordId:'context',recordKind:null}],consume:'qualification-definition',context:{sourceNotation:'vid',example:'25*vid',uncertaintyScope:'synthetic-scope'}});
 }
 const manifest={formatVersion:'1',edition:{id:edition},authority:'synthetic',rights:'synthetic',runtimeEnabled:false,reviewStatus:'draft',sourceDocuments:[{id:'doc',file:'source.json',original:'synthetic.rtf',sha256:sha,paragraphCount:1}],evidenceFiles:[{file:'terms.json',recordCount:composition?3:1}]};
 const doc={id:'doc',sourceFile:'synthetic.rtf',archive:'fixture',archiveMember:'synthetic.rtf',sha256:sha,sizeBytes:10,extraction:{},paragraphs:[{id:'p1',printedPage:null,kind:'paragraph',text:'Synthetic paragraph',runs:[{text:'Synthetic paragraph',style:[]}]}]};
 const catalog={formatVersion:'1',edition,status:'draft-source-evidence',runtimeEnabled:false,description:'synthetic',records:[{id:'link',notations:[separator],meaning:description,source:{documentId:'doc',paragraphIds:['p1'],printedPages:[null]}}]};
 if(composition){const source=catalog.records[0].source;catalog.records.push({id:'correct',notations:['c'],meaning:'Synthetic correction',appliesTo:['manuscript'],source},{id:'context',notations:['vid'],meaning:'Synthetic uncertain state',appliesTo:['manuscript'],uncertaintyScope:'synthetic-scope',examples:[{written:'25*vid'}],source});}
 const p=loadSyntaxProfile(JSON.stringify(raw));assert.equal(p.status,'complete');const profile=p.profile,refs=[loadReferenceDataset(JSON.stringify(read('../profiles/drafts/genesis-references.json')),profile.edition,profile.references)];
 const registry=createEvidenceRegistry(loadEditionEvidence({manifest:JSON.stringify(manifest),files:{'source.json':JSON.stringify(doc),'terms.json':JSON.stringify(catalog)}},edition));
 return {profile,refs,registry,bindings:bindEditionEvidence(profile,refs,registry)};
}
const src=(p,text,role)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic test',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function run(f,notation,bound=true){const app=src(f.profile,'α] β '+notation,'apparatus'),r=runSemanticWorkbench(src(f.profile,'α','main-text'),app,f.profile,f.refs,undefined,undefined,1,undefined,undefined,undefined,bound?f.bindings:undefined);assert.equal(reconstructSource(app,r.syntax.apparatus.tokens),app.text);return r;}
const links=r=>r.semantics.entries.flatMap(e=>e.readings.flatMap(x=>x.linkedAttestations??[]));
const ctx={mode:'api',section:1};
test('compound definition consumption is exact, scoped, draft and does not change set interpretation',()=>{
 const f=fixture(),r=run(f,'25~72~125'),old=run(f,'25~72~125',false);assert.equal(r.semantics.compoundEvidence,'bound');assert.equal(old.semantics.compoundEvidence,'profile-only');assert.deepEqual(r.syntax,old.syntax);
 const l=links(r)[0],{compoundDefinition:use,...rest}=l;assert.deepEqual(rest,links(old)[0]);assert.equal(l.relation.state,'unresolved');assert.equal(l.witnessSet.state,'unresolved');assert.equal(use.definition.notation,'~');assert.equal(use.status,'draft');assert.equal(use.kind,'compound-definition');assert.equal(referenceSource(use,f.registry,f.bindings).record.id,'link');
 const annotations=collectAnnotations(r,f.profile.semantics).apparatus.filter(a=>a.referenceUse?.kind==='compound-definition');assert.equal(annotations.length,1);assert.deepEqual(annotations[0].span,l.span);assert.equal(annotations[0].role,'relation');
 for(const notation of ['25~25','25c~72','25~999999','C~25','25~72´','Bs~25','25-72','Aeth~P'])assert.ok(links(run(f,notation)).every(x=>!x.compoundDefinition),notation);
 const e=createInterchange(r,f.profile,f.refs,ctx,f.bindings);assert.equal(e.status,'valid',JSON.stringify(e.issues));assert.deepEqual(e.document.entries[0].readings[0].linkedAttestations[0],l);assert.equal(validateInterchange(e.document).status,'valid');assert.ok(!e.json.includes('Synthetic paragraph'));
 const noBound=createInterchange(r,f.profile,f.refs,ctx);assert.equal(noBound.status,'invalid');
 const changed=fixture('~','Changed synthetic definition');assert.equal(referenceSource(use,changed.registry,changed.bindings),undefined);assert.equal(createInterchange(r,changed.profile,changed.refs,ctx,changed.bindings).status,'invalid');
 const tampered=structuredClone(r);links(tampered)[0].compoundDefinition.definition.description='fabricated';assert.equal(createInterchange(tampered,f.profile,f.refs,ctx,f.bindings).status,'invalid');
 for(const mutate of [d=>d.version='0.8',d=>links({semantics:d})[0].compoundDefinition.definition.notation='-',d=>links({semantics:d})[0].compoundDefinition.definition.meaning='exclusion',d=>links({semantics:d})[0].parts.reverse(),d=>links({semantics:d})[0].witnessSet.candidates[0].value.members.pop(),d=>links({semantics:d})[0].witnessSet.candidates[0].value.members[0].qualification='fabricated']){const bad=structuredClone(e.document);mutate(bad);assert.equal(validateInterchange(bad).status,'invalid');}
 const previous=structuredClone(e.document);delete links({semantics:previous})[0].compoundDefinition;previous.version='0.8';assert.equal(validateInterchange(previous).status,'valid');
});
test('compound binding rejects wrong role, disabled convention and mismatched source label',()=>{
 const f=fixture();for(const mutate of [p=>p.evidenceBindings.entries[0].target.rule='reading',p=>p.semantics.witnessSets.linked.conjunction=false,p=>p.evidenceBindings.entries[0].target.notation='-',p=>p.evidenceBindings.entries[0].target.meaning='version-exclusion',p=>p.evidenceBindings.entries[0].references.push(p.evidenceBindings.entries[0].references[0])]){const p=structuredClone(f.profile);mutate(p);assert.throws(()=>bindEditionEvidence(p,f.refs,f.registry),/Evidence bindings/);}
});

test('specification composition is explicit and profile-owned, with exact local scopes and opt-out',()=>{
 const f=fixture('~','Synthetic link',true),linked=run(f,'25c~72'),l=links(linked)[0];assert.equal(l.compoundDefinition.definition.qualifiedParts,true);assert.equal(l.parts[0].qualifications[0].referenceUse.recordId,'correct');assert.equal(l.witnessSet.candidates[0].value.members.find(m=>m.witness.id.localId==='25').qualification,'later-correction');
 const exp=createInterchange(linked,f.profile,f.refs,ctx,f.bindings);assert.equal(exp.status,'valid',JSON.stringify(exp.issues));assert.equal(validateInterchange(exp.document).status,'valid');
 const plain=run(f,'25c~72',false);assert.equal(links(plain)[0].compoundDefinition,undefined);
 for(const notation of ['25c~25','25c~999999','25te~72','25*vid~72','C~25c','25c-72'])assert.ok(links(run(f,notation)).every(x=>!x.compoundDefinition),notation);
 const qOf=r=>r.semantics.entries[0]?.readings[0]?.attestations[0]?.qualifications[0];
 const scoped=run(f,'25*vid'),q=qOf(scoped);assert.equal(q.referenceUse.definition.context.uncertaintyScope,'synthetic-scope');assert.equal(q.meaning.candidates[0].value,'synthetic-state');assert.deepEqual(q.meaning,qOf(run(f,'25*vid',false)).meaning);
 assert.equal(qOf(run(f,'25vid'))?.referenceUse,undefined);assert.equal(qOf(run(f,'999999*vid'))?.referenceUse,undefined);
 const output=createInterchange(scoped,f.profile,f.refs,ctx,f.bindings);assert.equal(output.status,'valid',JSON.stringify(output.issues));
 assert.equal(referenceSource(q.referenceUse,f.registry,f.bindings).record.id,'context');
 for(const mutate of [p=>p.evidenceBindings.entries[3].context.example='unwritten*vid',p=>p.evidenceBindings.entries[3].context.uncertaintyScope='other',p=>p.evidenceBindings.entries[3].context.sourceNotation='*',p=>p.evidenceBindings.entries[1].target.meaning='exclusion',p=>delete p.evidenceBindings.entries[1].consume]){const p=structuredClone(f.profile);mutate(p);assert.throws(()=>bindEditionEvidence(p,f.refs,f.registry),/Evidence bindings/);}
});
