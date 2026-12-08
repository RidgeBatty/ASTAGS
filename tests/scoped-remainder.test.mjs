import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runSemanticWorkbench, ingestText, makeSpan, excerptDocument, createInterchange, validateInterchange, reconstructSource, sourceText} from '../dist/core/index.js';
import {collectAnnotations,partition} from '../web/annotations.js';
const original=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis.json',import.meta.url)));
// Entirely synthetic convention and reference identities, not scholarly Genesis approvals.
function fixture(text='α 25] β rell',headerText='MSS: 25 72 82',mutate=()=>{},options={}){
 const p=structuredClone(original);p.edition={id:'synthetic-p06b',version:'1'};p.status='synthetic';p.references=[{id:'p06b',version:'1'}];
 p.semantics.remainder={...p.semantics.remainder,source:'Synthetic remainder notation',status:'synthetic',scope:{kind:'exclusive-substitution-unit',status:'synthetic',source:'Synthetic exclusive substitution partition'}};
 p.semantics.witnessSets={source:'Synthetic complete header and linked notation',status:'synthetic',linked:{conjunction:true,groupExclusion:true},complements:[],header:{prefix:'MSS:',open:'(',close:')',separator:'-',opaqueSigla:['al'],availabilityKinds:['manuscript']},remainderKinds:['manuscript']};
 const witness=(id,kind='manuscript')=>({kind,id:{edition:p.edition,kind,localId:id}});
 const assertions=['25','72','82','54'].map(siglum=>({siglum,witness:witness(siglum),source:'Synthetic identity',status:'synthetic',scope:{kind:'edition-wide'}}));
 assertions.push({siglum:'z',witness:witness('z','group'),source:'Synthetic group identity',status:'synthetic',scope:{kind:'edition-wide'}});
 const d={...p.references[0],edition:p.edition,assertions,groups:[{group:witness('z','group').id,members:['25','72'].map(siglum=>({siglum,witness:witness(siglum)})),complete:true,source:'Synthetic membership',status:'synthetic',scope:{kind:'edition-wide'}}]};
 mutate(p,d);
 const src=(text,role)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic P06b',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
 const main=src(options.main??'α','main-text'),parent=src(headerText+'\n'+text,'apparatus'),app=excerptDocument(parent,makeSpan(parent,headerText.length+1,parent.text.length),'synthetic');
 const at={edition:p.edition,work:'Genesis',chapter:'1',verse:'1'},header={text:headerText,span:makeSpan(parent,0,headerText.length)},refs=options.noRefs?[]:[d],section=options.section??1;
 const r=runSemanticWorkbench(main,app,p,refs,options.noPassage?undefined:at,undefined,options.noSection?undefined:section,options.noScope?undefined:'complete-passage',options.noHeader?undefined:header,options.noAppScope?undefined:'complete-units');
 assert.equal(reconstructSource(app,r.syntax.apparatus.tokens),text);assert.equal(r.syntax.apparatus.fragments.map(f=>sourceText(app,f.span)).join(''),text);
 const context={mode:'api',passage:at,section,kopfleiste:header,...(r.semantics.completeApparatusUnits?{apparatusScope:'complete-units'}:{})};
 const remainders=r.semantics.entries.flatMap(e=>e.readings.flatMap(x=>x.remainders??[]));return {p,d,refs,r,context,remainders,app};
}
const names=x=>x.map(w=>w.localId??w.id.localId);
function resolved(f,expected,excluded){const x=f.remainders[0];assert.equal(f.remainders.length,1);assert.equal(x.witnessSet.state,'resolved',JSON.stringify(f.r.diagnostics));assert.deepEqual(names(x.witnessSet.selected.value.members.map(m=>m.witness)),expected);assert.deepEqual(names(x.scope.excluded),excluded);assert.equal(x.scope.kind,'exclusive-substitution-unit');assert.equal(x.witnessSet.selected.value.complete,true);assert.ok(!f.r.diagnostics.some(d=>d.code==='SEM_REMAINDER_UNRESOLVED'));const e=createInterchange(f.r,f.p,f.refs,f.context);assert.equal(e.status,'valid',JSON.stringify(e.issues));assert.equal(e.document.version,'0.12');assert.equal(validateInterchange(e.document).status,'valid');return e.document;}
function unresolved(f){assert.notEqual(f.r.semantics.status,'failed',JSON.stringify(f.r.diagnostics));assert.ok(f.remainders.length,'expected recognized remainder');for(const x of f.remainders){assert.equal(x.witnessSet.state,'unresolved');assert.deepEqual(x.witnessSet.candidates,[]);assert.equal(x.scope,undefined);}assert.ok(f.r.diagnostics.some(d=>d.code==='SEM_REMAINDER_UNRESOLVED'));}
test('scoped remainder subtracts lemma support, preserves source and exports exact proof',()=>{const f=fixture();const d=resolved(f,['72','82'],['25']);assert.equal(f.r.semantics.status,'complete');assert.equal(f.r.semantics.kopfleiste.universe.state,'resolved');assert.equal(f.r.semantics.completeApparatusUnits,true);assert.equal(d.context.apparatusScope,'complete-units');const parts=partition(f.app,collectAnnotations(f.r).apparatus);assert.equal(parts.map(p=>p.text).join(''),f.app.text);assert.equal(parts.find(p=>p.text==='rell').tags[0].details.find(d=>d.label==='Remaining witnesses').value.state,'resolved');assert.deepEqual(createInterchange(f.r,f.p,f.refs,f.context).document,d);});
test('other exclusive substitutions, independent variation units and source ordering',()=>{
 resolved(fixture('α 25] β 72; γ rel'),['82'],['25','72']);
 resolved(fixture('α 25] β rell; γ 72'),['82'],['25','72']);
 resolved(fixture('α 25] β rell | α] γ 82'),['72','82'],['25']);
});
test('groups, linked lists and unqualified exclusions use their established sets',()=>{
 resolved(fixture('α z] β rell'),['82'],['25','72']);
 resolved(fixture('α 25-72] β rell'),['82'],['25','72']);
 resolved(fixture('α z-72] β rell'),['72','82'],['25']);
 resolved(fixture('α 25 25] β rell'),['72','82'],['25']);
});
test('scope, header, passage and reviewed identity are mandatory',()=>{
 for(const opts of [{noHeader:true},{noPassage:true},{noScope:true},{noAppScope:true},{noSection:true},{noRefs:true},{main:'α α'}])unresolved(fixture(undefined,undefined,undefined,opts));
 for(const mut of [p=>delete p.semantics.remainder.scope,p=>p.semantics.remainder.scope.status='draft',p=>p.semantics.witnessSets.status='draft',p=>p.semantics.remainder.status='draft',(p,d)=>d.assertions[0].status='draft',(p,d)=>d.assertions[1].setMember={kind:'identity-only'},(p,d)=>d.groups[0].complete=false]){
  const text=mut.toString().includes('groups')?'α z] β rell':undefined;unresolved(fixture(text,undefined,mut));
 }
 for(const h of ['MSS: 25 (72) 82','MSS: 25 al 82','MSS: 25-XYZ 82','MSS: 72 82','MSS: 25'])unresolved(fixture(undefined,h));
});
test('qualified, unresolved, competing or nonexclusive evidence must abstain',()=>{
 for(const text of ['α] β rell','α 25*] β rell','α 25] β 25; γ rell','α 25] β 54; γ rell','α 25] β rell; γ rell','α 25] β 72; β rell','α 25] α rell','α 25] β rell; > 72','α 25] β rell; + γ 72','α 25] β rell; -γ 72','α 25] β rell; γ XYZ','α 25] β rell: cf Thack 174','α 25] β 72 (γ 82); δ rell']){
  const f=fixture(text);if(!f.remainders.length){assert.notEqual(f.r.syntax.status,'complete',text);continue;}unresolved(f);
 }
});
test('unavailable header exclusions are not counted as remaining, and actual qualified aliases abstain',()=>{
 resolved(fixture('α 25] β rell','MSS: z-72 82'),['82'],['25']);
 unresolved(fixture('α 25] β rell','MSS: z 82',(p,d)=>d.assertions[1].setMember={kind:'qualified',qualification:'original-hand'}));
});
test('interchange protects scope, arithmetic and explicit evidence; old unresolved 0.3 remains readable',()=>{
 const f=fixture(),d=resolved(f,['72','82'],['25']),x=d.entries[0].readings[0].remainders[0];
 for(const change of [x=>delete x.scope,x=>x.scope.excluded=[],x=>x.scope.excluded=x.scope.available,x=>x.scope.header.start++,x=>x.scope.entry.start++,x=>x.witnessSet.selected.value.members.pop(),x=>x.witnessSet.selected.value.members[0].qualification='original-hand',x=>x.witnessSet.selected.evidence=[]]){
  const bad=structuredClone(d);change(bad.entries[0].readings[0].remainders[0]);assert.equal(validateInterchange(bad).status,'invalid',change.toString());
 }
 const missing=structuredClone(d);delete missing.context.apparatusScope;assert.equal(validateInterchange(missing).status,'invalid');assert.equal(createInterchange(f.r,f.p,f.refs,missing.context).status,'invalid');
 const old=structuredClone(d);old.version='0.3';assert.equal(validateInterchange(old).status,'invalid');
 const changed=structuredClone(d);changed.context.association='inherited';changed.context.mode='documents';assert.equal(validateInterchange(changed).status,'invalid');
 const bad=structuredClone(f.r);bad.semantics.entries[0].readings[0].remainders[0].scope.available.pop();assert.equal(createInterchange(bad,f.p,f.refs,f.context).status,'invalid');
 const g=fixture(undefined,undefined,p=>delete p.semantics.remainder.scope);const out=createInterchange(g.r,g.p,g.refs,g.context);assert.equal(out.status,'valid');out.document.version='0.3';assert.equal(validateInterchange(out.document).status,'valid');assert.ok(x.scope);
});
test('invalid scope policy and unsupported section cannot enable remainder resolution',()=>{
 const f=fixture(undefined,undefined,p=>p.semantics.remainder.scope.kind='guess');assert.equal(f.r.semantics.status,'failed');
 const g=fixture(undefined,undefined,undefined,{section:2});assert.equal(g.r.semantics.status,'not-configured');assert.deepEqual(g.remainders,[]);
});
