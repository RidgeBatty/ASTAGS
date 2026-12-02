import test from 'node:test';
import assert from 'node:assert/strict';
import {projectLegacy,compareRoles} from '../benchmark/metrics.mjs';
import {reviewBenchmark,sha256} from '../benchmark/review-metrics.mjs';
import {ingestText,runSemanticWorkbench,assertionApplies,spanCoordinates,makeSpan} from '../dist/core/index.js';
import {readFileSync} from 'node:fs';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url)));
const p=read('../profiles/drafts/genesis.json'),refs=read('../profiles/drafts/genesis-references.json');
function fixture(){
 const source='α 𝔐 β γ δ',chunks=[{text:'α',role:'lemma'},{text:'𝔐',role:'witness'},{text:'β',role:'variant'}];
 const old=projectLegacy(source,chunks).roles,now=new Map([[0,'lemma'],[2,'agreement-target'],[7,'note']]);
 const c=compareRoles(source,old,now),row={id:1,pairStatus:'paired',projection:{status:'aligned'},chapter:'1',verse:'1',span:{start:10,end:10+source.length},source,legacyChunks:chunks,counts:c.totals,disagreements:c.disagreements.map(d=>({...d,originalOffset:10+d.offset}))};
 const report={format:'astags-legacy-benchmark',version:'1',cohortHash:'cohort',recordCohortHash:'records',scope:{projectionStatus:{aligned:1},pairStatus:{paired:1}},characterRoles:{totals:c.totals},rows:[row]};
 const decisions={version:'1',cohortHash:'cohort',recordCohortHash:'records',cases:[{id:'one',group:1,start:2,end:4,sourceSha256:sha256(source),status:'draft-expectation',acceptableRoles:['agreement-target'],evidence:'synthetic convention',rationale:'synthetic expectation'}]};return {report,decisions};
}
test('review covers conflict, one-sided roles and neither, with Unicode spans and separate draft judgments',()=>{
 const {report,decisions}=fixture(),before=JSON.stringify(report);const r=reviewBenchmark(report,decisions);
 assert.deepEqual(r.totals,{agreement:1,conflict:1,'legacy-only':1,'current-only':1,neither:1});
 assert.equal(r.queue.length,4);assert.deepEqual(r.queue[0],{group:1,chapter:'1',verse:'1',start:2,end:4,originalStart:12,originalEnd:14,text:'𝔐',legacy:'witness',current:'agreement-target',category:'conflict',caseId:'one',characters:1});
 assert.equal(r.cases[0].current.matching,1);assert.equal(r.cases[0].legacy.matching,0);assert.equal(r.reviewStatus,'draft-not-independent-scholarly-review');assert.equal(JSON.stringify(report),before);assert.deepEqual(reviewBenchmark(report,decisions),r);
});
test('review expectations remain testable after convergence, and unresolved/granularity cases are not gold',()=>{
 const {report,decisions}=fixture();const row=report.rows[0];const c=compareRoles(row.source,projectLegacy(row.source,row.legacyChunks).roles,new Map([[0,'lemma'],[2,'witness']]));row.counts=c.totals;row.disagreements=c.disagreements.map(d=>({...d,originalOffset:10+d.offset}));report.characterRoles.totals=c.totals;
 const r=reviewBenchmark(report,decisions);assert.equal(r.cases[0].current.matching,0);assert.equal(r.cases[0].current.other,1);
 decisions.cases[0].status='unresolved';decisions.cases[0].acceptableRoles=[];assert.equal(reviewBenchmark(report,decisions).cases[0].current,null);
 decisions.cases[0].status='granularity';decisions.cases[0].acceptableRoles=['witness','agreement-target'];assert.equal(reviewBenchmark(report,decisions).cases[0].current.matching,1);
});
test('review fails closed on stale anchors, overlapping cases, invalid scalar boundaries and inconsistent metrics',()=>{
 for(const mutate of [(r,d)=>d.cohortHash='wrong',(r,d)=>d.cases[0].sourceSha256='wrong',(r,d)=>d.cases[0].end=3,(r,d)=>d.cases.push({...d.cases[0],id:'two'}),(r,d)=>r.rows[0].disagreements[0].originalOffset=0,(r,d)=>r.rows[0].counts.current++,(r,d)=>d.cases[0].acceptableRoles=[]]){const {report,decisions}=fixture();mutate(report,decisions);assert.throws(()=>reviewBenchmark(report,decisions));}
});
const source=(text,role,profile=p)=>ingestText(text,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic parity review',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
test('papyrus 912 exact aliases preserve physical identity without inventing independent manuscripts or scope',()=>{
 for(const siglum of ['9121','9122']){const r=runSemanticWorkbench(source('λόγος','main-text'),source(`λόγος] β ${siglum}`,'apparatus'),p,[refs]);const w=r.semantics.entries[0].readings[0].attestations[0];assert.equal(w.witness.state,'unresolved');assert.equal(w.witness.candidates[0].value.id.localId,'912');assert.equal(w.availability.state,'unresolved');assert.equal(r.syntax.apparatus.source.text.slice(w.span.start,w.span.end),siglum);}
 const r=runSemanticWorkbench(source('λόγος','main-text'),source('λόγος] β 9123','apparatus'),p,[refs]);assert.deepEqual(r.semantics.entries[0].readings[0].attestations[0].witness.candidates,[]);
});
test('reference scope rejects malformed and foreign passage contexts even for edition-wide assertions',()=>{
 const profile=structuredClone(p);profile.status='synthetic';profile.references=[{id:'test',version:'1'}];const at={edition:profile.edition,work:'Genesis',chapter:'1',verse:'2'};
 const a={siglum:'A',witness:{id:{edition:profile.edition,kind:'manuscript',localId:'A'},kind:'manuscript'},status:'synthetic',source:'synthetic',scope:{kind:'interval',from:at,through:at}};
 for(const scope of [a.scope,{kind:'edition-wide'}]){const assertion={...a,scope},d={id:'test',version:'1',edition:profile.edition,assertions:[assertion]};const run=at=>runSemanticWorkbench(source('λόγος','main-text',profile),source('λόγος] β A','apparatus',profile),profile,[d],at).semantics.entries[0].readings[0].attestations[0].witness;
 assert.equal(run(at).state,'resolved');for(const invalid of [{...at,chapter:'bad'},{...at,verse:'2.0'},{...at,chapter:'0'},{...at,edition:{id:'foreign',version:'1'}}]){assert.equal(assertionApplies(assertion,invalid),false);assert.equal(run(invalid).state,'unresolved');}}
});
test('diagnostic coordinates reject fractional and surrogate-splitting spans and inconsistent parent spans',()=>{
 const doc=source('α𝔐β','apparatus');assert.equal(spanCoordinates(doc,makeSpan(doc,1,3)).excerpt.end,3);
 for(const [start,end] of [[0.5,1],[1,2],[0,NaN]])assert.throws(()=>spanCoordinates(doc,{source:doc.id,start,end}));
 assert.throws(()=>spanCoordinates({...doc,parentSpan:{source:doc.id,start:10,end:11}},makeSpan(doc,1,3)));
});
