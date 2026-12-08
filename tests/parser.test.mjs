import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseSyntax,validateSyntaxProfile,loadSyntaxProfile,runWorkbench,ingestText,reconstructSource,sourceText,idKey} from '../dist/core/index.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const genesis=read('../profiles/drafts/genesis.json'),alpha=read('./fixtures/alpha.json').profile,beta=read('./fixtures/beta.json').profile;
const source=(text,p=genesis,role='apparatus',localId=role)=>{const r=ingestText(text,{id:{edition:p.edition,kind:'source',localId},role,provenance:{origin:'synthetic test',rights:'synthetic'},formatting:{status:'not-provided'}});assert.equal(r.status,'complete');return r.source;};
const parse=(text,p=genesis,limits)=>parseSyntax(source(text,p),p,limits);
const states=r=>r.fragments.map(f=>f.status);
const nodes=(n,rule)=>[...(n.rule===rule?[n]:[]),...n.children.flatMap(c=>c.kind==='node'?nodes(c.node,rule):[])];
const leaves=n=>n.children.flatMap(c=>c.kind==='node'?leaves(c.node):[c]);
function coverage(r){
  assert.equal(reconstructSource(r.source,r.tokens),r.source.text);
  let offset=0,index=0;
  for(const f of r.fragments){assert.equal(f.span.start,offset);assert.equal(f.tokenStart,index);assert.ok(f.tokenEnd>=index);assert.equal(r.tokens.slice(f.tokenStart,f.tokenEnd).map(t=>t.raw).join(''),sourceText(r.source,f.span));offset=f.span.end;index=f.tokenEnd;
    if(f.recovery){let end=f.span.start;for(const part of f.recovery){assert.equal(part.span.start,end);end=part.span.end;for(const n of part.candidates){assert.ok(n.span.start>=part.span.start&&n.span.end<=part.span.end);assert.equal(leaves(n).map(l=>sourceText(r.source,l.span)).join(''),sourceText(r.source,n.span));}}assert.equal(end,f.span.end);}
    for(const n of f.candidates){assert.deepEqual(n.span,f.span);assert.deepEqual(leaves(n).map(l=>idKey(l.token)),r.tokens.slice(f.tokenStart,f.tokenEnd).map(t=>idKey(t.id)));assert.equal(leaves(n).map(l=>sourceText(r.source,l.span)).join(''),sourceText(r.source,f.span));}
  }assert.equal(index,r.tokens.length);assert.equal(offset,r.source.text.length);
}
test('explicit continuous lemma, variants, multiple numeric attestations and readings; exact source tree leaves',()=>{
  const r=parse(' καὶ λόγος ] ῥῆμα 11 22; φωνή 33\r\n');assert.equal(r.status,'complete');assert.deepEqual(states(r),['matched']);coverage(r);
  const root=r.fragments[0].candidates[0];const extract=rule=>nodes(root,rule).map(n=>sourceText(r.source,n.span));assert.deepEqual(extract('lemma'),['καὶ λόγος']);assert.deepEqual(extract('variant'),['ῥῆμα','φωνή']);assert.deepEqual(extract('numeric-attestation'),['11','22','33']);assert.equal(nodes(root,'reading').length,2);
});
test('multiple entries, terminal boundary and whitespace, including source spans',()=>{const r=parse('λόγος] ῥῆμα 11 | φωνή] ἦχος 22 |\r\n');assert.equal(r.status,'complete');assert.deepEqual(states(r),['matched','boundary','matched','boundary','padding']);coverage(r);});
test('unsupported or malformed entry retained whole; next top-level entry can recover',()=>{const r=parse('λόγος] ῥῆμα XYZ I 19 | φωνή] ἦχος 22');assert.equal(r.status,'partial');assert.deepEqual(states(r),['unmatched','boundary','matched']);assert.equal(r.fragments[0].candidates.length,0);assert.ok(r.diagnostics.some(d=>d.code==='PARSE_UNSUPPORTED'));coverage(r);});
test('guarded punctuation does not create false recovery; unbalanced or conflicting guards suppress later splits',()=>{const balanced=parse('λόγος] ῥῆμα (11 | 22) | φωνή] ἦχος 33');assert.deepEqual(states(balanced),['unmatched','boundary','matched']);coverage(balanced);for(const input of ['λόγος] ῥῆμα (11 | φωνή] ἦχος 33','λόγος] ῥῆμα 11) | φωνή] ἦχος 33','λόγος] ῥῆμα ([11) | φωνή] ἦχος 33']){const r=parse(input);assert.deepEqual(states(r),['unmatched']);assert.ok(r.diagnostics.some(d=>d.code==='PARSE_FRAMING_GUARD'));coverage(r);}});
test('unsupported citation tails, ranges, qualifiers or unknown characters never become full matches',()=>{for(const t of ['λόγος] ῥῆμα Ios I 19 72','λόγος] ῥῆμα 11**','λόγος] ῥῆμα 11–22','λόγος] + 11','λόγος] > ῥῆμα 22','λόγος] ῥῆμα 11※','λόγος] ῥῆμα 11 || φωνή] ἦχος 22']){const r=parse(t);assert.equal(r.status,'partial');assert.ok(r.fragments.every(f=>f.candidates.length===0));coverage(r);}});
test('empty and repeated boundaries are diagnosed without discarding bytes',()=>{for(const t of ['',' ','|','| |','λόγος] ῥῆμα 11 | |']){const r=parse(t);assert.equal(r.status,'partial');coverage(r);}});
test('synthetic delimiter contrast and absence of edition fallback',()=>{for(const [p,ok,bad] of [[alpha,'α]β 11','α:β 11'],[beta,'α:β 11','α]β 11']]){assert.equal(parse(ok,p).status,'complete');const r=parse(bad,p);assert.equal(r.status,'partial');coverage(r);}});
const token={kind:'token',tokenKind:'word',ruleId:'greek'},ref=name=>({kind:'rule',name});
const ambiguity={...alpha,grammar:{start:'entry',rules:[{name:'entry',alternatives:[[ref('a')],[ref('b')]]},{name:'a',alternatives:[[token]]},{name:'b',alternatives:[[token]]}]}};
test('ambiguous full matches retained and deterministic, no selected result',()=>{const r=parse('α',ambiguity);assert.equal(r.status,'partial');assert.deepEqual(states(r),['ambiguous']);assert.equal(r.fragments[0].candidates.length,2);assert.ok(r.diagnostics.some(d=>d.code==='PARSE_AMBIGUOUS'));assert.deepEqual(parse('α',ambiguity),r);coverage(r);});
test('global search budget fails closed; previous fragments preserved, later fragments incomplete',()=>{const maxSteps=parse('λόγος] ῥῆμα 11 ').steps+10;const r=parse('λόγος] ῥῆμα 11 | φωνή] ἦχος 22 | α] β 33',genesis,{maxSteps});assert.deepEqual(states(r),['matched','boundary','incomplete','boundary','incomplete']);assert.equal(r.steps,maxSteps);assert.ok(r.diagnostics.some(d=>d.code==='PARSE_BUDGET'));coverage(r);for(const limits of [{maxStates:1},{maxSteps:1}]){const r=parse('α',ambiguity,limits);assert.deepEqual(states(r),['incomplete']);assert.equal(r.fragments[0].candidates.length,0);coverage(r);}const deep=parse('α] β 11',genesis,{maxDepth:1});assert.deepEqual(states(deep),['incomplete']);coverage(deep);});
test('token ceiling, invalid limit, source role and edition errors fail with explicit diagnostics',()=>{const r=parse('α] β 11',genesis,{maxTokens:1});assert.equal(r.status,'failed');assert.deepEqual(states(r),['incomplete']);coverage(r);assert.equal(parse('α',genesis,{maxDepth:1e6}).diagnostics.at(-1).code,'PARSE_LIMIT_CONFIG');assert.equal(parseSyntax(source('α',genesis,'main-text'),genesis).status,'failed');assert.equal(parseSyntax(source('α',alpha),genesis).status,'failed');});
test('runtime grammar validation: unknown rules, duplicates, malformed symbols, nonproductive and non-consuming cycles, nullable start',()=>{const bad=[{start:'absent',rules:alpha.grammar.rules},{start:'entry',rules:[...alpha.grammar.rules,...alpha.grammar.rules]},{start:'entry',rules:[{name:'entry',alternatives:[[ref('missing')]]}]},{start:'entry',rules:[{name:'entry',alternatives:[[ref('entry')],[token]]}]},{start:'entry',rules:[{name:'entry',alternatives:[[token,ref('entry')]]}]},{start:'entry',rules:[{name:'entry',alternatives:[[]]}]},{start:'entry',rules:[{name:'entry',alternatives:[[ref('empty'),ref('entry')],[token]]},{name:'empty',alternatives:[[]]}]},{start:'entry',rules:[{name:'entry',alternatives:[[token],[token]]}]},{start:'entry',rules:[{name:'entry',alternatives:[[{...token,ruleId:'wrong'}]]}]},{...genesis.grammar,framing:{...genesis.grammar.framing,boundaryRuleId:'space'}}];for(const grammar of bad){const p={...genesis,grammar};assert.equal(validateSyntaxProfile(p).status,'failed',JSON.stringify(grammar));const r=parse('α',p);assert.equal(r.status,'failed');coverage(r);}assert.equal(loadSyntaxProfile(JSON.stringify(genesis).replace('"start":"entry"','"start":"entry","start":"entry"')).status,'failed');assert.equal(loadSyntaxProfile(JSON.stringify(genesis)).status,'complete');});
test('development syntax expectations; main-text alignment deliberately absent',()=>{const fixtures=read('./fixtures/development.json'),matched=new Set(['F01','F02','F03','F04','F05','F06','F07','F08','F09','F10','F14']);for(const f of fixtures){const r=runWorkbench(source(f.mainText,genesis,'main-text'),source(f.apparatus),genesis);assert.equal(r.stage,'syntax');assert.equal(r.status,matched.has(f.id)?'complete':'partial',f.id);assert.ok(!('variationUnits' in r));coverage(r.apparatus);assert.equal(reconstructSource(r.mainText,r.mainTokens.tokens),f.mainText);}});
test('separate evaluation candidates retain unsupported notation; no semantic gold claim',()=>{const cases=read('./fixtures/held-out.json');for(const f of cases){const r=parse(f.apparatus);assert.equal(r.status,['H01','H02','H03'].includes(f.id)?'complete':'partial',f.id);coverage(r);}});
test('workbench requires distinct source roles and diagnoses absent main text',()=>{const a=source('α] β 11');assert.equal(runWorkbench(a,a,genesis).status,'failed');const r=runWorkbench(source('',genesis,'main-text'),a,genesis);assert.equal(r.status,'partial');assert.ok(r.diagnostics.some(d=>d.code==='WORKBENCH_NO_MAIN_TEXT'));});
test('framing boundary comes from the profile, not a hardcoded vertical bar',()=>{
  const p={...alpha,lexicalRules:[...alpha.lexicalRules,{id:'unit-end',tokenKind:'boundary',match:{kind:'literal',value:'!'}}],grammar:{...alpha.grammar,framing:{boundaryRuleId:'unit-end',guardPairs:[],paddingRuleIds:['space']}}};
  const r=parse('α]β 11!γ]δ 22!\n',p);assert.equal(r.status,'complete');assert.deepEqual(states(r),['matched','boundary','matched','boundary','padding']);coverage(r);assert.equal(parse('α]β 11|γ]δ 22',p).status,'partial');
});
test('generic grammar can recognize nested syntax without special parser branches',()=>{
  const open={kind:'token',tokenKind:'punctuation',ruleId:'open-paren'},close={kind:'token',tokenKind:'punctuation',ruleId:'close-paren'};
  const p={...genesis,grammar:{start:'entry',rules:[{name:'entry',alternatives:[[open,ref('entry'),close],[token]]}]}};
  const r=parse('((α))',p);assert.equal(r.status,'complete');assert.equal(nodes(r.fragments[0].candidates[0],'entry').length,3);coverage(r);
});
test('memoized rule results preserve distinct derivations, depth limits and bounded expanded output',()=>{
  const shared={...alpha,grammar:{start:'entry',rules:[{name:'entry',alternatives:[[ref('a')],[ref('b')]]},{name:'a',alternatives:[[ref('leaf')]]},{name:'b',alternatives:[[ref('leaf')]]},{name:'leaf',alternatives:[[token]]}]}};
  const r=parse('α',shared);assert.equal(r.fragments[0].status,'ambiguous');assert.equal(r.fragments[0].candidates.length,2);coverage(r);assert.deepEqual(parse('α',shared),r);
  const depth={...alpha,grammar:{start:'entry',rules:[{name:'entry',alternatives:[[ref('leaf')],[ref('a')]]},{name:'a',alternatives:[[ref('leaf')]]},{name:'leaf',alternatives:[[token]]}]}};
  const d=parse('α',depth,{maxDepth:1});assert.equal(d.fragments[0].status,'incomplete');assert.equal(d.fragments[0].candidates.length,0);coverage(d);
  // Repeated nullable subtrees form a compact internal DAG but a potentially huge expanded tree.
  const rules=[{name:'entry',alternatives:[[ref('n0'),token]]},...Array.from({length:18},(_,i)=>({name:`n${i}`,alternatives:[[ref(`n${i+1}`),ref(`n${i+1}`)]]})),{name:'n18',alternatives:[[]]}];
  const large=parse('α',{...alpha,grammar:{start:'entry',rules}},{maxSteps:1000});assert.equal(large.fragments[0].status,'incomplete');assert.equal(large.fragments[0].candidates.length,0);assert.ok(large.diagnostics.some(x=>x.code==='PARSE_BUDGET'));coverage(large);
});

test('FIRST-token pruning respects nullable prefixes, distinct derivations and literal constraints',()=>{
  const literal=value=>({...token,literal:value});
  const p={...alpha,grammar:{start:'entry',rules:[{name:'entry',alternatives:[[ref('prefix'),literal('β')],[ref('other'),literal('β')],[literal('γ')]]},{name:'prefix',alternatives:[[],[literal('α')]]},{name:'other',alternatives:[[ref('empty')]]},{name:'empty',alternatives:[[]]}]}};
  for(const [text,status,count] of [['β','ambiguous',2],['αβ','unmatched',0],['γ','matched',1],['δ','unmatched',0]]){const r=parse(text,p);assert.equal(r.fragments[0].status,status);assert.equal(r.fragments[0].candidates.length,count);coverage(r);}
  // A nullable prefix can consume a token, or allow the following symbol to begin the match.
  const spaced={...alpha,grammar:{start:'entry',rules:[{name:'entry',alternatives:[[ref('prefix'),literal('β')]]},{name:'prefix',alternatives:[[],[literal('α'),{kind:'token',tokenKind:'whitespace',ruleId:'space'}]]}]}};
  for(const text of ['β','α β']){const r=parse(text,spaced);assert.equal(r.fragments[0].status,'matched');coverage(r);}
});
test('grammar rule-count limit accommodates larger profiles while staying bounded',()=>{
 const rules=Array.from({length:256},(_,i)=>({name:`r${i}`,alternatives:[[token]]}));const p={...alpha,grammar:{start:'r0',rules}};assert.equal(validateSyntaxProfile(p).status,'complete');assert.equal(validateSyntaxProfile({...p,grammar:{...p.grammar,rules:[...rules,{name:'overflow',alternatives:[[token]]}]}}).status,'failed');
});

test('damaged framing offers a lossless alternative ledger; later matches and a valid head remain provisional',()=>{
 const input='α] β 125 | γ] δ 125) ε 664 | ζ] η 125 | om θ [ι 664 | om κ 125';
 const r=parse(input),outer=r.fragments.at(-1);coverage(r);assert.deepEqual(states(r),['matched','boundary','unmatched']);
 const parts=outer.framingRecovery;assert.ok(parts);assert.deepEqual(parts.map(f=>f.status),['unmatched','boundary','matched','boundary','unmatched','boundary','matched']);
 assert.equal(parts.map(f=>sourceText(r.source,f.span)).join(''),sourceText(r.source,outer.span));
 let next=outer.tokenStart;for(const f of parts){assert.equal(f.tokenStart,next);next=f.tokenEnd;for(const n of f.candidates)assert.deepEqual(leaves(n).map(x=>idKey(x.token)),r.tokens.slice(f.tokenStart,f.tokenEnd).map(t=>idKey(t.id)));}assert.equal(next,outer.tokenEnd);
 assert.equal(parts[0].recovery[0].role,'head');assert.equal(parts[0].recovery[0].candidates.length,1);assert.equal(parts[0].recovery[1].candidates.length,0);
 assert.deepEqual(r.diagnostics.filter(d=>d.code==='PARSE_FRAMING_DAMAGE').map(d=>sourceText(r.source,d.span)),[')', '[']);
 assert.deepEqual(parse(input),r);
});
test('provisional recovery protects balanced guards, unspaced and double bars, and uses profile framing',()=>{
 const input='α] β 125) | γ] δ (125 | 664) | ζ] η 125 | θ|ι || κ';
 const r=parse(input);const parts=r.fragments[0].framingRecovery;assert.ok(parts);assert.equal(parts.filter(f=>f.status==='boundary').length,3);assert.ok(parts.some(f=>sourceText(r.source,f.span).includes('(125 | 664)')));assert.ok(parts.some(f=>sourceText(r.source,f.span).includes('θ|ι || κ')));
 const p=structuredClone(genesis);p.lexicalRules.find(x=>x.id==='vertical-bar').match.value='!';
 const other=parse('α] β 125) ! γ] δ 125',p);assert.equal(other.fragments[0].framingRecovery.filter(x=>x.status==='matched').length,1);
 assert.equal(parse('α] β 125) | γ XYZ').fragments[0].framingRecovery,undefined);
 const noContext=structuredClone(genesis);delete noContext.grammar.framing.boundaryContext;assert.equal(parse('α] β 125) | γ] δ 125',noContext).fragments[0].framingRecovery,undefined);
});
test('provisional recovery consumes the same bounded search budget and never publishes a truncated alternative',()=>{
 const text='α] β 125) | γ] δ 125 | ε] ζ 664';const full=parse(text);assert.ok(full.fragments[0].framingRecovery);
 for(const maxSteps of [1,Math.floor(full.steps/2),full.steps-1]){const r=parse(text,genesis,{maxSteps});coverage(r);assert.ok(r.steps<=maxSteps);assert.equal(r.fragments[0].framingRecovery,undefined);assert.ok(r.diagnostics.some(x=>x.code==='PARSE_FRAMING_RECOVERY_BUDGET'));}
});

test('suffix lookahead prunes only impossible full matches, retains nullable and ambiguous continuations',()=>{
 const space={kind:'token',tokenKind:'whitespace',ruleId:'space'},num={kind:'token',tokenKind:'number',ruleId:'integer'};
 // A sequence of proper prefixes is not a set of competing full root matches.
 const p={...alpha,grammar:{start:'entry',rules:[{name:'entry',alternatives:[[token],[token,space],[token,space,num]]}]}};
 const unique=parse('α 12',p,{maxStates:1});assert.deepEqual(states(unique),['matched']);coverage(unique);
 const q={...beta,grammar:{start:'entry',rules:[{name:'entry',alternatives:[[token,ref('tail')]]},{name:'tail',alternatives:[[],[ref('left')],[ref('right')]]},{name:'left',alternatives:[[space,num]]},{name:'right',alternatives:[[space,num]]}]}};
 const empty=parse('α',q,{maxStates:1});assert.deepEqual(states(empty),['matched']);coverage(empty);
 const both=parse('α 12',q);assert.deepEqual(states(both),['ambiguous']);assert.equal(both.fragments[0].candidates.length,2);coverage(both);
 const limited=parse('α 12',q,{maxStates:1});assert.deepEqual(states(limited),['incomplete']);assert.equal(limited.fragments[0].candidates.length,0);coverage(limited);
});
