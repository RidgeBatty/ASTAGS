import {projectStructuralRoles} from '../dist/core/structural-roles.js';
// Evaluation-only helpers. No legacy markers, XML or score logic in the parsing engine.
export const METRIC_VERSION='1';
export const excluded=c=>/\s/u.test(c)||c===']'||c===';'||c==='|';
export function chars(text,base=0){let offset=base;return Array.from(text,c=>{const x={c,offset};offset+=c.length;return x;});}
// Whitespace is collapsed for locating source comments only; non-whitespace is never normalized.
function normalized(text){const out=[];for(const x of chars(text)){if(/\s/u.test(x.c)){if(out.length&&out.at(-1).c!==' ')out.push({...x,c:' '});}else out.push(x);}if(out.at(-1)?.c===' ')out.pop();return out;}
export function pairGroups(groups,records){
 const indexes=records.map(r=>{const points=normalized(r.text);return {...r,points,normalized:points.map(p=>p.c).join('')};});
 const matches=groups.map(g=>{
  const candidates=[];
  if(typeof g.comment!=='string')return {...g,pairStatus:'missing-comment',candidates};
  const comment=normalized(g.comment).map(p=>p.c).join('');
  for(const r of indexes){
   // Legacy listApp pointers are not a source of truth. Only strip matching passage prefixes, if present.
   const needles=new Set([comment]);
   for(const prefix of [`${r.chapter} ${r.verse} `,`${r.verse} `])if(comment.startsWith(prefix))needles.add(comment.slice(prefix.length));
   for(const needle of needles){if(!needle)continue;let at=-1;while((at=r.normalized.indexOf(needle,at+1))>=0){
    const end=at+needle.length;
    if(at&& !/[ |]/u.test(r.normalized[at-1]))continue;
    if(end<r.normalized.length&&!/[ |]/u.test(r.normalized[end]))continue;
    // JS string indices are UTF-16; normalized point indices are Unicode scalars.
    const a=Array.from(r.normalized.slice(0,at)).length,b=a+Array.from(needle).length;
    const start=r.start+r.points[a].offset,stop=r.start+r.points[b-1].offset+r.points[b-1].c.length;
    if(!candidates.some(x=>x.start===start&&x.end===stop))candidates.push({record:r.id,start,end:stop});
   }}
  }
  return {...g,pairStatus:candidates.length===1?'paired':candidates.length?'ambiguous-source':'no-source-match',candidates};
 });
 // Reject all overlapping mappings, including identical source spans claimed by two XML groups.
 const unique=matches.filter(g=>g.pairStatus==='paired');const conflicts=new Set();
 for(let i=0;i<unique.length;i++)for(let j=i+1;j<unique.length;j++){const a=unique[i].candidates[0],b=unique[j].candidates[0];if(a.start<b.end&&b.start<a.end){conflicts.add(unique[i].id);conflicts.add(unique[j].id);}}
 for(const g of unique)if(conflicts.has(g.id))g.pairStatus='overlapping-source';
 return matches;
}
// Exact subsequence alignment. A character is assigned only if its earliest and latest possible
// monotone positions agree. A transformed/reordered XML stream has no exact projection.
export function projectLegacy(source,chunks){
 const input=chars(source).filter(x=>!excluded(x.c));
 const output=chunks.flatMap(x=>chars(x.text).filter(p=>!excluded(p.c)).map(p=>({...p,role:x.role}))); 
 const early=[],late=[];let p=0;
 for(const x of output){while(p<input.length&&input[p].c!==x.c)p++;if(p===input.length)return {status:'not-subsequence',roles:new Map(),mapped:0,output:output.length};early.push(p++);}
 p=input.length-1;
 for(let j=output.length-1;j>=0;j--){while(input[p].c!==output[j].c)p--;late[j]=p--;}
 const roles=new Map();let mapped=0;
 for(let j=0;j<output.length;j++)if(early[j]===late[j]){mapped++;const role=output[j].role;if(role&&role!=='unknown')roles.set(input[early[j]].offset,role);}
 return {status:'aligned',roles,mapped,output:output.length};
}
export function currentRoles(parse,ruleRoles,structuralRoles){
 const roles=new Map(),conflicts=new Set();
 function visit(node,role){role=ruleRoles[node.rule]??role;for(const child of node.children){if(child.kind==='node')visit(child.node,role);else if(child.kind==='token'&&role){for(const x of chars(parse.source.text.slice(child.span.start,child.span.end),child.span.start)){if(excluded(x.c))continue;if(roles.has(x.offset)&&roles.get(x.offset)!==role)conflicts.add(x.offset);roles.set(x.offset,role);}}}}
 for(const f of parse.fragments){if(f.status==='matched'&&f.candidates.length===1)visit(f.candidates[0]);else if(f.status==='unmatched')for(const part of f.recovery??[])if(part.role!=='separator'&&part.candidates.length===1)visit(part.candidates[0]);}
 // Supplemental direct terminals fill only previously unclassified positions.
 // Do not change inherited roles or revive conflicted positions.
 if(structuralRoles)for(const observation of projectStructuralRoles(parse,structuralRoles))for(const x of chars(parse.source.text.slice(observation.span.start,observation.span.end),observation.span.start))if(!excluded(x.c)&&!roles.has(x.offset)&&!conflicts.has(x.offset))roles.set(x.offset,observation.role);
 for(const x of conflicts)roles.delete(x);return roles;
}
export function compareRoles(source,legacy,current){
 const totals={characters:0,legacy:0,current:0,both:0,agree:0,disagree:0,legacyOnly:0,currentOnly:0,neither:0};const roles={}, disagreements=[];
 for(const {c,offset} of chars(source)){if(excluded(c))continue;totals.characters++;const l=legacy.get(offset),n=current.get(offset);if(l){totals.legacy++;(roles[l]??={legacy:0,current:0,agree:0}).legacy++;}if(n){totals.current++;(roles[n]??={legacy:0,current:0,agree:0}).current++;}if(l&&n){totals.both++;if(l===n){totals.agree++;roles[l].agree++;}else totals.disagree++;}else if(l)totals.legacyOnly++;else if(n)totals.currentOnly++;else totals.neither++;
 if(l!==n)disagreements.push({offset,character:c,legacy:l??null,current:n??null});}
 return {totals,roles,disagreements};
}
