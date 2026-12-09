import test from 'node:test';
import assert from 'node:assert/strict';
import {coverageAudit,renderCoverageAudit} from '../benchmark/coverage-audit.mjs';
function fixture(){
 const ref={file:'a.json',recordId:'a'},other={file:'a.json',recordId:'b'};
 const gap=(start,extra={})=>({originalSpan:{start,end:start+2},primaryGapCharacters:2,unknownCharacters:2,provisionalCharacters:0,status:'unmatched',classes:['grammar-and-recovery-review'],reviewRoutes:[],sourceAnomalyIndices:[],continuationReviewRecords:[],evidenceMatches:[],...extra});
 return {summary:{eligible:10,primary:4,unknown:6,provisional:0,primaryGapCharacters:6,semanticReviewOccurrences:1,evidence:{records:2},outsideCohort:{inscriptio:{records:1,eligibleCharacters:3}}},records:[{record:1,chapter:'1',verse:'1',association:'explicit',structural:{gaps:[gap(0,{sourceAnomalyIndices:[0],continuationReviewRecords:[2]}),gap(3,{continuationReviewRecords:[2]}),gap(6,{status:'matched',evidenceMatches:[{overlapsGap:true,records:[other]}]})]},semantic:{rows:[{field:'witness',disposition:'review',originalSpan:{start:0,end:1}}]}}],sourceContext:{continuations:[{record:2,status:'candidate-matched'}],continuationCounts:{'candidate-matched':1}},sourceReconstruction:{reviews:[]},ordinalAlignment:{summary:{targets:0,readingTargets:0},records:[]},availabilityReview:{assertions:[{id:'a',source:ref}],headerDefinitions:[],records:[{record:1,observations:[{assertionId:'a'}]}]},availabilityReconciliation:{summary:{distinctConditionalSubjects:0,dispositions:{},remainders:0},records:[]},catalogInventory:[{records:[{...ref,labels:[],source:{},actualUses:{test:1},bindings:[],exactLabelMatches:{}},{...other,labels:[],source:{},actualUses:{},bindings:[],exactLabelMatches:{structuralOverlap:1}}]}],outsideCohort:[{record:2,eligibleCharacters:3}]};
}
test('audit gives each gap exactly one first action but retains overlapping review leads',()=>{
 const report=fixture(),before=JSON.stringify(report),a=coverageAudit(report);
 assert.deepEqual(a.strict.gaps.map(g=>g.action),['verify-source-and-reconstruction','verify-continuation','review-role-projection']);
 assert.equal(a.strict.gaps[0].continuations[0].record,2);
 assert.equal(a.strict.partitions.reduce((n,x)=>n+x.characters,0),6);
 assert.equal(a.semantic.queue[0].rows[0].row,0);
 assert.equal(a.scope.outsideEligibleCharacters,3);
 assert.equal(JSON.stringify(report),before);
 assert.deepEqual(coverageAudit(report),a);assert.match(renderCoverageAudit(a),/Consolidated coverage audit/);
});
test('audit counts distinct catalogue keys across channels; label matches are not use',()=>{
 const a=coverageAudit(fixture());assert.deepEqual(a.evidence.summary,{records:2,ordinaryUsed:1,reviewUsed:1,usedInEither:1,usedInBoth:1,dispositions:{'observed-use':1,'unobserved-gap-label-lead':1}});
 assert.equal(a.evidence.inventory[1].disposition,'unobserved-gap-label-lead');
});
test('audit rejects inconsistent accounting and dangling source references',()=>{
 const bad=fixture();bad.summary.unknown=5;assert.throws(()=>coverageAudit(bad));
 const dangling=fixture();dangling.availabilityReview.records[0].observations[0].assertionId='absent';assert.throws(()=>coverageAudit(dangling));
 const join=fixture();join.records[0].structural.gaps[0].continuationReviewRecords=[99];assert.throws(()=>coverageAudit(join));
});
