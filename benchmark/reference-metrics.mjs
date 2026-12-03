import {ingestText,runSemanticWorkbench,reconstructSource,createInterchange} from '../dist/core/index.js';
/** Compact observation; preserve distinct candidate order and selection state. */
export function referenceObservation(value){
 if(!value)return ['not-projected'];
 const candidates=value.state==='resolved'?[value.selected]:value.candidates;
 return [value.state,...candidates.map(c=>typeof c.value==='string'?c.value:c.value.id?.localId??c.value.localId)];
}
export function evaluateReferenceCases(manifest,baseProfile,{validate=true}={}){
 if(manifest.version!=='1'||manifest.status!=='synthetic-engineering-expectations-not-scholarly-gold'||!Array.isArray(manifest.cases)||!manifest.cases.length||new Set(manifest.cases.map(c=>c.id)).size!==manifest.cases.length)throw Error('Invalid reference benchmark manifest');
 const rows=manifest.cases.map(c=>{
  const p=structuredClone(baseProfile);delete p.semantics.witnessSets;p.edition={id:'synthetic-reference-benchmark',version:'1'};p.status=c.profileStatus??'synthetic';p.references=[{id:'synthetic-references',version:'1'},...(c.missingDataset?[{id:'missing',version:'1'}]:[])];
  const at=v=>({edition:p.edition,work:'Genesis',chapter:'1',verse:v});
  const scope=s=>s==='all'?{kind:'edition-wide'}:s==='unknown'?{kind:'unknown'}:s==='first'||s==='second'?{kind:'interval',from:at(s==='first'?'1':'2'),through:at(s==='first'?'1':'2')}:(()=>{throw Error('Unknown fixture scope')})();
  const id=(kind,localId)=>({edition:p.edition,kind,localId});
  const review=(status,source)=>({status,source,...(status==='reviewed'?{reviewer:'synthetic-fixture-reviewer'}:{})});
  const d={...p.references[0],edition:p.edition,assertions:c.assertions.map(([siglum,local,status,s,kind='manuscript'],i)=>({siglum,witness:{kind,id:id(kind,local)},...review(status,`Synthetic assertion ${i+1}`),scope:scope(s)})),works:(c.works??[]).map(([author,notation,local,status,s,first,second],i)=>({author:id('patristic-source',author),...(notation===null?{}:{notation}),work:id('bibliographic-work',local),title:`Synthetic work ${local}`,...review(status,`Synthetic work assertion ${i+1}`),scope:scope(s),...(first?{rangeUnits:{first,second}}:{})}))};
  if(c.qualificationStatus){const def=p.semantics.qualificationMeanings.find(q=>q.notation==='*');Object.assign(def,review(c.qualificationStatus,'Synthetic qualification'));}
  const doc=(text,role)=>ingestText(text,{id:id('source',role),role,provenance:{origin:c.id,rights:'synthetic'},formatting:{status:'not-provided'}}).source;
  const main=doc('α','main-text'),app=doc(c.apparatus??'α] β A','apparatus'),passage=c.verse?at(c.verse):undefined;
  const r=runSemanticWorkbench(main,app,p,[d],passage),rd=r.semantics.entries[0]?.readings[0];
  if(!rd||r.syntax.status!=='complete'||reconstructSource(app,r.syntax.apparatus.tokens)!==app.text)throw Error(`Reference fixture failed: ${c.id}`);
  if(validate&&createInterchange(r,p,[d],{mode:'api',...(passage?{passage}:{})}).status!=='valid')throw Error(`Reference fixture interchange invalid: ${c.id}`);
  const citation=rd.citations[0],identity=citation?.author??rd.attestations[0]?.witness;
  const q=(citation?.qualifications??rd.attestations[0]?.qualifications)?.[0]?.meaning;
  const observations={identity:referenceObservation(identity),identityEvidence:identity?.state==='resolved'?identity.selected.evidence.length:0,work:referenceObservation(citation?.work),units:citation?.ranges.map(x=>x.unit),attestations:rd.attestations.length,qualification:referenceObservation(q)};
  const actual={};for(const k of Object.keys(c.expected)){if(!Object.hasOwn(observations,k))throw Error(`Unknown reference observation ${k}`);actual[k]=observations[k];}
  return {id:c.id,expected:c.expected,actual};
 });
 const counts={cases:rows.length,fullMatches:0,observations:0,observationMatches:0,falseResolutions:0};
 for(const row of rows){let match=true;for(const [k,e] of Object.entries(row.expected)){const a=row.actual[k],same=JSON.stringify(a)===JSON.stringify(e);counts.observations++;if(same)counts.observationMatches++;else match=false;if(['identity','work','qualification'].includes(k)&&a?.[0]==='resolved'&&!same)counts.falseResolutions++;}if(match)counts.fullMatches++;}
 return {counts,rows};
}
