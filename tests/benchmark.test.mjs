import test from 'node:test';
import assert from 'node:assert/strict';
import {pairGroups,projectLegacy,currentRoles,compareRoles,chars} from '../benchmark/metrics.mjs';
const rec=(text,chapter='1',verse='2',start=10,id=1)=>({text,chapter,verse,start,id});
const group=(id,comment)=>({id,comment});
test('benchmark pairing ignores whitespace changes and known passage prefixes, retains original UTF-16 offsets',()=>{
 const [g]=pairGroups([group(1,'1 2 λόγος] ῥῆμα 11')],[rec(' \nλόγος]\t ῥῆμα 11 | 𝔐')]);
 assert.equal(g.pairStatus,'paired');assert.deepEqual(g.candidates,[{record:1,start:12,end:12+'λόγος]\t ῥῆμα 11'.length}]);
 const [other]=pairGroups([group(1,'𝔐 11')],[rec('x | 𝔐 11')]);assert.equal(other.candidates[0].end,10+'x | 𝔐 11'.length);
});
test('benchmark rejects duplicate and overlapping source matches, missing or altered text',()=>{
 const records=[rec('abc | abc | foo bar')];const result=pairGroups([group(1,'abc'),group(2,'foo bar'),group(3,'bar'),group(4,'xyz'),group(5,null)],records);
 assert.deepEqual(result.map(x=>x.pairStatus),['ambiguous-source','overlapping-source','overlapping-source','no-source-match','missing-comment']);
 assert.equal(pairGroups([group(1,'oo')],records)[0].pairStatus,'no-source-match');
});
test('legacy alignment only credits uniquely placed exact characters, not unknown elements',()=>{
 const r=projectLegacy('α] β 𝔐; 12 ↓',[{text:'α',role:'lemma'},{text:'β',role:'variant'},{text:'𝔐',role:'witness'},{text:'12',role:'citation-locator'},{text:'↓',role:'unknown'}]);
 assert.equal(r.status,'aligned');assert.equal(r.roles.size,5);assert.equal(r.mapped,6);assert.equal(r.roles.get(5),'witness');assert.ok(!r.roles.has(11));
 assert.equal(projectLegacy('α α',[{text:'α',role:'lemma'}]).roles.size,0);
 assert.equal(projectLegacy('α β',[{text:'β α',role:'lemma'}]).status,'not-subsequence');
});
test('coverage, agreement and disagreement have a shared scalar denominator',()=>{
 const r=compareRoles('α] 𝔐; β | 7',new Map([[0,'lemma'],[3,'witness'],[7,'variant']]),new Map([[0,'lemma'],[3,'citation-author'],[11,'operator']]));
 // Build exact offsets independently from the source rather than relying on code-point indices.
 const pts=chars('α] 𝔐; β | 7');assert.deepEqual(pts.filter(x=>['α','𝔐','β','7'].includes(x.c)).map(x=>x.offset),[0,3,7,11]);
 assert.deepEqual(r.totals,{characters:4,legacy:3,current:3,both:2,agree:1,disagree:1,legacyOnly:1,currentOnly:1,neither:0});
});
test('current role projection excludes ambiguous and incomplete candidates and credits only unique recovery',()=>{
 const token=(start,end)=>({kind:'token',span:{start,end}});const tree=(rule,start,end)=>({rule,children:[token(start,end)]});
 const parse={source:{text:'α β γ δ'},fragments:[{status:'ambiguous',candidates:[tree('lemma',0,1),tree('variant',0,1)]},{status:'incomplete',candidates:[tree('lemma',2,3)]},{status:'unmatched',recovery:[{role:'head',candidates:[tree('lemma',4,5)]},{role:'reading',candidates:[tree('variant',6,7),tree('lemma',6,7)]}]}]};
 assert.deepEqual([...currentRoles(parse,{lemma:'lemma',variant:'variant'})],[[4,'lemma']]);
});
test('innermost mapped role overrides enclosing role; lexical-only and separator tokens are not rewarded',()=>{
 const tree={rule:'named',children:[{kind:'token',span:{start:0,end:1}},{kind:'node',node:{rule:'qual',children:[{kind:'token',span:{start:1,end:2}}]}},{kind:'token',span:{start:2,end:3}}]};
 const parse={source:{text:'A*;'},fragments:[{status:'matched',candidates:[tree]}]};assert.deepEqual([...currentRoles(parse,{named:'witness',qual:'qualification'})],[[0,'witness'],[1,'qualification']]);
});
