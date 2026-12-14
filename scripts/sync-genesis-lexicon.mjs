// Maintainer tool: project the edition's draft registry into exact grammar terminals.
// This does not read the corpus or legacy XML. The parser consumes only the versioned profile.
import {readFileSync,writeFileSync} from 'node:fs';
const profilePath=new URL('../profiles/drafts/genesis.json',import.meta.url);
const refs=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url),'utf8'));
const profile=JSON.parse(readFileSync(profilePath,'utf8'));
if(!profile.references.some(r=>r.id===refs.id&&r.version===refs.version)||JSON.stringify(profile.edition)!==JSON.stringify(refs.edition))throw Error('Mismatched Genesis registry');
const plain=s=>/^[A-Za-z]+$/.test(s); // Whole lexical tokens only; no apparatus parsing.
const names=(kinds,filter=plain)=>[...new Set(refs.assertions.filter(a=>kinds.includes(a.witness.kind)&&filter(a.siglum)).map(a=>a.siglum))].sort();
const rule=n=>{const r=profile.grammar.rules.find(r=>r.name===n);if(!r)throw Error(`Missing rule ${n}`);return r;};
const lex=new Map(profile.lexicalRules.map(l=>[l.id,l]));
const token=(ruleId,values)=>({kind:'token',tokenKind:lex.get(ruleId).tokenKind,ruleId,literals:values});
let changed=false;
function replace(n,alternatives){const r=rule(n);if(JSON.stringify(r.alternatives)!==JSON.stringify(alternatives)){r.alternatives=alternatives;changed=true;}}
function setOf(n){const values=rule(n).alternatives[0]?.[0]?.literals;if(!Array.isArray(values)||!values.length)throw Error(`Missing exact terminal set: ${n}`);return values;}
// Tokenize registry sigla only, not apparatus strings. Exact multi-token alternatives preserve
// the existing maximal-munch token boundaries; never accept arbitrary combinations of suffixes.
const pieces=s=>{const chunks=s.match(/[A-Za-z]+|[0-9]+|[´’'′]/gu)??[];if(chunks.join('')!==s)throw Error(`Unsupported registry siglum ${s}`);return chunks.map(raw=>({raw,ruleId:plain(raw)?'latin':/^\d+$/.test(raw)?'integer':profile.lexicalRules.find(l=>l.match.kind==='literal'&&l.match.value===raw)?.id}));};
function sigla(n,kinds,include){
 const grouped=new Map();
 for(const sig of names(kinds,include)){
  const ts=pieces(sig);if(ts.some(t=>!t.ruleId))throw Error(`No lexical matcher for ${sig}`);
  // Group only the first token of alternatives with identical literal tails. This cannot generate a cross-product of unseen sigla.
  const key=JSON.stringify([ts[0].ruleId,ts.slice(1)]);const g=grouped.get(key)??{first:ts[0].ruleId,values:[],tail:ts.slice(1)};g.values.push(ts[0].raw);grouped.set(key,g);
 }
 replace(n,[...grouped.values()].map(g=>[token(g.first,g.values),...g.tail.map(t=>({kind:'token',tokenKind:lex.get(t.ruleId).tokenKind,ruleId:t.ruleId,literal:t.raw}))]));
}
// Pure numeric manuscript IDs already use the numeric-attestation rule.
sigla('named-siglum',['manuscript','version','printed-edition'],s=>!/^\d+$/.test(s)&&!s.includes(' '));
sigla('group-siglum',['group'],()=>true);
// The explicit foreign-reading branch accepts version evidence only, not Greek manuscript sigla.
if(profile.semantics.foreignVariantRule)sigla('foreign-version-siglum',['version'],s=>!s.includes(' '));
// Exact version-local codex aliases; do not identify their number with a Greek manuscript.
const codAliases=names(['manuscript'],s=>s.includes(' '));
replace('cod-siglum',codAliases.map(s=>{const m=/^([A-Za-z]+) ([0-9]+)$/.exec(s);if(!m)throw Error(`Unsupported codex alias ${s}`);return [{kind:'token',tokenKind:lex.get('latin').tokenKind,ruleId:'latin',literal:m[1]},{kind:'token',tokenKind:lex.get('space').tokenKind,ruleId:'space'},{kind:'token',tokenKind:lex.get('integer').tokenKind,ruleId:'integer',literal:m[2]}];}));
const allAuthors=names(['patristic-source']);
const c=profile.semantics.citation;
const subsets=[c.singleAuthorRule,c.continuedAuthorRule,c.continuedSingleAuthorRule,...(c.additionalAuthorRules??[])].filter(Boolean);
// Explicit source-only citation spellings are not registry assertions. Check the
// exact terminal and the edition's source label, rather than auto-adding identities.
const sourceOnlyAuthors=new Map([
 ['latin-psphilo-author',{written:'LatPsPhil',label:'PsPhil (PS-PHo)',record:'latin-citation-0415'}],
 ['missale-source',{written:'MissMoz',label:'MissMoz (M-M)',record:'latin-citation-0350'}]
]);
const citationCatalogue=JSON.parse(readFileSync(new URL('../reference-data/sources/genesis/citation-evidence.json',import.meta.url),'utf8')).records;
for(const n of subsets){
 if(sourceOnlyAuthors.has(n)){
  const {written,label,record}=sourceOnlyAuthors.get(n),alternatives=rule(n).alternatives;
  if(JSON.stringify(alternatives)!==JSON.stringify([[{kind:'token',tokenKind:lex.get('latin').tokenKind,ruleId:'latin',literal:written}]])||!citationCatalogue.some(r=>r.id===record&&r.kind==='latin-author-or-source-label'&&r.writtenLabel===label))throw Error(`Source-only citation notation lacks exact catalogue lead: ${n}`);
  continue;
 }
 // A written spaced author form may be admitted as citation syntax without
 // becoming a reference assertion. Validate its lexical shape and registry
 // lead, not identity; the runtime resolver still uses the exact source span.
 if(n==='spaced-citation-author'){
  const alternatives=rule(n).alternatives;
  if(!alternatives.length||alternatives.some(a=>a.length!==3||a[0].kind!=='token'||a[0].ruleId!=='latin'||!plain(a[0].literal??'')||a[1].kind!=='token'||a[1].ruleId!=='space'||a[1].literal!==undefined||a[1].literals!==undefined||a[2].kind!=='token'||a[2].ruleId!=='latin'||!plain(a[2].literal??'')||!allAuthors.includes(a[0].literal+a[2].literal)))throw Error(`Spaced citation notation lacks registry lead: ${n}`);
  continue;
 }
 if(setOf(n).some(s=>!allAuthors.includes(s)))throw Error(`Citation author subset not in registry: ${n}`);
}
// Work-only authors and continuation-only two-part authors are not admitted by the ordinary author rule.
const excluded=new Set([...setOf(c.continuedAuthorRule),...(c.additionalAuthorRules??[]).filter(n=>n.startsWith('work-author-')).flatMap(n=>setOf(n)).filter(s=>!['Iust','Chr'].includes(s))]);
replace('citation-author',[[token('latin',allAuthors.filter(s=>!excluded.has(s)))]]);
const agreement=rule('agreement-target').alternatives;replace('agreement-target',[[token('latin',names(['printed-edition']))],...agreement.slice(1)]);
if(process.argv.includes('--check')){if(changed)throw Error('Genesis terminal sets out of sync; regenerate and review profile version');}
else if(changed)writeFileSync(profilePath,JSON.stringify(profile,null,2)+'\n');
