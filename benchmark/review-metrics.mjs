// Separate source-linked review layer. Never changes the benchmark score or parser.
import {createHash} from 'node:crypto';
import {chars,excluded,projectLegacy,compareRoles,METRIC_VERSION} from './metrics.mjs';
export const REVIEW_VERSION='1';
export const sha256=text=>createHash('sha256').update(text).digest('hex');
const fail=message=>{throw Error(message);};
const key=(legacy,current)=>JSON.stringify([legacy,current]);
function points(row){
 if(!Number.isSafeInteger(row.span.start)||row.span.start<0||row.span.end!==row.span.start+row.source.length)fail(`Invalid source range in group ${row.id}`);
 const projected=projectLegacy(row.source,row.legacyChunks);
 if(projected.status!=='aligned')fail(`Cannot review unprojectable group ${row.id}`);
 const changes=new Map();
 for(const d of row.disagreements){
  if(!Number.isSafeInteger(d.offset)||d.offset<0||typeof d.character!=='string'||Array.from(d.character).length!==1||![d.legacy,d.current].every(x=>x===null||typeof x==='string'&&x.length>0)||changes.has(d.offset)||d.legacy===d.current||row.source.slice(d.offset,d.offset+d.character.length)!==d.character||d.originalOffset!==row.span.start+d.offset)fail(`Invalid difference in group ${row.id}`);
  changes.set(d.offset,d);
 }
 const current=new Map();
 const pts=chars(row.source).filter(x=>!excluded(x.c)).map(({c,offset})=>{
  const legacy=projected.roles.get(offset)??null,d=changes.get(offset);
  if(d&&(legacy!==d.legacy||c!==d.character))fail(`Legacy projection mismatch in group ${row.id}`);
  if(d)changes.delete(offset);
  const actual=d?d.current:legacy;if(actual!==null)current.set(offset,actual);
  return {offset,end:offset+c.length,character:c,legacy,current:actual};
 });
 if(changes.size)fail(`Unmapped differences in group ${row.id}`);
 const counts=compareRoles(row.source,projected.roles,current).totals;
 if(Object.keys(counts).some(k=>counts[k]!==row.counts[k]))fail(`Role counts mismatch in group ${row.id}`);
 return pts;
}
const category=p=>p.legacy===p.current?(p.legacy?'agreement':'neither'):p.legacy&&p.current?'conflict':p.legacy?'legacy-only':'current-only';
/** Review expectations are draft structural judgments, not independent gold annotations.
 * Anchors are exact row hashes and UTF-16 ranges, never a search for a word in a passage.
 * Evaluate each engine separately, even if a future parser agrees with legacy there. */
export function reviewBenchmark(report,decisions){
 if(report.format!=='astags-legacy-benchmark'||report.version!==METRIC_VERSION||decisions.version!==REVIEW_VERSION||report.cohortHash!==decisions.cohortHash||report.recordCohortHash!==decisions.recordCohortHash)fail('Review/benchmark version or cohort mismatch');
 const rows=new Map(),caseIds=new Set(),claimed=new Set(),cases=[],queue=[],pairs=new Map();
 const totals={agreement:0,conflict:0,'legacy-only':0,'current-only':0,neither:0};
 for(const row of report.rows){if(row.pairStatus!=='paired'||row.projection?.status!=='aligned')continue;if(rows.has(row.id))fail('Duplicate benchmark group');rows.set(row.id,{row,points:points(row)});}
 for(const c of decisions.cases){
  if(typeof c.id!=='string'||!c.id||caseIds.has(c.id)||typeof c.evidence!=='string'||!c.evidence.trim()||typeof c.rationale!=='string'||!c.rationale.trim())fail('Invalid or duplicate review case');caseIds.add(c.id);
  if(!['draft-expectation','unresolved','granularity'].includes(c.status)||!Array.isArray(c.acceptableRoles)||c.acceptableRoles.some(x=>typeof x!=='string'||!x)||new Set(c.acceptableRoles).size!==c.acceptableRoles.length||(c.status==='draft-expectation'&&c.acceptableRoles.length!==1)||(c.status==='granularity'&&c.acceptableRoles.length<2)||(c.status==='unresolved'&&c.acceptableRoles.length))fail(`Invalid expectation ${c.id}`);
  const item=rows.get(c.group);if(!item||sha256(item.row.source)!==c.sourceSha256)fail(`Source anchor mismatch: ${c.id}`);
  if(!Number.isSafeInteger(c.start)||!Number.isSafeInteger(c.end)||c.start<0||c.end<=c.start||c.end>item.row.source.length)fail(`Invalid review span: ${c.id}`);
  const boundaries=new Set([0,...chars(item.row.source).map(x=>x.offset+x.c.length)]);if(!boundaries.has(c.start)||!boundaries.has(c.end))fail(`Split Unicode scalar: ${c.id}`);
  const selected=item.points.filter(p=>p.offset>=c.start&&p.end<=c.end);if(!selected.length)fail(`Empty review span: ${c.id}`);
  for(const p of selected){const k=`${c.group}:${p.offset}`;if(claimed.has(k))fail(`Overlapping review span: ${c.id}`);claimed.add(k);p.caseId=c.id;}
  const score=side=>c.status==='unresolved'?null:{matching:selected.filter(p=>c.acceptableRoles.includes(p[side])).length,unclassified:selected.filter(p=>p[side]===null).length,other:selected.filter(p=>p[side]!==null&&!c.acceptableRoles.includes(p[side])).length};
  cases.push({...c,chapter:item.row.chapter,verse:item.row.verse,originalSpan:{start:item.row.span.start+c.start,end:item.row.span.start+c.end},text:item.row.source.slice(c.start,c.end),characters:selected.length,legacy:score('legacy'),current:score('current')});
 }
 for(const {row,points:pts} of rows.values()){
  let previous;
  for(const p of pts){const cat=category(p);totals[cat]++;if(cat==='agreement'){previous=undefined;continue;}
   const k=key(p.legacy,p.current);const pair=pairs.get(k)??{legacy:p.legacy,current:p.current,characters:0,anchored:0};pair.characters++;if(p.caseId)pair.anchored++;pairs.set(k,pair);
   // Group contiguous same-role spans, never join across unscored text or review decisions.
   if(previous&&previous.end===p.offset&&previous.legacy===p.legacy&&previous.current===p.current&&previous.caseId===(p.caseId??null)){previous.end=p.end;previous.originalEnd=row.span.start+p.end;previous.text+=p.character;previous.characters++;}
   else{previous={group:row.id,chapter:row.chapter,verse:row.verse,start:p.offset,end:p.end,originalStart:row.span.start+p.offset,originalEnd:row.span.start+p.end,text:p.character,legacy:p.legacy,current:p.current,category:cat,caseId:p.caseId??null,characters:1};queue.push(previous);}
  }
 }
 const t=report.characterRoles.totals;
 if(totals.agreement!==t.agree||totals.conflict!==t.disagree||totals['legacy-only']!==t.legacyOnly||totals['current-only']!==t.currentOnly||totals.neither!==t.neither)fail('Aggregate review counts differ from fixed benchmark');
 const statuses={};for(const c of cases){const s=statuses[c.status]??={cases:0,characters:0,...(c.status==='unresolved'?{}:{legacyMatching:0,currentMatching:0})};s.cases++;s.characters+=c.characters;if(c.status!=='unresolved'){s.legacyMatching+=c.legacy.matching;s.currentMatching+=c.current.matching;}}
 return {format:'astags-parity-review',version:REVIEW_VERSION,benchmarkVersion:report.version,cohortHash:report.cohortHash,recordCohortHash:report.recordCohortHash,engine:report.engine,profile:report.profile,references:report.references,roleMapHash:report.roleMapHash,inputs:report.inputs,scope:{comparedGroups:rows.size,excludedGroups:report.rows.length-rows.size,projectionStatus:report.scope.projectionStatus,pairStatus:report.scope.pairStatus},totals,reviewStatus:'draft-not-independent-scholarly-review',caseSummary:statuses,queueSummary:{spans:queue.length,characters:queue.reduce((n,x)=>n+x.characters,0),anchoredCharacters:queue.filter(x=>x.caseId!==null).reduce((n,x)=>n+x.characters,0),unanchoredCharacters:queue.filter(x=>x.caseId===null).reduce((n,x)=>n+x.characters,0)},cases,rolePairs:[...pairs.values()].sort((a,b)=>b.characters-a.characters||key(a.legacy,a.current).localeCompare(key(b.legacy,b.current),'en')),queue};
}
