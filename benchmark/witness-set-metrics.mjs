import {resolveReferenceIdentity,expandWitness,interpretKopfleiste,resolveRemainder,runSemanticWorkbench,ingestText,makeSpan,excerptDocument,createInterchange} from '../dist/core/index.js';
const candidates=x=>x.state==='resolved'?[x.selected]:x.candidates;
const member=m=>m.witness.id.localId+(m.qualification?`(${m.qualification})`:'');
const set=x=>x?[x.state,...candidates(x).map(c=>[c.value.complete,c.value.members.map(member).sort()]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))]:['not-projected'];
const simple=x=>x?[x.state,...candidates(x).map(c=>c.value)]:['not-projected'];
export function evaluateWitnessSetCases(manifest,base){
 if(manifest.version!=='1'||manifest.status!=='synthetic-engineering-expectations-not-scholarly-gold'||new Set(manifest.cases.map(c=>c.id)).size!==manifest.cases.length)throw Error('Invalid witness-set manifest');
 const rows=manifest.cases.map(f=>{
  const p=structuredClone(base);p.edition={id:'synthetic-witness-sets',version:'1'};p.status='synthetic';p.references=[{id:'synthetic-sets',version:'1'},...(f.missing?[{id:'missing',version:'1'}]:[])];
  const id=(kind,localId)=>({edition:p.edition,kind,localId}),at=verse=>({edition:p.edition,work:'Genesis',chapter:'1',verse}),scope=s=>s==='unknown'?{kind:'unknown'}:s?{kind:'interval',from:at(s),through:at(s)}:{kind:'edition-wide'};
  const witness=(siglum)=>({kind:['C','z','n'].includes(siglum)?'group':siglum==='Ald'?'printed-edition':'manuscript',id:id(['C','z','n'].includes(siglum)?'group':siglum==='Ald'?'printed-edition':'manuscript',siglum==='Bs'?'B':siglum)});
  const registry=['C','z','n','25','72','125','16','120','A','M','B','Bs','Ald',...(f.extra??[])].filter(s=>!f.omit?.includes(s));
  const d={...p.references[0],edition:p.edition,assertions:registry.map(siglum=>({siglum,witness:witness(siglum),source:'Synthetic identity',status:f.draftIdentity===siglum?'draft':'synthetic',scope:scope(),...(siglum==='Bs'?{setMember:{kind:'qualified',qualification:'supplement-or-restoration'}}:{})})),groups:(f.groups??[['C',['25','72']],['z',['C','72','125']],['n',['Bs','25']]]).map(([g,m,v,status='synthetic',complete=true])=>({group:witness(g).id,members:m.map(siglum=>({siglum,witness:witness(siglum)})),scope:scope(v),status,complete,source:'Synthetic complete-set assertion'}))};
  p.semantics.witnessSets={source:'Synthetic policy',status:f.draftPolicy?'draft':'synthetic',linked:{conjunction:true,groupExclusion:true},complements:f.noComplement?[]:[{excludedMeaning:'later-correction',remainingMeaning:'original-hand',kinds:['manuscript'],source:'Synthetic complement',status:'synthetic',groups:[witness('C').id],witnesses:[witness('25').id]}],header:{prefix:'H:',open:'[',close:']',separator:'~',opaqueSigla:['rest'],availabilityKinds:['manuscript','version']},remainderKinds:['manuscript']};
  for(const q of p.semantics.qualificationMeanings)q.status='synthetic';
  const passage=f.noPassage?undefined:at(f.verse??'1'),c={datasets:[d],declarations:p.references,profileStatus:p.status,passage},policy=p.semantics.witnessSets;
  const doc=(text,role)=>ingestText(text,{id:id('source',role),role,provenance:{origin:f.id,rights:'synthetic'},formatting:{status:'not-provided'}}).source;
  const main=doc('α','main-text'),text=`α] β ${f.app??f.group??'25'}`,parent=doc((f.header?f.header+'\n':'')+text,'apparatus'),app=f.header?excerptDocument(parent,makeSpan(parent,f.header.length+1,parent.text.length),'synthetic excerpt'):parent;
  const span=makeSpan(app,0,app.text.length),identity=s=>resolveReferenceIdentity(s,span,'witness',c),expand=s=>expandWitness(identity(s),span,c,s);
  const header=f.header?{text:f.header,span:makeSpan(parent,0,f.header.length)}:undefined;
  const h=header?interpretKopfleiste(header,policy,c):undefined;
  const r=runSemanticWorkbench(main,app,p,[d],passage,undefined,1,undefined,passage?header:undefined),rd=r.semantics.entries[0]?.readings[0];
  const link=rd?.linkedAttestations?.[0];
  // Pure expansion fixtures can intentionally contain incomplete or missing declarations; export is tested for complete declared datasets.
  if(f.app&&!rd)throw Error(`Missing parsed reading: ${f.id}`);
  if(f.app&&!f.missing&&createInterchange(r,p,[d],{mode:'api',...(passage?{passage}:{}),...(passage&&header?{kopfleiste:header}:{})}).status!=='valid')throw Error(`Invalid fixture interchange: ${f.id}`);
  const observations={group:f.group?set(expand(f.group)):undefined,linked:set(link?.witnessSet),relation:simple(link?.relation),availability:simple(rd?.attestations[0]?.availability),header:h?[h.syntax,h.complete,h.universe.state,...candidates(h.universe).map(c=>c.value.map(m=>`${member(m)}:${m.availability}`).sort())]:undefined,remainder:f.remainder&&h?set(resolveRemainder(h,expand(f.remainder),!f.incompleteEvidence,policy,span,c)):undefined};
  const actual={};for(const k of Object.keys(f.expected)){if(!Object.hasOwn(observations,k))throw Error(`Unknown observation ${k}`);actual[k]=observations[k];}return {id:f.id,expected:f.expected,actual};
 });
 const counts={cases:rows.length,fullMatches:0,observations:0,observationMatches:0,falseResolutions:0};
 for(const row of rows){let match=true;for(const [k,e] of Object.entries(row.expected)){const a=row.actual[k],same=JSON.stringify(a)===JSON.stringify(e);counts.observations++;if(same)counts.observationMatches++;else match=false;if(!same&&a?.[k==='header'?2:0]==='resolved')counts.falseResolutions++;}if(match)counts.fullMatches++;}return {counts,rows};
}
