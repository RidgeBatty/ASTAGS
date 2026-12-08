import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadSyntaxProfile,loadReferenceDataset,loadEditionEvidence,createEvidenceRegistry,bindEditionEvidence,ingestText,runSemanticWorkbench,createInterchange,validateInterchange,reconstructSource} from '../dist/core/index.js';
import {collectAnnotations,referenceSource} from '../web/annotations.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
// Synthetic source catalogue, using a contrasting separator to exercise the generic mechanism.
function fixture(separator='~',description='Synthetic manuscript-link sign'){
 const raw=read('../profiles/drafts/genesis.json'),edition='synthetic-compounds',sha='a'.repeat(64);
 raw.lexicalRules.find(x=>x.id==='hyphen-minus').match.value=separator;
 raw.evidenceBindings={version:'1',status:'draft',sourceEditionId:edition,entries:[{target:{kind:'compound',rule:'linked-witnesses',notation:separator,meaning:'conjunction'},references:[{file:'terms.json',recordId:'link',recordKind:null}],consume:'compound-definition'}]};
 const manifest={formatVersion:'1',edition:{id:edition},authority:'synthetic',rights:'synthetic',runtimeEnabled:false,reviewStatus:'draft',sourceDocuments:[{id:'doc',file:'source.json',original:'synthetic.rtf',sha256:sha,paragraphCount:1}],evidenceFiles:[{file:'terms.json',recordCount:1}]};
 const doc={id:'doc',sourceFile:'synthetic.rtf',archive:'fixture',archiveMember:'synthetic.rtf',sha256:sha,sizeBytes:10,extraction:{},paragraphs:[{id:'p1',printedPage:null,kind:'paragraph',text:'Synthetic paragraph',runs:[{text:'Synthetic paragraph',style:[]}]}]};
 const catalog={formatVersion:'1',edition,status:'draft-source-evidence',runtimeEnabled:false,description:'synthetic',records:[{id:'link',notations:[separator],meaning:description,source:{documentId:'doc',paragraphIds:['p1'],printedPages:[null]}}]};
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
