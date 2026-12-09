import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {loadEditionEvidence,createEvidenceRegistry,bindAvailabilityEvidence,inspectAvailability,inspectAvailabilityReconciliation,ingestText,excerptDocument,makeSpan,runSemanticWorkbench,reconstructSource} from '../dist/core/index.js';
const json=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url))),profile=json('profiles/drafts/genesis.json'),refs=json('profiles/drafts/genesis-references.json');
const sha='a'.repeat(64),sourceEdition='synthetic-extent-catalogue';
const point=(chapter,verse,inclusive=true)=>({chapter,verse,inclusive});
function fixture(){
 const manifest={formatVersion:'1',edition:{id:sourceEdition},authority:'synthetic',rights:'synthetic',runtimeEnabled:false,reviewStatus:'draft',sourceDocuments:[{id:'doc',file:'source.json',original:'synthetic.rtf',sha256:sha,paragraphCount:1}],evidenceFiles:[{file:'terms.json',recordCount:5}]};
 const doc={id:'doc',sourceFile:'synthetic.rtf',archive:'fixture',archiveMember:'synthetic.rtf',sha256:sha,sizeBytes:10,extraction:{},paragraphs:[{id:'p1',printedPage:null,kind:'paragraph',text:'𐀀 synthetic extent descriptions',runs:[{text:'𐀀 synthetic extent descriptions',style:[]}]}]};
 const link={documentId:'doc',paragraphIds:['p1'],printedPages:[null]};
 const records=['B','56','246','68'].map(notation=>({id:'m'+notation,notation,source:link}));records.push({id:'header',meaning:'Synthetic page-header convention',source:link});
 const catalog={formatVersion:'1',edition:sourceEdition,status:'draft-source-evidence',runtimeEnabled:false,description:'synthetic',records};
 const files={'source.json':JSON.stringify(doc),'terms.json':JSON.stringify(catalog)},hashes=Object.fromEntries(Object.entries(files).map(([k,v])=>[k,createHash('sha256').update(v).digest('hex')]));
 const registry=createEvidenceRegistry(loadEditionEvidence({manifest:JSON.stringify(manifest),files},sourceEdition));
 const fact=(siglum,catalogueSiglum,kind,from,through)=>({id:siglum+'-'+kind,siglum,catalogueSiglum,kind,from,through,source:{file:'terms.json',recordId:'m'+catalogueSiglum,paragraphId:'p1',start:2,end:doc.paragraphs[0].text.length},note:'Synthetic evidence only'});
 const data={id:'synthetic-extent',version:'1',status:'draft',edition:refs.edition,work:'Genesis',references:{id:refs.id,version:refs.version},sourceEditionId:sourceEdition,sourceSnapshots:hashes,assertions:[fact('B','B','original-text-missing',point(1,1),point(1,3,false)),fact('Bs','B','supplemented-content',point(1,1),point(1,3,false)),fact('56','56','missing-text',point(1,1),point(1,2,false)),fact('56','56','word-boundary',point(1,2),point(1,2)),fact('246','246','missing-text',point(1,1),point(1,4)),fact('68','68','not-collated',point(1,1),point(50,1,false))],headerDefinitions:[{id:'start',notation:'starts',source:{file:'terms.json',recordId:'header'},note:'Synthetic begins on page'},{id:'aggregate',notation:'opaque',raw:'al',source:{file:'terms.json',recordId:'header'},note:'Synthetic aggregate'},{id:'exclusion',notation:'excluded',source:{file:'terms.json',recordId:'header'},note:'Synthetic exclusion'}]};
 return {data,registry,hashes};
}
const src=(text,role)=>ingestText(text,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic availability test',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
function run(head,text,verse='1',complete=true,chapter='1',references=refs){const parent=src(head+'\n'+text,'apparatus'),header={text:head,span:makeSpan(parent,0,head.length)},app=excerptDocument(parent,makeSpan(parent,head.length+1,parent.text.length),'synthetic passage');const at={edition:profile.edition,work:'Genesis',chapter,verse};return {parent,run:runSemanticWorkbench(src('α','main-text'),app,profile,[references],at,undefined,1,complete?'complete-passage':undefined,header)};}
const bind=({data,registry,hashes},r=refs)=>bindAvailabilityEvidence(data,r,registry,hashes);
test('draft extent binding validates source snapshots, exact registry subjects, UTF-16 anchors and interval boundaries',()=>{
 const f=fixture(),b=bind(f);assert.equal(b.assertions.length,6);assert.ok(Object.isFrozen(b.assertions[0].source));assert.equal(b.assertions[1].qualification,'supplement-or-restoration');assert.deepEqual(b.assertions[0].witness,b.assertions[1].witness);
 for(const mutate of [d=>d.status='reviewed',d=>d.edition.id='wrong',d=>d.references.version='wrong',d=>d.sourceSnapshots={'source.json':f.hashes['source.json']},d=>d.assertions[0].source.start=1,d=>d.assertions[0].source.end=999,d=>d.assertions[0].source.recordId='missing',d=>d.assertions[0].siglum='A',d=>d.assertions[0].through=point(1,1,false),d=>d.assertions[0].from=point(0,1),d=>d.assertions.push(structuredClone(d.assertions[0])),d=>d.headerDefinitions.push({...d.headerDefinitions[0],id:'duplicate'}),d=>d.headerDefinitions[0].source.recordId='missing']){
  const x={...f,data:structuredClone(f.data)};mutate(x.data);assert.throws(()=>bind(x));
 }
 assert.throws(()=>bindAvailabilityEvidence(f.data,refs,f.registry,{...f.hashes,'terms.json':'b'.repeat(64)}),/snapshot/);
 const changed=structuredClone(refs);changed.assertions.push({...changed.assertions.find(a=>a.siglum==='56')});assert.throws(()=>bind(f,changed),/uniquely/);
});
test('extent observations distinguish qualified aliases, fragment boundaries, no collation and no passage',()=>{
 const b=bind(fixture());const {run:r,parent}=run('MSS: B f-246 (56-) al','α] β B; γ Bs; δ 56');const before=structuredClone(r),o=inspectAvailability(r,b,refs);
 assert.equal(o.status,'draft-observations');assert.deepEqual(r,before);assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),'α] β B; γ Bs; δ 56');
 const get=s=>o.observations.find(x=>x.siglum===s);assert.equal(get('B').kind,'original-text-missing');assert.equal(get('Bs').kind,'supplemented-content');assert.ok(get('B').header.some(x=>x.raw==='B'));assert.ok(!get('Bs').header.some(x=>x.raw==='B'));assert.equal(get('68').kind,'not-collated');assert.deepEqual(get('68').headerUniverse,[]);assert.ok(o.headerDefinitions.some(x=>x.id==='start'&&x.raw==='56'));assert.ok(o.headerDefinitions.some(x=>x.id==='aggregate'&&x.raw==='al'));
 for(const x of o.observations)for(const a of x.attestations)assert.equal(parent.text.slice(a.siglumSpan.start,a.siglumSpan.end),x.siglum);
 const boundary=inspectAvailability(run('MSS: B f','α] β 56','2').run,b,refs);assert.equal(boundary.observations.find(x=>x.siglum==='56').kind,'word-boundary');assert.ok(!boundary.observations.find(x=>x.siglum==='56').reviewFlags.length);
 const later=inspectAvailability(run('MSS: B f','α] β 56','3').run,b,refs);assert.ok(!later.observations.some(x=>x.siglum==='B'||x.siglum==='Bs'||x.siglum==='56'));
 assert.equal(inspectAvailability(run('MSS: B','α] β B','1',false).run,b,refs).status,'passage-not-established');const altered=structuredClone(refs);altered.assertions[0].source+=' changed';assert.equal(inspectAvailability(r,b,altered).status,'references-not-matched');
});
test('group membership and negative header observations remain candidates; no mutation or remainder inference',()=>{
 const b=bind(fixture());const {run:r}=run('MSS: f-246','α] β 56');const o=inspectAvailability(r,b,refs),m=o.observations.find(x=>x.siglum==='56'),e=o.observations.find(x=>x.siglum==='246');
 assert.ok(m.header.some(h=>h.basis==='group-member-candidate'&&h.raw==='f'));assert.ok(m.headerUniverse.some(x=>x.availability==='available'&&x.state==='unresolved'));assert.ok(m.reviewFlags.includes('header-candidate-vs-missing-text'));assert.ok(m.reviewFlags.includes('explicit-notation-vs-missing-text'));assert.ok(e.header.some(h=>h.notation==='excluded'&&h.raw==='246'));assert.ok(e.headerUniverse.some(x=>x.availability==='unavailable'));assert.ok(!e.reviewFlags.includes('header-candidate-vs-missing-text'));assert.equal(r.semantics.kopfleiste.universe.state,'unresolved');assert.deepEqual(inspectAvailability(r,b,refs),o);
});
const reconcile=(r,b=bind(fixture()),references=refs)=>inspectAvailabilityReconciliation(r,b,references,profile.semantics);
const member=(p,s,qualification)=>p.candidates[0].members.find(m=>m.member.witness.id.localId===s&&m.member.qualification===qualification);
test('conditional projection preserves group membership and page observations; negative restrictions have explicit premises',()=>{
 const b=bind(fixture()),{run:r}=run('MSS: B b f-246 68 al','α] β 125'),before=structuredClone(r),p=reconcile(r,b);
 assert.equal(p.status,'draft-conditional-projection');assert.equal(p.complete,false);assert.equal(p.candidates.length,1);
 const a=member(p,'56'),e=member(p,'246'),n=member(p,'68');
 assert.equal(a.member.availability,'available');assert.equal(a.disposition,'conditionally-ineligible');assert.deepEqual(a.negativeAssertions,['56-missing-text']);assert.deepEqual(a.extentIdentityScopes,[{assertionId:'56-missing-text',applicability:'unknown'}]);
 assert.ok(a.headerTerms.some(l=>p.headerTerms[l.term].raw==='f'));
 assert.equal(e.disposition,'header-unavailable');assert.equal(e.member.availability,'unavailable');
 assert.equal(n.disposition,'conditionally-ineligible');assert.deepEqual(n.negativeAssertions,['68-not-collated']);
 assert.equal(member(p,'B').disposition,'not-established');assert.equal(member(p,'B','supplement-or-restoration').disposition,'not-established');
 assert.ok(p.opaqueTerms.some(t=>t.raw==='al'&&t.definitionIds.includes('aggregate')));
 const c=p.candidates[0];assert.equal(c.complete,false);assert.ok(c.conditionalExclusionIndices.includes(c.members.indexOf(a)));assert.ok(!c.remainingReviewMemberIndices.includes(c.members.indexOf(a)));assert.ok(c.headerUnavailableIndices.includes(c.members.indexOf(e)));
 assert.deepEqual([...c.conditionalExclusionIndices,...c.headerUnavailableIndices,...c.remainingReviewMemberIndices].sort((a,b)=>a-b),c.members.map((_,i)=>i));
 assert.deepEqual(r,before);assert.deepEqual(reconcile(r,b),p);
 const boundary=reconcile(run('MSS: f','α] β 125','2').run,b);assert.equal(member(boundary,'56').disposition,'not-established');assert.deepEqual(member(boundary,'56').negativeAssertions,[]);
 assert.equal(reconcile(run('MSS: f','α] β 125','1',false).run,b).status,'passage-not-established');
 const altered=structuredClone(refs);altered.assertions[0].source+=' changed';assert.equal(reconcile(r,b,altered).status,'references-not-matched');
});
test('explicit mentions and competing preservation block exclusions without establishing attestation',()=>{
 const f=fixture(),fact=f.data.assertions.find(a=>a.id==='56-missing-text');f.data.assertions.push({...fact,id:'56-surviving',kind:'fragmentary-content'});
 const b=bind(f),{run:r,parent}=run('MSS: f 68','α] β 68; γ 56');const p=reconcile(r,b);
 const a=member(p,'56'),n=member(p,'68');assert.equal(a.disposition,'conflicting-evidence');assert.deepEqual(a.competingAssertions,['56-surviving']);assert.equal(n.disposition,'conflicting-evidence');
 for(const m of [a,n]){assert.ok(m.explicitMentions.length);assert.equal(parent.text.slice(m.explicitMentions[0].span.start,m.explicitMentions[0].span.end),m.member.witness.id.localId);assert.ok(p.candidates[0].remainingReviewMemberIndices.includes(p.candidates[0].members.indexOf(m)));}
 // Described content is compatible with non-collation, not proof of attestation.
 const nc=f.data.assertions.find(a=>a.id==='68-not-collated');f.data.assertions.push({...nc,id:'68-described',kind:'described-content'});
 const q=reconcile(run('MSS: 68','α] β 125').run,bind(f));assert.equal(member(q,'68').disposition,'conditionally-ineligible');assert.deepEqual(member(q,'68').competingAssertions,[]);
});
test('passage intervals retain their original scope; opaque aggregates and remainder are not expanded',()=>{
 const b=bind(fixture());
 for(const [verse,expected] of [['7',false],['8',true]]){
  const {run:r}=run('MSS: oI','α] β 125',verse,true,'36'),p=reconcile(r,b),g=p.groupTerms.find(t=>t.raw==='oI');
  assert.equal(g.definitions.length,2);assert.equal(g.definitions.filter(d=>d.applicability==='applicable').length,1);assert.equal(g.definitions.filter(d=>d.applicability==='outside').length,1);
  assert.equal(!!member(p,'799'),expected);assert.equal(p.candidates[0].complete,false);
 }
 const {run:r}=run('MSS: f al verss','α 125] β rell'),p=reconcile(r,b);
 assert.ok(p.opaqueTerms.some(t=>t.raw==='al'));assert.ok(p.opaqueTerms.some(t=>t.raw==='verss'));
 assert.equal(p.remainders.length,1);assert.ok(p.remainders[0].blockers.includes('draft-availability-not-authoritative'));assert.ok(p.remainders[0].blockers.includes('unexpanded-header-terms'));assert.notEqual(p.remainders[0].ordinaryState,'resolved');
});
