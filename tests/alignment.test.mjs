import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ingestText,runSemanticWorkbench,sourceText,reconstructSource,createInterchange,alignLemma,makeSpan,tokenize} from '../dist/core/index.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url)));
const profile=read('../profiles/drafts/genesis.json'),refs=read('../profiles/drafts/genesis-references.json');
const src=(text,role,p=profile)=>ingestText(text,{id:{edition:p.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic alignment test',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
const run=(main,app,p=profile,d=[refs])=>runSemanticWorkbench(src(main,'main-text',p),src(app,'apparatus',p),p,d);
const target=r=>r.semantics.entries[0].lemma.target;
const spans=r=>(target(r).state==='resolved'?[target(r).selected]:target(r).candidates).map(c=>c.value.segments[0]);
const raws=r=>spans(r).map(s=>sourceText(r.syntax.mainText,s));
test('expanded comparison never hides equivalent occurrences behind an exact match',()=>{
 for(const [main,app] of [['καὶ καί','καί] δε 125'],['Καί καί','καί] δε 125'],['καί Καὶ','καί] δε 125']]){const r=run(main,app);assert.equal(target(r).state,'ambiguous');assert.equal(raws(r).length,2);assert.ok(!('selected' in target(r)));}
 const r=run('Καὶ ἦν','καί] δε 125');assert.equal(target(r).state,'resolved');assert.deepEqual(raws(r),['Καὶ']);assert.ok(target(r).selected.evidence.some(e=>e.description.includes('case-and-acute-grave')));
});
test('normalization preserves distinctions and original combining characters, not just displayed text',()=>{
 for(const [main,lemma] of [['ὅρος','ὄρος'],['ἦν','ἤν'],['ᾳ','α'],['ϊ','ι'],['α̅','α'],['λόγος','λογος']])assert.equal(target(run(main,`${lemma}] β 125`)).state,'unresolved');
 const r=run('¶ ά, β','ά β] γ 125');assert.equal(target(r).state,'resolved');assert.deepEqual(raws(r),['ά, β']);assert.deepEqual([spans(r)[0].start,spans(r)[0].end],[2,7]);
 assert.ok(target(r).selected.evidence.some(e=>e.span?.source.localId==='main-text'&&sourceText(r.syntax.mainText,e.span)===','));
 assert.equal(reconstructSource(r.syntax.mainText,r.syntax.mainTokens.tokens),'¶ ά, β');assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),'ά β] γ 125');
 assert.equal(createInterchange(r,profile,[refs],{mode:'api'}).status,'valid');assert.deepEqual(r,run('¶ ά, β','ά β] γ 125'));
});
test('punctuation is a main-text-only, explicit opt-in; punctuation-separated duplicate sequences remain ambiguous',()=>{
 const r=run('α β α, β','α β] γ 125');assert.equal(target(r).state,'ambiguous');assert.deepEqual(raws(r),['α β','α, β']);
 for(const main of ['α; β','α. β','α ¶ β','α [β','α | β','α 1 β','α ξ β'])assert.equal(target(run(main,'α β] γ 125')).state,'unresolved');
 const p=structuredClone(profile);delete p.semantics.alignment;delete p.semantics.contextualAlignment;
 assert.equal(target(run('Καὶ','καί] β 125',p)).state,'unresolved');assert.equal(target(run('α, β','α β] γ 125',p)).state,'unresolved');
 const alternate=structuredClone(profile);alternate.status='synthetic';alternate.semantics.alignment={comparison:'exact',mainTextPunctuationRuleIds:['colon'],source:'synthetic contrasting policy'};
 assert.equal(target(run('Καὶ','καί] β 125',alternate)).state,'unresolved');assert.equal(target(run('α, β','α β] γ 125',alternate)).state,'unresolved');assert.deepEqual(raws(run('α: β','α β] γ 125',alternate)),['α: β']);
});
test('range endpoint candidates are evaluated jointly; ordinal disagreement remains unresolved',()=>{
 const r=run('Καὶ β γ καί','καί — γ] δ 125');assert.deepEqual(raws(r),['Καὶ β γ']);
 assert.equal(target(run('Καὶ γ καί γ','καί — γ] δ 125')).state,'ambiguous');
 const q=run('Καὶ καί','καί 1o] β 125');assert.equal(target(q).state,'unresolved');assert.deepEqual(raws(q),['καί','Καὶ']);
 const p=run('α, β α β','α β 1o] γ 125');assert.equal(target(p).state,'unresolved');assert.deepEqual(raws(p),['α β','α, β']);
 assert.equal(target(run('α, β α β','α β ult] γ 125')).state,'resolved');
});
test('invalid comparison policies are rejected, including unknown or overlapping lexical rule IDs',()=>{
 for(const change of [{comparison:'accentless'},{mainTextPunctuationRuleIds:['unknown']},{mainTextPunctuationRuleIds:['greek']},{mainTextPunctuationRuleIds:['space']},{mainTextPunctuationRuleIds:['comma','comma']},{source:''}]){const p=structuredClone(profile);Object.assign(p.semantics.alignment,change);const r=run('α','α] β 125',p);assert.equal(r.semantics.status,'failed');assert.ok(r.diagnostics.some(d=>d.code==='SEM_CONFIG'));}
});
test('bounded candidate generation fails closed rather than choosing from a truncated occurrence list',()=>{
 const p=structuredClone(profile);delete p.semantics.lemmaForms;const m=src('α '.repeat(4097),'main-text',p),a=src('α','apparatus',p);
 const t=alignLemma({rule:'lemma',span:makeSpan(a,0,1),children:[]},m,tokenize(m,p).tokens,a,tokenize(a,p).tokens,p.semantics);
 assert.equal(t.state,'unresolved');assert.match(t.reason,/budget exceeded/);assert.deepEqual(t.candidates,[]);assert.ok(!('selected' in t));
});

test('attached elision signs retain source glyphs and full endpoints while configured comparison equates written forms',()=>{
 for(const [main,app,expected] of [['καὶ καθ᾿ ὁμοιότης','καὶ καθ᾿ ὁμοιότης] β 125','καὶ καθ᾿ ὁμοιότης'],['καθ᾿ α','καθ’] β 125','καθ᾿'],['κατ᾿ εἰκόνα αὐτόν','κατ’ — αὐτόν] β 125','κατ᾿ εἰκόνα αὐτόν'],["καθ' α",'καθ᾿] β 125',"καθ'"]]){
  const r=run(main,app);assert.equal(target(r).state,'resolved',app);assert.deepEqual(raws(r),[expected]);assert.ok(target(r).selected.evidence.some(e=>e.description.includes('Attached elision mark')));assert.equal(reconstructSource(r.syntax.mainText,r.syntax.mainTokens.tokens),main);assert.equal(reconstructSource(r.syntax.apparatus.source,r.syntax.apparatus.tokens),app);assert.equal(createInterchange(r,profile,[refs],{mode:'api'}).status,'valid');
 }
});
test('elision does not expand omitted letters, remove the sign, skip detached marks or bypass ordinal disagreement',()=>{
 for(const [main,app] of [['καθ᾿','καθ] β 125'],['καθ','καθ’] β 125'],['καθ ᾿','καθ’] β 125'],['κατά','κατ’] β 125'],['καθ᾿ καθ’','καθ’ 1o] β 125']])assert.equal(target(run(main,app)).state,'unresolved',main+' / '+app);
 const a=run('καθ᾿ καθ’','καθ’] β 125');assert.equal(target(a).state,'ambiguous');assert.deepEqual(raws(a),['καθ᾿','καθ’']);
 const b=run('καθ᾿ καθ’','καθ’ 2o] β 125');assert.equal(target(b).state,'unresolved');
 const p=structuredClone(profile);delete p.semantics.alignment.elision;assert.equal(target(run('καθ᾿','καθ’] β 125',p)).state,'unresolved');
});
test('attached elision policy must name disjoint literal mark rules admitted by its exact word production',()=>{
 for(const change of [{rule:'lemma'},{markRuleIds:['comma']},{markRuleIds:['greek']},{markRuleIds:['space']},{markRuleIds:['unknown']},{markRuleIds:[]},{markRuleIds:['right-quote']},{source:''}]){const p=structuredClone(profile);Object.assign(p.semantics.alignment.elision,change);assert.equal(run('α','α] β 125',p).semantics.status,'failed');}
});
