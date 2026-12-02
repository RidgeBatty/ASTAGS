// Maintainer tool: project the edition's draft registry into exact grammar terminals.
// This does not read the corpus or legacy XML. The parser consumes only the versioned profile.
import {readFileSync,writeFileSync} from 'node:fs';
const profilePath=new URL('../profiles/drafts/genesis.json',import.meta.url);
const refs=JSON.parse(readFileSync(new URL('../profiles/drafts/genesis-references.json',import.meta.url),'utf8'));
const profile=JSON.parse(readFileSync(profilePath,'utf8'));
if(!profile.references.some(r=>r.id===refs.id&&r.version===refs.version)||JSON.stringify(profile.edition)!==JSON.stringify(refs.edition))throw Error('Mismatched Genesis registry');
const plain=s=>/^[A-Za-z]+$/.test(s); // Only project whole Latin lexical tokens; no apparatus parsing.
const names=(kinds,filter=plain)=>[...new Set(refs.assertions.filter(a=>kinds.includes(a.witness.kind)&&filter(a.siglum)).map(a=>a.siglum))].sort();
const sets={
 'named-siglum': names(['manuscript','version','printed-edition']),
 'citation-author': names(['patristic-source']),
 'group-siglum': names(['group']),
 'agreement-target': names(['printed-edition']),
};
let changed=false;
function update(rule,alternative,index,values){
 const symbol=profile.grammar.rules.find(r=>r.name===rule)?.alternatives[alternative]?.[index];
 if(symbol?.kind!=='token'||!Array.isArray(symbol.literals)||!values.length)throw Error(`Missing exact terminal set: ${rule}`);
 if(JSON.stringify(symbol.literals)!==JSON.stringify(values)){changed=true;symbol.literals=values;}
}
for(const [rule,values] of Object.entries(sets))update(rule,0,0,values);
update('group-siglum',1,0,names(['group'],s=>/^[A-Za-z]+´$/.test(s)).map(s=>s.slice(0,-1)).sort());
update('group-siglum',2,0,names(['group'],s=>/^[0-9]+´$/.test(s)).map(s=>s.slice(0,-1)).sort());
const single=profile.grammar.rules.find(r=>r.name==='single-citation-author')?.alternatives[0]?.[0]?.literals;
if(!Array.isArray(single)||!single.length||single.some(s=>!sets['citation-author'].includes(s)))throw Error('Single-locator author subset not in registry');
if(process.argv.includes('--check')){if(changed)throw Error('Genesis terminal sets out of sync; regenerate and review profile version');}
else if(changed)writeFileSync(profilePath,JSON.stringify(profile,null,2)+'\n');
