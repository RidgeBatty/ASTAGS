import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runSemanticWorkbench, ingestText, makeSpan, sourceText} from '../dist/core/index.js';
import {collectAnnotations, partition, describeValue} from '../web/annotations.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const profile=read('../profiles/drafts/genesis.json'),refs=read('../profiles/drafts/genesis-references.json');
const src=(text,role)=>ingestText(text,{id:{edition:profile.edition,kind:'source',localId:role},role,provenance:{origin:'synthetic UI regression',rights:'synthetic'},formatting:{status:'not-provided'}}).source;
const run=(main,app,section)=>runSemanticWorkbench(src(main,'main-text'),src(app,'apparatus'),profile,[refs],undefined,undefined,section);
const segments=(r,side='apparatus')=>{const doc=side==='apparatus'?r.syntax.apparatus.source:r.syntax.mainText;const tags=collectAnnotations(r)[side];const parts=partition(doc,tags);assert.equal(parts.map(p=>p.text).join(''),doc.text);return parts;};
const primary=(r,role,side='apparatus')=>segments(r,side).filter(p=>p.tags[0]?.role===role).map(p=>p.text);

test('semantic presentation uses contextual roles and preserves raw punctuation, spacing and Unicode',()=>{
  const r=run('¶ α\tβ','α] γ 664; δ Ios I 27 ↓\r\n');
  assert.deepEqual(primary(r,'lemma'),['α']);assert.deepEqual(primary(r,'variant'),['γ','δ']);
  assert.deepEqual(primary(r,'witness'),['664']);assert.deepEqual(primary(r,'citation'),['Ios I 27']);assert.deepEqual(primary(r,'note'),['↓']);
  assert.deepEqual(primary(r,'lemma','mainText'),['α']);
  const citation=collectAnnotations(r).apparatus.find(a=>a.role==='citation');
  assert.equal(citation.details.find(d=>d.label==='Author identity').value.state,'unresolved');
  assert.match(citation.details.find(d=>d.label==='Locator notation').text,/27 \(unit unverified\)/);
  assert.equal(collectAnnotations(r).apparatus.find(a=>a.role==='note').details[0].value.state,'ambiguous');
});
test('nested roles preserve both witness and qualification, written operators and reading context',()=>{
  const r=run('λόγος','λόγος] + β 664(mg); > 125*');
  assert.deepEqual(primary(r,'operator'),['+','>']);assert.deepEqual(primary(r,'qualification'),['(mg)','*']);
  const q=segments(r).find(p=>p.text==='(mg)');assert.deepEqual(q.tags.map(t=>t.role),['qualification','witness']);
  assert.equal(q.tags[0].details[0].value.state,'unresolved');
  const arc=run('α β α','α 1o◠2o 125 = 𝔐');
  const arcTag=segments(arc).find(p=>p.text==='◠');assert.deepEqual(arcTag.tags.map(t=>t.role),['operator','lemma']);
  assert.deepEqual(primary(arc,'lemma','mainText'),['α','α']);
});
test('source-only and ambiguous results do not acquire semantic links',()=>{
  const r=run('λόγος λόγος','λόγος] β 664');assert.equal(r.semantics.entries[0].lemma.target.state,'ambiguous');assert.equal(collectAnnotations(r).mainText.length,0);
  const unsupported=run('α','α] β 664',2);assert.equal(unsupported.semantics.status,'not-configured');assert.deepEqual(collectAnnotations(unsupported),{apparatus:[],mainText:[]});
  const partial=run('λόγος','λόγος] β 664; γ Ios I 27 72; δ 125');
  assert.deepEqual(primary(partial,'variant'),['β','δ']);assert.match(primary(partial,'unsupported').join(''),/Ios I 27 72/);assert.ok(!primary(partial,'unsupported').join('').includes('664'));
});
test('partition rejects foreign and invalid spans, retains overlapping annotations and surrogate pairs',()=>{
  const doc=src('a𝔐β\r\n','apparatus'),other=src(doc.text,'main-text');
  const make=(id,role,span)=>({id,role,span,entry:0,details:[]});
  const wide=make(1,'lemma',makeSpan(doc,0,4)),inner=make(2,'note',makeSpan(doc,1,3)),foreign=make(3,'witness',makeSpan(other,0,1)),broken=make(4,'witness',{...inner.span,end:2});
  const pieces=partition(doc,[wide,inner,foreign,broken]);assert.equal(pieces.map(p=>p.text).join(''),doc.text);
  assert.deepEqual(pieces.find(p=>p.text==='𝔐').tags.map(t=>t.id),[2,1]);assert.ok(pieces.every(p=>p.tags.every(t=>t.id<3)));
  assert.equal(describeValue({kind:'segments',segments:[inner.span]},[doc]),'𝔐');assert.equal(sourceText(doc,inner.span),'𝔐');
});

test('provisional grammar roles remain visually inspectable without semantic links or fabricated witness evidence',()=>{
 const r=run('α γ ζ','α] β 125 | γ] δ 125) | ζ] η Ios I 27');
 const {apparatus,mainText}=collectAnnotations(r,profile.semantics);const doc=r.syntax.apparatus.source;
 const parts=partition(doc,apparatus);assert.equal(parts.map(p=>p.text).join(''),doc.text);
 const candidate=apparatus.find(a=>a.provisional&&a.role==='citation');assert.equal(sourceText(doc,candidate.span),'Ios I 27');assert.equal(candidate.entry,null);assert.ok(candidate.details.every(d=>!d.value));
 assert.ok(apparatus.some(a=>a.provisional&&a.role==='lemma'&&sourceText(doc,a.span)==='γ'));
 assert.ok(apparatus.some(a=>a.provisional&&a.role==='unsupported'));assert.equal(mainText.length,1);assert.equal(r.semantics.entries.length,1);
 assert.deepEqual(collectAnnotations(run('α','α] β 125) | γ] δ 125',2),profile.semantics),{apparatus:[],mainText:[]});
});


test('recognized literal signs survive failed grammar without promoting contextual interpretations',()=>{
 const raw='α] β 125 ( ↓ ※ ✱ ◠ ÷ ´ ’ - — 𝔐 || (x+) (-x) 😀';
 const r=run('α',raw),before=JSON.stringify(r),doc=r.syntax.apparatus.source;
 const previous=collectAnnotations(r,profile.semantics),withSigns=collectAnnotations(r,profile.semantics,undefined,profile);
 assert.equal(JSON.stringify(r),before,'Presentation must not mutate engine output');
 assert.deepEqual(withSigns.apparatus.filter(a=>!a.lexicalOnly),previous.apparatus);
 assert.deepEqual(withSigns.mainText,previous.mainText);
 const signs=withSigns.apparatus.filter(a=>a.lexicalOnly);
 const sign=raw=>signs.find(a=>sourceText(doc,a.span)===raw);
 for(const c of ['↓','※','✱','◠','÷','´','’','-','—','𝔐','||','+'])assert.ok(sign(c),c);
 assert.ok(!sign('😀'));assert.ok(!sign('x'));
 assert.equal(sign('𝔐').span.end-sign('𝔐').span.start,2);
 const arrow=sign('↓');assert.equal(arrow.role,'lexical');assert.equal(arrow.entry,null);
 assert.ok(arrow.details.some(d=>d.text.includes('U+2193')));
 assert.ok(arrow.details.some(d=>d.text==='Metobelus / Apparatus II reference'));
 assert.ok(arrow.details.some(d=>d.label==='Profile reference (not contextual evidence)'));
 assert.ok(signs.every(a=>!a.provisional&&!a.reading&&!a.referenceUse&&!a.referenceUses&&a.details.every(d=>!d.value)));
 const parts=partition(doc,withSigns.apparatus);assert.equal(parts.map(p=>p.text).join(''),raw);
 assert.deepEqual(parts.find(p=>p.text==='↓').tags.map(a=>a.role),['lexical','unsupported']);
 assert.ok(parts.some(p=>p.tags[0]?.role==='unsupported'&&p.text.includes('😀')));
 assert.deepEqual(collectAnnotations(r,profile.semantics,undefined,{...profile,version:'wrong'}),previous);
});
test('lexical fallback never splits established annotations or actual variation boundaries, or annotates source-only sections',()=>{
 const r=run('α γ','α] β 125* ↓ | γ] δ 125');
 const previous=collectAnnotations(r,profile.semantics),withSigns=collectAnnotations(r,profile.semantics,undefined,profile);
 assert.deepEqual(withSigns,previous);
 const section2=run('α','α] β 125) ↓',2);
 assert.deepEqual(collectAnnotations(section2,profile.semantics,undefined,profile),{apparatus:[],mainText:[]});
 const custom=structuredClone(profile);custom.id='synthetic-sign-test';custom.version='1';
 custom.lexicalRules.push({id:'snowman',tokenKind:'symbol',match:{kind:'literal',value:'☃'}});
 const testRun=runSemanticWorkbench(src('α','main-text'),src('α] β 125 ☃ 😀','apparatus'),custom,[refs]);
 const signs=collectAnnotations(testRun,custom.semantics,undefined,custom).apparatus.filter(a=>a.lexicalOnly);
 assert.ok(signs.some(a=>sourceText(testRun.syntax.apparatus.source,a.span)==='☃'));
 assert.ok(!signs.some(a=>sourceText(testRun.syntax.apparatus.source,a.span)==='😀'));
 assert.ok(signs.every(a=>!a.details.some(d=>d.label==='Possible meanings (edition profile)')));
});
