import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bindStructuralRoles,projectStructuralRoles,ingestText,parseSyntax,runSemanticWorkbench,sourceText} from '../dist/core/index.js';
import {collectAnnotations,partition} from '../web/annotations.js';
const json=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url)));
const p=json('profiles/drafts/genesis.json'),config=json('profiles/drafts/genesis-structural-roles.json'),bound=bindStructuralRoles(config,p),refs=[json('profiles/drafts/genesis-references.json')];
const doc=(text,role,profile=p)=>ingestText(text,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic test',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
const run=text=>runSemanticWorkbench(doc('α β γ δ','main-text'),doc(text,'apparatus'),p,refs);
const projection=r=>projectStructuralRoles(r.syntax.apparatus,bound);
const words=(r,observations)=>observations.map(o=>[sourceText(r.syntax.apparatus.source,o.span),o.rule,o.role]);
test('terminal projection distinguishes written range, linked witness, nested and counter-evidence scopes',()=>{
 const r=run('α — γ] β 25-72-125 (δ 664 (sed hab 72))');
 assert.equal(r.syntax.apparatus.fragments[0].status,'matched');
 const o=projection(r),rows=words(r,o);
 assert.deepEqual(rows,[['—','range-dash','notation'],['-','linked-witnesses','notation'],['-','linked-tail','notation'],['(','nested-variant-block','notation'],['(','counter-group-clause','notation'],[')','counter-group-clause','notation'],[')','nested-variant-block','notation']]);
 for(const a of o){assert.ok(a.scope.start<=a.span.start&&a.span.end<=a.scope.end);assert.deepEqual(a.configuration,{id:config.id,version:config.version});}
 assert.equal(r.semantics.entries[0].readings[0].linkedAttestations[0].relation.state,'unresolved');
});
test('citation notation is not manuscript identity or a locator unit; unrelated parentheses are not projected',()=>{
 const r=run('α] β DialAZ 7 11 s (sed hab 3 5)');
 assert.equal(r.syntax.apparatus.fragments[0].status,'matched');
 const rows=words(r,projection(r));assert.ok(rows.some(x=>x[0]==='s'&&x[1]==='dialogue-spaced-locator'&&x[2]==='citation-locator'));
 assert.ok(rows.some(x=>x[0]==='('&&x[1]==='counter-citation-clause'));
 assert.deepEqual(words(run('α] β 125(mg)'),projection(run('α] β 125(mg)'))),[]);
 assert.ok(r.semantics.entries[0].readings[0].citations[0].ranges.every(x=>x.unit==='other'));
});
test('no projection from ambiguous or malformed fragments; binding rejects invalid or duplicate selectors',()=>{
 for(const raw of ['α] β Aeth-C','α] β 125 (γ 664'])assert.deepEqual(projection(run(raw)),[]);
 for(const edit of [c=>c.profile.version='0.0',c=>c.entries.push(c.entries[0]),c=>c.entries[0].rule='witness-expression',c=>c.entries[0].lexicalRule='integer']){const c=structuredClone(config);edit(c);assert.throws(()=>bindStructuralRoles(c,p));}
});
test('workbench exposes direct-terminal evidence without modifying existing semantic roles or links',()=>{
 const r=run('α — γ] β 25-72-125');const before=JSON.stringify(r),normal=collectAnnotations(r,p.semantics),tagged=collectAnnotations(r,p.semantics,bound);
 assert.equal(JSON.stringify(r),before);assert.deepEqual(tagged.mainText,normal.mainText);
 assert.ok(tagged.apparatus.some(a=>a.details.some(d=>d.label==='Grammar scope'&&d.text.includes('linked-witnesses'))));
 assert.equal(partition(r.syntax.apparatus.source,tagged.apparatus).map(x=>x.text).join(''),r.syntax.apparatus.source.text);
 assert.deepEqual(tagged.apparatus.filter(a=>!a.syntaxOnly).map(a=>[a.role,a.span,a.entry]),normal.apparatus.map(a=>[a.role,a.span,a.entry]));
});
test('same generic projector works with a differently named synthetic production and glyph',()=>{
 const synthetic={id:'synthetic',version:'1',edition:{id:'s',version:'1'},status:'synthetic',normalization:{unicode:'none'},lexicalRules:[{id:'divider',tokenKind:'mark',match:{kind:'literal',value:':'}}],grammar:{start:'division',rules:[{name:'division',alternatives:[[{kind:'token',tokenKind:'mark',ruleId:'divider'}]]}]},references:[]};
 const custom=bindStructuralRoles({id:'role-test',version:'1',profile:{id:synthetic.id,version:synthetic.version},edition:synthetic.edition,entries:[{rule:'division',lexicalRule:'divider',role:'synthetic-divider',description:'Synthetic grammar terminal'}]},synthetic);
 const parse=parseSyntax(doc(':','apparatus',synthetic),synthetic);
 assert.equal(projectStructuralRoles(parse,custom)[0].role,'synthetic-divider');assert.deepEqual(projectStructuralRoles(parse,bound),[]);
});
